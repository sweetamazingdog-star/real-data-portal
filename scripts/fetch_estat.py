"""e-Stat API v3.0 fetcher with strict statsCode resolution & CLASS_INF metadata (stdlib only)."""

from __future__ import annotations

import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MASTER_PATH = ROOT / "scripts" / "cities_master_100.json"
CONFIG_PATH = ROOT / "scripts" / "estat_config.json"
OUT_PATH = ROOT / "data" / "raw" / "estat_latest.json"
ESTAT_BASE = "https://api.e-stat.go.jp/rest/3.0/app/json"

_QUERY_SECRET_RE = re.compile(r"(?i)([?&](?:appId|api_?key|token|key)=)[^&\s'\"\]]+")


def redact_secrets(text: str, secrets: list[str] | None = None) -> str:
    """Mask API keys and query-parameter credentials from logs and error messages."""
    sanitized = str(text)
    if secrets:
        for secret in secrets:
            if not secret:
                continue
            sanitized = sanitized.replace(secret, "[REDACTED]")
            quoted = urllib.parse.quote(secret, safe="")
            if quoted and quoted != secret:
                sanitized = sanitized.replace(quoted, "[REDACTED]")
    sanitized = _QUERY_SECRET_RE.sub(r"\1[REDACTED]", sanitized)
    return sanitized


def _check_result_status(data: dict, endpoint: str, secret_vals: list[str]) -> None:
    if not isinstance(data, dict):
        raise RuntimeError(f"[e-Stat] {endpoint} returned non-object JSON payload")
    for root_key in ("GET_STATS_LIST", "GET_STATS_DATA"):
        section = data.get(root_key)
        if not isinstance(section, dict):
            continue
        result = section.get("RESULT")
        if not isinstance(result, dict) or "STATUS" not in result:
            continue
        status = str(result.get("STATUS", "")).strip()
        if status and status not in {"0", "1"}:
            err_msg = redact_secrets(str(result.get("ERROR_MSG", "unknown error")), secret_vals)
            raise RuntimeError(f"[e-Stat] {endpoint} API status={status}: {err_msg}")


def api_get(endpoint: str, params: dict[str, str], retries: int = 3) -> dict:
    secret_vals = [v for k, v in params.items() if k.lower() in {"appid", "apikey", "api_key"} and v]
    url = f"{ESTAT_BASE}/{endpoint}?{urllib.parse.urlencode(params)}"
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "RealDataLabBot/1.0"})
            with urllib.request.urlopen(req, timeout=45) as resp:
                data = json.loads(resp.read().decode("utf-8"))
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError) as exc:
            safe_msg = redact_secrets(str(exc), secret_vals)
            if attempt == retries - 1:
                raise RuntimeError(f"[e-Stat] {endpoint} request failed: {safe_msg}") from None
            print(f"[e-Stat] retry {attempt + 1}/{retries} after error: {safe_msg}", file=sys.stderr)
            time.sleep(2 * (attempt + 1))
            continue
        _check_result_status(data, endpoint, secret_vals)
        return data
    raise RuntimeError("unreachable")


def _title_text(entry: dict) -> str:
    t = entry.get("TITLE") or ""
    if isinstance(t, dict):
        t = t.get("$", "")
    st = entry.get("STATISTICS_NAME") or ""
    return f"{st} {t}"


def resolve_stats_id(app_id: str, cfg: dict) -> tuple[str | None, str]:
    if cfg.get("stats_data_id"):
        return str(cfg["stats_data_id"]).strip(), "pinned"

    params = {
        "appId": app_id,
        "limit": "40",
        "lang": "J",
    }
    if cfg.get("stats_code"):
        params["statsCode"] = str(cfg["stats_code"]).strip()
    if cfg.get("title_keywords"):
        params["searchWord"] = " ".join(cfg["title_keywords"])

    data = api_get("getStatsList", params)
    table_inf = (
        data.get("GET_STATS_LIST", {})
        .get("DATALIST_INF", {})
        .get("TABLE_INF", [])
    )
    if isinstance(table_inf, dict):
        table_inf = [table_inf]
    if not table_inf:
        return None, ""

    include_kw = [k.lower() for k in cfg.get("title_keywords", [])]
    exclude_kw = [k.lower() for k in cfg.get("exclude_keywords", [])]

    scored: list[tuple[int, str, dict]] = []
    for entry in table_inf:
        full_title = _title_text(entry)
        low = full_title.lower()
        if any(ex in low for ex in exclude_kw):
            continue
        score = sum(1 for inc in include_kw if inc in low)
        updated = str(entry.get("UPDATED_DATE") or entry.get("SURVEY_DATE") or "")
        scored.append((score, updated, entry))

    if not scored:
        return None, ""
    scored.sort(key=lambda x: (x[0], x[1]), reverse=True)
    best = scored[0][2]
    return str(best.get("@id") or "").strip() or None, _title_text(best).strip()


def _extract_class_map(stat_data: dict) -> dict[str, dict[str, str]]:
    out: dict[str, dict[str, str]] = {}
    objs = stat_data.get("CLASS_INF", {}).get("CLASS_OBJ", [])
    if isinstance(objs, dict):
        objs = [objs]
    for obj in objs:
        oid = str(obj.get("@id", ""))
        items = obj.get("CLASS", [])
        if isinstance(items, dict):
            items = [items]
        mapping: dict[str, str] = {}
        for it in items:
            code = str(it.get("@code", ""))
            name = str(it.get("@name", ""))
            if code:
                mapping[code] = name
        if oid:
            out[oid] = mapping
    return out


def fetch_table_for_codes(app_id: str, stats_id: str, codes: list[str]) -> tuple[list[dict], dict[str, dict[str, str]]]:
    values: list[dict] = []
    class_map: dict[str, dict[str, str]] = {}
    unique_codes = list(dict.fromkeys(codes))
    for i in range(0, len(unique_codes), 20):
        chunk = unique_codes[i : i + 20]
        res = api_get(
            "getStatsData",
            {
                "appId": app_id,
                "statsDataId": stats_id,
                "cdArea": ",".join(chunk),
                "metaGetFlg": "Y",
                "cntGetFlg": "N",
                "limit": "50000",
                "lang": "J",
            },
        )
        stat_data = res.get("GET_STATS_DATA", {}).get("STATISTICAL_DATA", {})
        if not class_map:
            class_map = _extract_class_map(stat_data)
        raw_vals = stat_data.get("DATA_INF", {}).get("VALUE", [])
        if isinstance(raw_vals, dict):
            raw_vals = [raw_vals]
        for row in raw_vals:
            val = row.get("$")
            area = row.get("@area")
            if area and val is not None:
                values.append(
                    {
                        "area": str(area),
                        "time": str(row.get("@time", "")),
                        "cat01": str(row.get("@cat01", "")),
                        "cat02": str(row.get("@cat02", "")),
                        "tab": str(row.get("@tab", "")),
                        "unit": str(row.get("@unit", "")),
                        "value": str(val),
                    }
                )
        time.sleep(0.55)
    return values, class_map


def main() -> int:
    app_id = os.environ.get("ESTAT_APP_ID", "").strip()
    require_live = "--require-live" in sys.argv
    if not app_id:
        msg = "[e-Stat] ESTAT_APP_ID is not set; skipping live fetch."
        if require_live:
            print(msg, file=sys.stderr)
            return 1
        print(msg)
        return 0

    master = json.loads(MASTER_PATH.read_text(encoding="utf-8"))
    config = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    city_codes = [item["code"] for item in master]
    pref_codes = [f"{item['pref_code']}000" for item in master]

    result: dict = {
        "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "source": "e-Stat API v3.0",
        "tables": {},
    }

    ok_tables = 0
    for key, tbl_cfg in config.get("tables", {}).items():
        stats_id, title = resolve_stats_id(app_id, tbl_cfg)
        if not stats_id:
            print(f"[e-Stat] WARN table '{key}': no matching statsDataId resolved.", file=sys.stderr)
            continue
        query_codes = (city_codes + pref_codes) if tbl_cfg.get("query_pref_codes") else city_codes
        print(f"[e-Stat] fetching '{key}' (statsDataId={stats_id}, title={title[:50]}) ...")
        rows, class_map = fetch_table_for_codes(app_id, stats_id, query_codes)
        if not rows:
            print(f"[e-Stat] WARN table '{key}': 0 rows returned.", file=sys.stderr)
            continue
        ok_tables += 1
        result["tables"][key] = {
            "stats_code": tbl_cfg.get("stats_code", ""),
            "stats_data_id": stats_id,
            "title": title,
            "cat_keywords": tbl_cfg.get("cat_keywords", []),
            "row_count": len(rows),
            "class_map": class_map,
            "rows": rows,
        }
        time.sleep(0.6)

    if ok_tables == 0:
        print("[e-Stat] FAIL: no tables could be fetched.", file=sys.stderr)
        return 1

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
    print(f"[e-Stat] saved {OUT_PATH} ({ok_tables} tables).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
