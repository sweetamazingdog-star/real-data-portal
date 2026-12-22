"""Fetch daily official market risk indicators from FRED public CSVs (stdlib only)."""

from __future__ import annotations

import csv
import io
import json
import math
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_PATH = ROOT / "data" / "market_indicators" / "latest.json"

SERIES = {
    "vix": {
        "label": "VIX指数（恐怖指数）",
        "unit": "",
        "decimals": 2,
        "url": "https://fred.stlouisfed.org/graph/fredgraph.csv?id=VIXCLS",
        "fallback": {"date": "2026-01-01", "value": 16.5, "delta": 0.0},
    },
    "us10y": {
        "label": "米10年債利回り",
        "unit": "%",
        "decimals": 2,
        "url": "https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS10",
        "fallback": {"date": "2026-01-01", "value": 4.25, "delta": 0.0},
    },
    "wti": {
        "label": "WTI原油価格",
        "unit": "ドル",
        "decimals": 2,
        "url": "https://fred.stlouisfed.org/graph/fredgraph.csv?id=DCOILWTICO",
        "fallback": {"date": "2026-01-01", "value": 68.5, "delta": 0.0},
    },
    "usdjpy": {
        "label": "ドル円為替レート",
        "unit": "円",
        "decimals": 2,
        "url": "https://fred.stlouisfed.org/graph/fredgraph.csv?id=DEXJPUS",
        "fallback": {"date": "2026-01-01", "value": 152.0, "delta": 0.0},
    },
}


def classify_vix(vix: float) -> tuple[str, str]:
    if not math.isfinite(vix):
        return "unknown", "取得中"
    if vix < 20.0:
        return "normal", "平常水準"
    if vix < 30.0:
        return "caution", "警戒水準"
    return "shock", "ショック水準"


def fetch_latest_two(url: str, decimals: int = 2) -> tuple[str, float, float]:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "RealDataLabMarketUpdater/1.0 (+https://real-data-portal.pages.dev)"},
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        text = resp.read().decode("utf-8", errors="replace")

    reader = csv.reader(io.StringIO(text))
    next(reader, None)  # header: DATE or observation_date

    valid_rows: list[tuple[str, float]] = []
    for row in reader:
        if len(row) < 2:
            continue
        date_str = row[0].strip()
        val_str = row[1].strip()
        if not date_str or not val_str or val_str == ".":
            continue
        try:
            val = float(val_str)
        except ValueError:
            continue
        if not math.isfinite(val):
            continue
        valid_rows.append((date_str, val))

    if not valid_rows:
        raise ValueError("no valid observations found in CSV")

    latest_date, latest_val = valid_rows[-1]
    prev_val = valid_rows[-2][1] if len(valid_rows) >= 2 else latest_val
    rounded_latest = round(latest_val, decimals)
    rounded_delta = round(latest_val - prev_val, decimals)
    return latest_date, rounded_latest, rounded_delta


def load_existing() -> dict:
    if not OUT_PATH.exists():
        return {}
    try:
        return json.loads(OUT_PATH.read_text(encoding="utf-8"))
    except Exception:
        return {}


def main() -> int:
    existing = load_existing()
    prev_indicators = existing.get("indicators", {}) if isinstance(existing, dict) else {}

    indicators: dict[str, dict] = {}
    fetched_count = 0
    failed_keys: list[str] = []

    for key, spec in SERIES.items():
        try:
            obs_date, value, delta = fetch_latest_two(spec["url"], spec["decimals"])
            indicators[key] = {
                "label": spec["label"],
                "unit": spec["unit"],
                "value": value,
                "delta": delta,
                "date": obs_date,
                "source_url": spec["url"],
            }
            fetched_count += 1
            print(f"[market] OK {key}: {value}{spec['unit']} (delta {delta:+.2f}, date {obs_date})")
        except Exception as exc:
            failed_keys.append(key)
            prev = prev_indicators.get(key)
            if isinstance(prev, dict) and isinstance(prev.get("value"), (int, float)) and prev.get("date"):
                indicators[key] = {
                    "label": spec["label"],
                    "unit": spec["unit"],
                    "value": prev["value"],
                    "delta": prev.get("delta", 0.0),
                    "date": prev["date"],
                    "source_url": spec["url"],
                }
                print(f"[market] WARN {key}: fetch failed ({exc}); kept previous value {prev['value']} ({prev['date']})")
            else:
                fb = spec["fallback"]
                indicators[key] = {
                    "label": spec["label"],
                    "unit": spec["unit"],
                    "value": fb["value"],
                    "delta": fb["delta"],
                    "date": fb["date"],
                    "source_url": spec["url"],
                }
                print(f"[market] WARN {key}: fetch failed ({exc}); used initial fallback {fb['value']} ({fb['date']})")

    vix_status, vix_status_label = classify_vix(float(indicators["vix"]["value"]))
    as_of_date = max(str(v["date"]) for v in indicators.values())

    # Compare substantive fields to avoid pointless timestamp-only commits
    if isinstance(prev_indicators, dict) and set(prev_indicators.keys()) == set(SERIES.keys()):
        same = (
            existing.get("vix_status") == vix_status
            and existing.get("as_of_date") == as_of_date
            and all(
                prev_indicators[k].get("date") == indicators[k]["date"]
                and prev_indicators[k].get("value") == indicators[k]["value"]
                and prev_indicators[k].get("delta") == indicators[k]["delta"]
                for k in SERIES
            )
        )
        if same:
            print("[market] No substantive change; keeping existing latest.json.")
            return 0

    payload = {
        "as_of_date": as_of_date,
        "updated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "FRED（米セントルイス連銀）",
        "vix_status": vix_status,
        "vix_status_label": vix_status_label,
        "fetch_mode": "live" if not failed_keys else ("partial" if fetched_count > 0 else "fallback"),
        "indicators": indicators,
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[market] Wrote {OUT_PATH} (mode={payload['fetch_mode']}, as_of={as_of_date}, vix_status={vix_status})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
