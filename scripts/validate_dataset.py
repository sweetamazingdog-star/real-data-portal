"""Strict validator for data/generated/cities_100.json (failsafe gate)."""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_PATH = ROOT / "data" / "generated" / "cities_100.json"

REQUIRED_NUM_FIELDS = (
    "population_2025",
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
    if not DATA_PATH.exists():
        fail(f"missing {DATA_PATH}")
        return 1

    try:
        data = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    except Exception as exc:
        fail(f"invalid JSON: {exc}")
        return 1

    errors: list[str] = []
    meta = data.get("meta", {})
    for key in ("generated_at", "data_source_mode", "estat_credit", "mlit_credit"):
        if not meta.get(key):
            errors.append(f"meta.{key} is missing")

    cities = data.get("cities", [])
    if len(cities) != 100:
        errors.append(f"expected exactly 100 cities, got {len(cities)}")

    codes = set()
    slugs = set()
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

        for field in REQUIRED_NUM_FIELDS:
            val = c.get(field)
            if not isinstance(val, (int, float)) or not math.isfinite(val):
                errors.append(f"{label}: non-finite field {field}={val!r}")

        if c.get("population_2025", 0) <= 0:
            errors.append(f"{label}: population_2025 must be > 0")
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

    if errors:
        for e in errors[:30]:
            fail(e)
        if len(errors) > 30:
            fail(f"... and {len(errors) - 30} more errors")
        return 1

    print(
        f"[validate_dataset] PASS: {len(cities)} cities validated "
        f"(mode={meta.get('data_source_mode')}, live_overrides={meta.get('live_override_cities', 0)})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
