"""MLIT Real Estate Information Library API (XIT001) fetcher (stdlib only)."""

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
            if attempt == retries - 1:
                raise
            print(f"[MLIT] HTTP {exc.code} retry {attempt + 1}/{retries} ({city_code}/{year})", file=sys.stderr)
            time.sleep(2.5 * (attempt + 1))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
            if attempt == retries - 1:
                raise
            print(f"[MLIT] retry {attempt + 1}/{retries} ({city_code}/{year}): {exc}", file=sys.stderr)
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


def main() -> int:
    api_key = os.environ.get("MLIT_API_KEY", "").strip()
    require_live = "--require-live" in sys.argv
    if not api_key:
        msg = "[MLIT] MLIT_API_KEY is not set; skipping live fetch (baseline snapshot will be preserved)."
        if require_live:
            print(msg, file=sys.stderr)
            return 1
        print(msg)
        return 0

    master = json.loads(MASTER_PATH.read_text(encoding="utf-8"))
    current_year = int(time.strftime("%Y", time.gmtime()))
    years = [current_year - offset for offset in range(5, 0, -1)]

    by_code: dict[str, dict] = {}
    for idx, city in enumerate(master, 1):
        code = city["code"]
        series: list[dict] = []
        for yr in years:
            records = fetch_city_year(api_key, code, yr)
            med, count = compute_median_price_per_sqm_man(records)
            series.append({"year": yr, "median_man_per_sqm": med, "sample_count": count})
            time.sleep(0.75)
        by_code[code] = {
            "name": city["name"],
            "pref": city["pref"],
            "series": series,
        }
        if idx % 10 == 0 or idx == len(master):
            print(f"[MLIT] progress {idx}/{len(master)}")

    result = {
        "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "source": "国土交通省 不動産情報ライブラリ API (XIT001)",
        "years": years,
        "cities": by_code,
    }
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
    print(f"[MLIT] saved {OUT_PATH} ({len(by_code)} cities).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
