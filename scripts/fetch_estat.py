"""e-Stat API v3.0 fetcher for RealData Lab (stdlib only)."""

from __future__ import annotations

import json
import os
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


def api_get(endpoint: str, params: dict[str, str], retries: int = 3) -> dict:
    url = f"{ESTAT_BASE}/{endpoint}?{urllib.parse.urlencode(params)}"
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "RealDataLabBot/1.0"})
            with urllib.request.urlopen(req, timeout=45) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError) as exc:
            if attempt == retries - 1:
                raise
            print(f"[e-Stat] retry {attempt + 1}/{retries} after error: {exc}", file=sys.stderr)
            time.sleep(2 * (attempt + 1))
    raise RuntimeError("unreachable")


def resolve_stats_id(app_id: str, cfg: dict) -> str | None:
    if cfg.get("stats_data_id"):
        return str(cfg["stats_data_id"]).strip()
    data = api_get(
        "getStatsList",
        {
            "appId": app_id,
            "searchWord": cfg["search_word"],
            "limit": "5",
            "lang": "J",
        },
    )
    table_inf = (
        data.get("GET_STATS_LIST", {})
        .get("DATALIST_INF", {})
        .get("TABLE_INF", [])
    )
    if isinstance(table_inf, dict):
        table_inf = [table_inf]
    if not table_inf:
        return None
    # Pick the newest entry by SURVEY_DATE or UPDATED_DATE
    table_inf.sort(
        key=lambda x: str(x.get("UPDATED_DATE") or x.get("SURVEY_DATE") or ""),
        reverse=True,
    )
    return str(table_inf[0].get("@id") or "").strip() or None


def fetch_table_for_codes(app_id: str, stats_id: str, codes: list[str]) -> list[dict]:
    values: list[dict] = []
    # Query in chunks of 20 municipalities to stay well under response limits
    for i in range(0, len(codes), 20):
        chunk = codes[i : i + 20]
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
                        "tab": str(row.get("@tab", "")),
                        "value": str(val),
                    }
                )
        time.sleep(0.55)
    return values


def main() -> int:
    app_id = os.environ.get("ESTAT_APP_ID", "").strip()
    require_live = "--require-live" in sys.argv
    if not app_id:
        msg = "[e-Stat] ESTAT_APP_ID is not set; skipping live fetch (baseline snapshot will be preserved)."
        if require_live:
            print(msg, file=sys.stderr)
            return 1
        print(msg)
        return 0

    master = json.loads(MASTER_PATH.read_text(encoding="utf-8"))
    config = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    codes = [item["code"] for item in master]

    result: dict = {
        "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "source": "e-Stat API v3.0",
        "tables": {},
    }

    for key, tbl_cfg in config.get("tables", {}).items():
        stats_id = resolve_stats_id(app_id, tbl_cfg)
        if not stats_id:
            print(f"[e-Stat] table '{key}': no statsDataId resolved; skipped.", file=sys.stderr)
            continue
        print(f"[e-Stat] fetching '{key}' (statsDataId={stats_id}) ...")
        rows = fetch_table_for_codes(app_id, stats_id, codes)
        result["tables"][key] = {
            "stats_data_id": stats_id,
            "row_count": len(rows),
            "rows": rows,
        }
        time.sleep(0.6)

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
    print(f"[e-Stat] saved {OUT_PATH} ({len(result['tables'])} tables).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
