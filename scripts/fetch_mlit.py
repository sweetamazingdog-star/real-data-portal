"""MLIT Real Estate Information Library API (XIT001) fetcher with finalized-year probe (stdlib only)."""

from __future__ import annotations

import gzip
import json
import os
import statistics
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MASTER_PATH = ROOT / "scripts" / "cities_master_100.json"
OUT_PATH = ROOT / "data" / "raw" / "mlit_latest.json"
MLIT_XIT001_URL = "https://www.reinfolib.mlit.go.jp/ex-api/external/XIT001"
PROBE_CODES = ["13103", "14100", "27100", "40130", "01100"]
MIN_PROBE_SAMPLES = 10
MIN_VALID_CITIES = 80


def _redact_api_key(text: str, api_key: str) -> str:
    out = str(text)
    if api_key:
        out = out.replace(api_key, "[REDACTED]")
        quoted = urllib.parse.quote(api_key, safe="")
        if quoted and quoted != api_key:
            out = out.replace(quoted, "[REDACTED]")
    return out


def fetch_city_year(api_key: str, city_code: str, year: int, retries: int = 3) -> list[dict]:
    params = urllib.parse.urlencode({"year": str(year), "city": city_code})
    url = f"{MLIT_XIT001_URL}?{params}"
    headers = {
        "Ocp-Apim-Subscription-Key": api_key,
        "Accept-Encoding": "gzip",
        "User-Agent": "RealDataLabBot/1.0",
    }
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=45) as resp:
                raw = resp.read()
                if resp.headers.get("Content-Encoding", "").lower() == "gzip" or raw[:2] == b"\x1f\x8b":
                    raw = gzip.decompress(raw)
                payload = json.loads(raw.decode("utf-8"))
                return payload.get("data", []) if isinstance(payload, dict) else []
        except urllib.error.HTTPError as exc:
            if exc.code == 404:
                return []
            safe_msg = _redact_api_key(str(exc), api_key)
            if attempt == retries - 1:
                raise RuntimeError(f"[MLIT] HTTP {exc.code} failed ({city_code}/{year}): {safe_msg}") from None
            print(f"[MLIT] HTTP {exc.code} retry {attempt + 1}/{retries} ({city_code}/{year})", file=sys.stderr)
            time.sleep(2.5 * (attempt + 1))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, gzip.BadGzipFile, EOFError, OSError) as exc:
            safe_msg = _redact_api_key(str(exc), api_key)
            if attempt == retries - 1:
                raise RuntimeError(f"[MLIT] request failed ({city_code}/{year}): {safe_msg}") from None
            print(f"[MLIT] retry {attempt + 1}/{retries} ({city_code}/{year}): {safe_msg}", file=sys.stderr)
            time.sleep(2.5 * (attempt + 1))
    return []


def compute_median_price_per_sqm_man(records: list[dict]) -> tuple[float | None, int]:
    sqm_prices: list[float] = []
    for r in records:
        try:
            trade_price = float(str(r.get("TradePrice", "")).replace(",", ""))
            area_raw = str(r.get("Area", "")).replace(",", "").replace("㎡以上", "").strip()
            area = float(area_raw)
            if trade_price > 0 and 15 <= area <= 500:
                sqm_prices.append((trade_price / area) / 10000.0)
        except ValueError:
            continue
    if not sqm_prices:
        return None, 0
    return round(float(statistics.median(sqm_prices)), 2), len(sqm_prices)


def resolve_finalized_years(api_key: str) -> list[int]:
    current_year = int(time.strftime("%Y", time.gmtime()))
    candidate_end = current_year - 1
    ready_count = 0
    for code in PROBE_CODES:
        records = fetch_city_year(api_key, code, candidate_end)
        _, count = compute_median_price_per_sqm_man(records)
        if count >= MIN_PROBE_SAMPLES:
            ready_count += 1
        time.sleep(0.6)
    if ready_count < (len(PROBE_CODES) // 2 + 1):
        print(
            f"[MLIT] year {candidate_end} has insufficient samples "
            f"({ready_count}/{len(PROBE_CODES)} cities >= {MIN_PROBE_SAMPLES}); sliding back 1 year."
        )
        end_year = current_year - 2
    else:
        end_year = candidate_end
    return [end_year - offset for offset in range(4, -1, -1)]


def main() -> int:
    api_key = os.environ.get("MLIT_API_KEY", "").strip()
    require_live = "--require-live" in sys.argv
    if not api_key:
        msg = "[MLIT] MLIT_API_KEY is not set; skipping live fetch."
        if require_live:
            print(msg, file=sys.stderr)
            return 1
        print(msg)
        return 0

    master = json.loads(MASTER_PATH.read_text(encoding="utf-8"))
    years = resolve_finalized_years(api_key)
    print(f"[MLIT] resolved 5 finalized years: {years}")

    by_code: dict[str, dict] = {}
    valid_city_count = 0
    for idx, city in enumerate(master, 1):
        code = city["code"]
        series: list[dict] = []
        for yr in years:
            records = fetch_city_year(api_key, code, yr)
            med, count = compute_median_price_per_sqm_man(records)
            series.append({"year": yr, "median_man_per_sqm": med, "sample_count": count})
            time.sleep(0.75)
        if all(isinstance(pt["median_man_per_sqm"], (int, float)) and pt["median_man_per_sqm"] > 0 for pt in series):
            valid_city_count += 1
        by_code[code] = {
            "name": city["name"],
            "pref": city["pref"],
            "series": series,
        }
        if idx % 10 == 0 or idx == len(master):
            print(f"[MLIT] progress {idx}/{len(master)} (valid_5y={valid_city_count})")

    if valid_city_count < MIN_VALID_CITIES:
        print(
            f"[MLIT] FAIL: only {valid_city_count}/{len(master)} cities had complete 5y series "
            f"(minimum required: {MIN_VALID_CITIES}).",
            file=sys.stderr,
        )
        return 1

    result = {
        "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "source": "国土交通省 不動産情報ライブラリ API (XIT001)",
        "years": years,
        "valid_city_count": valid_city_count,
        "cities": by_code,
    }
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
    print(f"[MLIT] saved {OUT_PATH} ({valid_city_count}/{len(by_code)} valid cities).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
