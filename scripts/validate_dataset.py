"""Strict validator & regression gate for data/generated/cities_100.json."""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATA_PATH = ROOT / "data" / "generated" / "cities_100.json"

REQUIRED_NUM_FIELDS = (
    "population_latest",
    "population_change_5y_pct",
    "net_migration_annual",
    "working_age_pct",
    "elderly_pct",
    "vacancy_rate_pct",
    "vacancy_change_5y_pt",
    "cpi_regional_index",
    "price_per_sqm_man",
    "price_change_5y_pct",
    "rent_yen_per_sqm",
    "maintenance_risk_score",
)


def fail(msg: str) -> None:
    print(f"[validate_dataset] FAIL: {msg}", file=sys.stderr)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default=str(DEFAULT_DATA_PATH))
    parser.add_argument("--baseline", default="")
    parser.add_argument("--min-live-mlit", type=int, default=0)
    parser.add_argument("--min-live-estat", type=int, default=0)
    args = parser.parse_args()

    data_path = Path(args.data)
    if not data_path.exists():
        fail(f"missing {data_path}")
        return 1

    try:
        data = json.loads(data_path.read_text(encoding="utf-8"))
    except Exception as exc:
        fail(f"invalid JSON: {exc}")
        return 1

    errors: list[str] = []
    meta = data.get("meta", {})
    for key in (
        "generated_at",
        "content_hash",
        "fiscal_year_label",
        "data_source_mode",
        "population_years",
        "population_latest_year",
        "price_years",
        "estat_credit",
        "mlit_credit",
    ):
        if not meta.get(key):
            errors.append(f"meta.{key} is missing")

    cities = data.get("cities", [])
    if len(cities) != 100:
        errors.append(f"expected exactly 100 cities, got {len(cities)}")

    codes = set()
    slugs = set()
    mlit_live = 0
    estat_live = 0

    for i, c in enumerate(cities):
        label = c.get("slug") or c.get("code") or f"index={i}"
        code = str(c.get("code", ""))
        slug = str(c.get("slug", ""))
        if len(code) != 5 or not code.isdigit():
            errors.append(f"{label}: invalid 5-digit code '{code}'")
        if code in codes:
            errors.append(f"{label}: duplicate code '{code}'")
        codes.add(code)

        if not slug:
            errors.append(f"{label}: missing slug")
        if slug in slugs:
            errors.append(f"{label}: duplicate slug '{slug}'")
        slugs.add(slug)

        if "population_2025" in c:
            errors.append(f"{label}: legacy key population_2025 must not remain")

        for field in REQUIRED_NUM_FIELDS:
            val = c.get(field)
            if not isinstance(val, (int, float)) or not math.isfinite(val):
                errors.append(f"{label}: non-finite field {field}={val!r}")

        if c.get("population_latest", 0) <= 0:
            errors.append(f"{label}: population_latest must be > 0")
        vac = c.get("vacancy_rate_pct", -1)
        if not (0.0 <= vac <= 60.0):
            errors.append(f"{label}: vacancy_rate_pct out of range: {vac}")
        cpi = c.get("cpi_regional_index", -1)
        if not (80.0 <= cpi <= 130.0):
            errors.append(f"{label}: cpi_regional_index out of range: {cpi}")

        pop_s = c.get("population_series", [])
        pr_s = c.get("price_per_sqm_series_man", [])
        if len(pop_s) != 5 or any(not isinstance(v, (int, float)) or v <= 0 for v in pop_s):
            errors.append(f"{label}: invalid population_series")
        if len(pr_s) != 5 or any(not isinstance(v, (int, float)) or v <= 0 for v in pr_s):
            errors.append(f"{label}: invalid price_per_sqm_series_man")

        srcs = c.get("live_sources") or []
        if "mlit_xit001" in srcs:
            mlit_live += 1
        if any(s.startswith("estat_") for s in srcs):
            estat_live += 1

    if args.min_live_mlit > 0 and mlit_live < args.min_live_mlit:
        errors.append(f"mlit live count {mlit_live} < required {args.min_live_mlit}")
    if args.min_live_estat > 0 and estat_live < args.min_live_estat:
        errors.append(f"estat live count {estat_live} < required {args.min_live_estat}")

    # Regression gate against previous valid snapshot
    if args.baseline:
        bp = Path(args.baseline)
        if bp.exists():
            prev = json.loads(bp.read_text(encoding="utf-8"))
            prev_live = int(prev.get("meta", {}).get("live_override_cities", 0))
            curr_live = int(meta.get("live_override_cities", 0))
            if curr_live < prev_live:
                errors.append(f"regression: live_override_cities dropped from {prev_live} to {curr_live}")

            prev_map = {c["code"]: c for c in prev.get("cities", []) if "code" in c}
            for c in cities:
                p = prev_map.get(c.get("code"))
                if not p:
                    continue
                prev_pop = p.get("population_latest", p.get("population_2025", 0))
                curr_pop = c.get("population_latest", 0)
                if prev_pop > 0 and abs(curr_pop - prev_pop) / prev_pop > 0.15:
                    errors.append(f"{c['slug']}: population_latest jumped >15% ({prev_pop} -> {curr_pop})")

                prev_vac = p.get("vacancy_rate_pct", 0.0)
                curr_vac = c.get("vacancy_rate_pct", 0.0)
                if abs(curr_vac - prev_vac) > 10.0:
                    errors.append(f"{c['slug']}: vacancy_rate_pct jumped >10pt ({prev_vac} -> {curr_vac})")

                prev_pr = p.get("price_per_sqm_man", 0.0)
                curr_pr = c.get("price_per_sqm_man", 0.0)
                if prev_pr > 0 and abs(curr_pr - prev_pr) / prev_pr > 0.40:
                    errors.append(f"{c['slug']}: price_per_sqm_man jumped >40% ({prev_pr} -> {curr_pr})")

    if errors:
        for e in errors[:30]:
            fail(e)
        if len(errors) > 30:
            fail(f"... and {len(errors) - 30} more errors")
        return 1

    print(
        f"[validate_dataset] PASS: {len(cities)} cities validated "
        f"(mode={meta.get('data_source_mode')}, live_overrides={meta.get('live_override_cities', 0)}, "
        f"mlit_live={mlit_live}, estat_live={estat_live})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
