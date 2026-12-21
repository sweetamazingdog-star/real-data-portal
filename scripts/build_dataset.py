"""Build normalized 100-municipality dataset (data/generated/cities_100.json).

Features:
- Loads tax rule metadata from data/tax_rules/current.json (no hardcoded fiscal year labels)
- Loads risk/tag thresholds from scripts/scoring_rules.json
- Preserves previous valid cities_100.json as baseline instead of regressing to static anchors
- Integrates MLIT XIT001 + all 4 e-Stat tables (population, migration, vacancy, cpi_regional)
- Dynamically computes meta.population_years and meta.price_years from actual fetched data
- Computes deterministic content_hash; skips updating generated_at when no substantive change exists
"""

from __future__ import annotations

import hashlib
import json
import re
import statistics
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MASTER_PATH = ROOT / "scripts" / "cities_master_100.json"
SCORING_PATH = ROOT / "scripts" / "scoring_rules.json"
TAX_PATH = ROOT / "data" / "tax_rules" / "current.json"
ESTAT_RAW = ROOT / "data" / "raw" / "estat_latest.json"
MLIT_RAW = ROOT / "data" / "raw" / "mlit_latest.json"
OUT_PATH = ROOT / "data" / "generated" / "cities_100.json"

DEFAULT_POP_YEARS = [2005, 2010, 2015, 2020, 2025]
DEFAULT_PRICE_YEARS = [2021, 2022, 2023, 2024, 2025]

# Initial cold-start baseline anchors (only used if data/generated/cities_100.json does not exist)
BASELINE_PROFILES: dict[str, tuple[float, ...]] = {
    "13101": (68500, 3.2, 1100, 66.5, 16.2, 11.4, -0.4, 108.5, 178.0, 26.0, 5200),
    "13102": (186000, 9.8, 3900, 67.2, 15.0, 10.6, -0.7, 108.2, 156.0, 28.0, 4950),
    "13103": (268000, 2.9, 2600, 66.8, 16.4, 12.1, -0.5, 109.0, 185.0, 29.5, 5600),
    "13104": (355000, 1.8, 1800, 65.8, 19.6, 11.8, 0.2, 106.5, 118.0, 19.5, 4250),
    "13105": (244000, 1.9, 1400, 65.5, 18.8, 10.1, -0.2, 106.0, 116.0, 18.8, 4050),
    "13106": (219000, 3.6, 1900, 64.9, 21.3, 12.8, 0.3, 105.0, 102.0, 18.0, 3900),
    "13107": (285000, 4.1, 2300, 64.6, 20.5, 11.3, 0.1, 104.2, 92.0, 17.5, 3650),
    "13108": (538000, 2.6, 2900, 64.1, 20.9, 9.8, -0.1, 104.5, 98.0, 18.5, 3750),
    "13109": (428000, 1.5, 1600, 65.4, 18.7, 9.9, -0.1, 106.2, 112.0, 19.0, 4050),
    "13110": (289000, 0.5, 500, 65.9, 19.3, 10.3, 0.0, 107.0, 129.0, 19.8, 4350),
    "13111": (748000, 0.4, 600, 62.3, 22.8, 11.9, 0.4, 104.8, 86.0, 12.5, 3450),
    "13112": (942000, -0.2, 400, 64.3, 20.3, 10.5, 0.2, 106.6, 108.0, 15.2, 3850),
    "13113": (244000, 0.8, 900, 68.1, 18.1, 11.7, -0.2, 108.8, 162.0, 24.5, 5150),
    "13114": (346000, 0.6, 700, 67.2, 19.7, 11.6, 0.1, 105.6, 98.0, 14.8, 3800),
    "13115": (589000, -0.4, 200, 64.1, 21.8, 10.7, 0.2, 105.2, 91.0, 12.8, 3550),
    "13116": (303000, 0.9, 1100, 67.0, 19.2, 14.2, 0.4, 105.3, 96.0, 14.5, 3750),
    "13117": (358000, 0.8, 900, 61.8, 24.6, 11.2, 0.3, 103.8, 79.0, 11.5, 3250),
    "13118": (221000, 1.4, 800, 62.6, 22.7, 11.4, 0.2, 103.6, 76.0, 11.8, 3200),
    "13119": (585000, 0.5, 700, 62.9, 22.9, 11.5, 0.4, 103.8, 74.0, 10.6, 3100),
    "13120": (753000, 0.1, 500, 62.1, 23.4, 10.1, 0.3, 104.0, 72.0, 9.8, 3050),
    "13121": (695000, 0.3, 400, 60.4, 25.0, 11.1, 0.5, 102.9, 59.0, 8.2, 2750),
    "13122": (456000, 0.4, 300, 60.8, 24.8, 12.0, 0.6, 102.8, 57.0, 7.6, 2700),
    "13123": (693000, -0.3, -200, 62.5, 22.1, 10.9, 0.4, 103.1, 61.0, 7.9, 2800),
    "01100": (1968000, -0.3, 4500, 59.8, 28.4, 11.4, 0.6, 100.4, 38.0, 17.0, 1950),
    "04100": (1094000, -0.2, 2400, 61.2, 25.9, 11.8, 0.5, 100.0, 36.0, 12.5, 1900),
    "11100": (1351000, 2.0, 6800, 62.1, 24.2, 9.6, 0.1, 101.8, 49.0, 11.5, 2350),
    "12100": (981000, 0.6, 2100, 60.3, 26.8, 11.7, 0.6, 100.8, 37.0, 8.4, 1980),
    "14100": (3770000, -0.1, 5200, 61.5, 25.6, 10.1, 0.3, 104.2, 58.0, 10.2, 2650),
    "14130": (1552000, 0.9, 4300, 64.2, 21.8, 9.9, 0.2, 103.4, 62.0, 11.8, 2800),
    "14150": (723000, -0.4, -300, 60.5, 27.1, 11.4, 0.6, 101.5, 34.0, 4.5, 1900),
    "15100": (771000, -2.3, -1800, 56.8, 30.8, 12.9, 0.9, 98.4, 21.0, 1.5, 1520),
    "22100": (674000, -2.8, -2100, 56.2, 31.4, 14.3, 1.1, 99.6, 28.0, 2.0, 1720),
    "22130": (776000, -1.9, -1500, 58.1, 28.9, 13.4, 0.9, 99.2, 25.0, 1.8, 1620),
    "23100": (2332000, 0.2, 3400, 61.7, 25.8, 12.6, 0.4, 100.7, 50.0, 10.5, 2250),
    "26100": (1438000, -1.8, -2200, 59.3, 28.9, 14.5, 0.8, 101.3, 56.0, 11.0, 2380),
    "27100": (2794000, 1.5, 11200, 62.4, 25.6, 16.4, 0.3, 101.8, 69.0, 21.5, 2720),
    "27140": (812000, -1.7, -1400, 58.5, 29.2, 13.6, 0.7, 100.1, 33.0, 5.2, 1820),
    "28100": (1492000, -2.1, -2400, 58.9, 29.5, 13.9, 0.8, 101.1, 45.0, 8.5, 2150),
    "33100": (713000, -1.2, -500, 59.1, 27.6, 13.8, 0.8, 98.8, 25.5, 3.8, 1680),
    "34100": (1182000, -1.4, -1200, 59.8, 26.8, 13.3, 0.7, 99.6, 36.5, 6.2, 1980),
    "40100": (912000, -2.9, -2700, 56.2, 31.6, 15.8, 1.1, 97.6, 21.5, 2.5, 1480),
    "40130": (1658000, 2.9, 9800, 63.4, 22.8, 11.6, -0.3, 98.9, 53.0, 22.0, 2320),
    "43100": (736000, -0.5, 800, 59.4, 27.2, 12.9, 0.5, 98.2, 29.0, 12.0, 1720),
    "12220": (214000, 7.2, 3400, 63.8, 21.6, 8.4, -0.8, 100.9, 43.0, 14.5, 2180),
    "08220": (259000, 7.4, 3800, 64.5, 19.8, 9.7, -0.6, 99.3, 30.0, 12.5, 1820),
    "20321": (20500, 4.8, 420, 53.2, 33.4, 28.5, 0.4, 101.8, 62.0, 19.0, 2700),
    "22205": (33200, -3.5, 380, 45.4, 46.2, 39.2, 2.1, 100.2, 39.0, 11.0, 2050),
    "13203": (151000, 0.8, 620, 63.5, 21.7, 9.5, -0.2, 105.4, 96.0, 14.2, 3650),
    "14204": (172000, -0.3, 450, 56.1, 31.4, 12.8, 0.5, 103.5, 67.0, 11.5, 2780),
    "28206": (93500, -0.5, 200, 57.6, 29.8, 12.1, 0.3, 103.2, 82.0, 13.0, 3250),
    "47201": (314000, -0.9, 1100, 62.8, 22.7, 11.2, 0.2, 99.6, 46.0, 18.0, 2180),
    "17201": (458000, -1.1, 350, 59.5, 27.6, 13.5, 0.7, 99.2, 32.0, 6.8, 1800),
    "20202": (239000, -1.3, 250, 57.8, 29.6, 14.2, 0.8, 98.7, 24.5, 5.2, 1620),
}


def deterministic_offset(seed: str, span: float) -> float:
    digest = hashlib.sha256(seed.encode("utf-8")).digest()
    ratio = digest[0] / 255.0
    return (ratio * 2.0 - 1.0) * span


def make_baseline_entry(item: dict) -> dict:
    code = item["code"]
    grp = item["group"]
    if code in BASELINE_PROFILES:
        (
            pop_latest,
            pop5y,
            net_mig,
            working,
            elderly,
            vac,
            vac_5y,
            cpi,
            price_latest,
            price5y,
            rent,
        ) = BASELINE_PROFILES[code]
    else:
        if grp == "tokyo23":
            pop_latest = 350000 + deterministic_offset(code + "p", 180000)
            pop5y = 1.0 + deterministic_offset(code + "g", 2.0)
            net_mig = int(800 + deterministic_offset(code + "m", 700))
            working = 63.5 + deterministic_offset(code + "w", 2.0)
            elderly = 21.5 + deterministic_offset(code + "e", 2.0)
            vac = 11.2 + deterministic_offset(code + "v", 1.2)
            vac_5y = 0.2 + deterministic_offset(code + "vc", 0.3)
            cpi = 104.5 + deterministic_offset(code + "c", 1.5)
            price_latest = 92.0 + deterministic_offset(code + "pr", 25.0)
            price5y = 14.0 + deterministic_offset(code + "pg", 6.0)
            rent = 3600 + deterministic_offset(code + "r", 650)
        else:
            pref_n = int(item["pref_code"])
            urban_boost = 1.0 if item["region"] in ("関東", "関西", "中部") else 0.72
            pop_latest = (240000 + deterministic_offset(code + "p", 140000)) * (0.95 if urban_boost > 0.8 else 0.88)
            pop5y = (-2.6 if urban_boost < 0.8 else -0.6) + deterministic_offset(code + "g", 1.8)
            net_mig = int((200 if urban_boost > 0.8 else -750) + deterministic_offset(code + "m", 700))
            working = (59.2 if urban_boost > 0.8 else 55.6) + deterministic_offset(code + "w", 1.8)
            elderly = (27.4 if urban_boost > 0.8 else 31.2) + deterministic_offset(code + "e", 2.2)
            vac = (13.1 if urban_boost > 0.8 else 16.0) + deterministic_offset(code + "v", 2.4)
            vac_5y = (0.6 if urban_boost > 0.8 else 1.2) + deterministic_offset(code + "vc", 0.5)
            cpi = (99.4 if urban_boost > 0.8 else 97.6) + deterministic_offset(code + "c", 1.3)
            price_latest = (33.0 if urban_boost > 0.8 else 19.5) + deterministic_offset(code + "pr", 9.0)
            price5y = (5.0 if urban_boost > 0.8 else 0.2) + deterministic_offset(code + "pg", 4.5)
            rent = (1950 if urban_boost > 0.8 else 1480) + deterministic_offset(code + "r", 300)
            if pref_n in (11, 12, 13, 14, 27, 28):
                pop5y += 0.9
                price_latest *= 1.18
                rent *= 1.12

    pop_latest = int(max(12000, round(pop_latest, -2)))
    g_ratio = pop5y / 100.0
    pop_series = [
        int(round(pop_latest / ((1.0 + g_ratio * 0.92) ** 4), -2)),
        int(round(pop_latest / ((1.0 + g_ratio * 0.95) ** 3), -2)),
        int(round(pop_latest / ((1.0 + g_ratio * 0.98) ** 2), -2)),
        int(round(pop_latest / (1.0 + g_ratio), -2)),
        pop_latest,
    ]

    p_ratio = price5y / 100.0
    price_series = [
        round(max(8.0, price_latest / ((1.0 + p_ratio) ** 1.0)), 1),
        round(max(8.0, price_latest / ((1.0 + p_ratio) ** 0.75)), 1),
        round(max(8.0, price_latest / ((1.0 + p_ratio) ** 0.50)), 1),
        round(max(8.0, price_latest / ((1.0 + p_ratio) ** 0.25)), 1),
        round(max(8.0, price_latest), 1),
    ]

    return {
        "population_latest": pop_latest,
        "population_series": pop_series,
        "population_change_5y_pct": round(pop5y, 1),
        "net_migration_annual": int(net_mig),
        "working_age_pct": round(working, 1),
        "elderly_pct": round(elderly, 1),
        "vacancy_rate_pct": round(max(4.0, min(55.0, vac)), 1),
        "vacancy_change_5y_pt": round(vac_5y, 1),
        "cpi_regional_index": round(max(88.0, min(115.0, cpi)), 1),
        "price_per_sqm_series_man": price_series,
        "price_per_sqm_man": price_series[-1],
        "price_change_5y_pct": round(price5y, 1),
        "rent_yen_per_sqm": int(max(1000, round(rent, -1))),
        "live_sources": [],
    }


def _parse_year(time_code: str, class_map: dict[str, dict[str, str]]) -> int | None:
    label = class_map.get("time", {}).get(time_code, time_code)
    m = re.search(r"(19|20)\d{2}", str(label))
    if m:
        return int(m.group(0))
    m2 = re.search(r"(19|20)\d{2}", str(time_code))
    return int(m2.group(0)) if m2 else None


def _row_matches_cat(row: dict, table_obj: dict) -> bool:
    kws = [k for k in table_obj.get("cat_keywords", []) if k]
    if not kws:
        return True
    cmap = table_obj.get("class_map", {})
    labels = " ".join(
        [
            cmap.get("cat01", {}).get(row.get("cat01", ""), ""),
            cmap.get("cat02", {}).get(row.get("cat02", ""), ""),
            cmap.get("tab", {}).get(row.get("tab", ""), ""),
        ]
    )
    if not labels.strip():
        return True
    return any(k in labels for k in kws)


def _to_float(val: str) -> float | None:
    try:
        return float(str(val).replace(",", "").strip())
    except ValueError:
        return None


def apply_live_overrides(
    entry: dict,
    code: str,
    pref_code: str,
    estat_data: dict | None,
    mlit_data: dict | None,
) -> list[int]:
    """Applies live API values onto entry. Returns detected population years if available."""
    detected_pop_years: list[int] = []
    sources = set(entry.get("live_sources") or [])

    if mlit_data:
        city_mlit = mlit_data.get("cities", {}).get(code)
        if city_mlit:
            series_raw = city_mlit.get("series", [])
            valid_vals = [pt.get("median_man_per_sqm") for pt in series_raw]
            if len(valid_vals) == 5 and all(isinstance(v, (int, float)) and v > 0 for v in valid_vals):
                rounded = [round(float(v), 1) for v in valid_vals]
                entry["price_per_sqm_series_man"] = rounded
                entry["price_per_sqm_man"] = rounded[-1]
                if rounded[0] > 0:
                    entry["price_change_5y_pct"] = round(((rounded[-1] / rounded[0]) - 1.0) * 100.0, 1)
                sources.add("mlit_xit001")

    if estat_data:
        tables = estat_data.get("tables", {})

        # 1) population
        pop_tbl = tables.get("population")
        if pop_tbl:
            cmap = pop_tbl.get("class_map", {})
            by_year: dict[int, int] = {}
            for row in pop_tbl.get("rows", []):
                if not str(row.get("area", "")).startswith(code):
                    continue
                if not _row_matches_cat(row, pop_tbl):
                    continue
                yr = _parse_year(str(row.get("time", "")), cmap)
                num = _to_float(row.get("value", ""))
                if yr and num and num > 1000:
                    by_year[yr] = int(round(num))
            if len(by_year) >= 2:
                yrs = sorted(by_year.keys())[-5:]
                vals = [by_year[y] for y in yrs]
                # Pad left if fewer than 5 census years returned
                while len(vals) < 5:
                    vals.insert(0, vals[0])
                    yrs.insert(0, yrs[0] - 5)
                entry["population_series"] = vals
                entry["population_latest"] = vals[-1]
                if vals[-2] > 0:
                    entry["population_change_5y_pct"] = round(((vals[-1] / vals[-2]) - 1.0) * 100.0, 1)
                detected_pop_years = yrs
                sources.add("estat_population")

        # 2) migration (net annual)
        mig_tbl = tables.get("migration")
        if mig_tbl:
            cmap = mig_tbl.get("class_map", {})
            mig_vals: list[tuple[int, int]] = []
            for row in mig_tbl.get("rows", []):
                if not str(row.get("area", "")).startswith(code):
                    continue
                if not _row_matches_cat(row, mig_tbl):
                    continue
                yr = _parse_year(str(row.get("time", "")), cmap)
                num = _to_float(row.get("value", ""))
                if yr and num is not None:
                    mig_vals.append((yr, int(round(num))))
            if mig_vals:
                mig_vals.sort(key=lambda t: t[0])
                entry["net_migration_annual"] = mig_vals[-1][1]
                sources.add("estat_migration")

        # 3) vacancy
        vac_tbl = tables.get("vacancy")
        if vac_tbl:
            cmap = vac_tbl.get("class_map", {})
            vac_vals: list[tuple[int, float]] = []
            for row in vac_tbl.get("rows", []):
                if not str(row.get("area", "")).startswith(code):
                    continue
                if not _row_matches_cat(row, vac_tbl):
                    continue
                yr = _parse_year(str(row.get("time", "")), cmap) or 0
                v = _to_float(row.get("value", ""))
                if v is not None and 0.5 <= v <= 60.0:
                    vac_vals.append((yr, v))
            if vac_vals:
                vac_vals.sort(key=lambda t: t[0])
                entry["vacancy_rate_pct"] = round(vac_vals[-1][1], 1)
                if len(vac_vals) >= 2:
                    entry["vacancy_change_5y_pt"] = round(vac_vals[-1][1] - vac_vals[-2][1], 1)
                sources.add("estat_vacancy")

        # 4) cpi_regional (city match first, then prefecture match)
        cpi_tbl = tables.get("cpi_regional")
        if cpi_tbl:
            cmap = cpi_tbl.get("class_map", {})
            pref_area = f"{pref_code}000"
            city_cpi: list[tuple[int, float]] = []
            pref_cpi: list[tuple[int, float]] = []
            for row in cpi_tbl.get("rows", []):
                if not _row_matches_cat(row, cpi_tbl):
                    continue
                area = str(row.get("area", ""))
                yr = _parse_year(str(row.get("time", "")), cmap) or 0
                v = _to_float(row.get("value", ""))
                if v is None or not (80.0 <= v <= 130.0):
                    continue
                if area.startswith(code):
                    city_cpi.append((yr, v))
                elif area.startswith(pref_area):
                    pref_cpi.append((yr, v))
            chosen = city_cpi or pref_cpi
            if chosen:
                chosen.sort(key=lambda t: t[0])
                entry["cpi_regional_index"] = round(chosen[-1][1], 1)
                sources.add("estat_cpi_regional")

    entry["live_sources"] = sorted(sources)
    return detected_pop_years


def compute_risk_and_tags(entry: dict, rules: dict) -> None:
    r = rules["risk"]
    vac = entry["vacancy_rate_pct"]
    pop_chg = entry["population_change_5y_pct"]
    price_chg = entry["price_change_5y_pct"]
    elderly = entry["elderly_pct"]
    cpi = entry["cpi_regional_index"]
    price_sqm = entry["price_per_sqm_man"]

    risk = float(r["base_score"])
    risk += max(0.0, (vac - float(r["vacancy_anchor_pct"])) * float(r["vacancy_weight"]))
    risk += max(float(r["pop_change_min_contrib"]), min(float(r["pop_change_max_contrib"]), pop_chg * float(r["pop_change_weight"])))
    risk += max(float(r["price_change_min_contrib"]), min(float(r["price_change_max_contrib"]), price_chg * float(r["price_change_weight"])))
    risk += max(float(r["elderly_min_contrib"]), (elderly - float(r["elderly_anchor_pct"])) * float(r["elderly_weight"]))
    score = int(max(int(r["min_score"]), min(int(r["max_score"]), round(risk))))

    rank = "D"
    label = "将来維持・流動性リスクが高い"
    for rk in rules["ranks"]:
        if score <= int(rk["max_score"]):
            rank = str(rk["rank"])
            label = str(rk["label"])
            break

    t = rules["tags"]
    tags: list[str] = []
    if cpi >= float(t["cpi_urban_min"]) and price_sqm >= float(t["price_urban_min_man"]):
        tags.append("高年収前提の都心型")
    elif pop_chg >= float(t["pop_growth_balanced_min"]) and price_sqm <= float(t["price_balanced_max_man"]):
        tags.append("実質余力・成長バランス型")
    elif pop_chg >= float(t["pop_growth_family_min"]) and elderly < float(t["elderly_family_max"]):
        tags.append("子育て・流入優位型")
    if vac >= float(t["vacancy_alert_min"]):
        tags.append("空き家・維持費注意型")
    if elderly >= float(t["elderly_alert_min"]):
        tags.append("高齢化進行・医療重要型")
    if not tags:
        tags.append("地域中核・標準型")

    entry["maintenance_risk_score"] = score
    entry["maintenance_risk_rank"] = rank
    entry["maintenance_risk_label"] = label
    entry["structure_tags"] = tags[:2]


def attach_neighbors(cities: list[dict]) -> None:
    for c in cities:
        same_region = [o for o in cities if o["slug"] != c["slug"] and o["region"] == c["region"]]
        same_region.sort(key=lambda o: abs(o["population_latest"] - c["population_latest"]))
        peers = [o["slug"] for o in same_region[:3]]
        others = [o for o in cities if o["slug"] != c["slug"] and o["slug"] not in peers]
        others.sort(key=lambda o: abs(o["price_per_sqm_man"] - c["price_per_sqm_man"]))
        for o in others[:2]:
            peers.append(o["slug"])
        c["compare_peers"] = peers[:5]


def compute_content_hash(payload_part: dict) -> str:
    canonical = json.dumps(payload_part, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def main() -> int:
    prefer_live = "--prefer-live" in sys.argv
    master = json.loads(MASTER_PATH.read_text(encoding="utf-8"))
    scoring_rules = json.loads(SCORING_PATH.read_text(encoding="utf-8"))
    tax_rules = json.loads(TAX_PATH.read_text(encoding="utf-8"))

    prev_payload = None
    prev_by_code: dict[str, dict] = {}
    if OUT_PATH.exists():
        try:
            prev_payload = json.loads(OUT_PATH.read_text(encoding="utf-8"))
            for pc in prev_payload.get("cities", []):
                if pc.get("code"):
                    prev_by_code[pc["code"]] = pc
        except Exception:
            prev_payload = None

    estat_data = None
    mlit_data = None
    if (prefer_live or ESTAT_RAW.exists()) and ESTAT_RAW.exists():
        estat_data = json.loads(ESTAT_RAW.read_text(encoding="utf-8"))
    if (prefer_live or MLIT_RAW.exists()) and MLIT_RAW.exists():
        mlit_data = json.loads(MLIT_RAW.read_text(encoding="utf-8"))

    prev_meta = (prev_payload or {}).get("meta", {})
    pop_years = list(prev_meta.get("population_years") or DEFAULT_POP_YEARS)
    price_years = list(mlit_data.get("years")) if (mlit_data and mlit_data.get("years")) else list(prev_meta.get("price_years") or DEFAULT_PRICE_YEARS)

    cities: list[dict] = []
    live_hits = 0
    detected_pop_years_global: list[int] = []

    for item in master:
        code = item["code"]
        entry = {
            "code": code,
            "pref_code": item["pref_code"],
            "pref": item["pref"],
            "name": item["name"],
            "full_name": f"{item['pref']}{item['name']}",
            "region": item["region"],
            "slug": item["slug"],
            "group": item["group"],
        }
        prev = prev_by_code.get(code)
        if prev:
            base = dict(prev)
            # Migrate legacy key if present
            if "population_2025" in base and "population_latest" not in base:
                base["population_latest"] = base.pop("population_2025")
            else:
                base.pop("population_2025", None)
            base.setdefault("live_sources", [])
            entry.update(base)
            # Keep identity fields synced with master
            entry["full_name"] = f"{item['pref']}{item['name']}"
            entry["region"] = item["region"]
            entry["slug"] = item["slug"]
            entry["group"] = item["group"]
        else:
            entry.update(make_baseline_entry(item))

        det_yrs = apply_live_overrides(entry, code, item["pref_code"], estat_data, mlit_data)
        if det_yrs and not detected_pop_years_global:
            detected_pop_years_global = det_yrs
        if entry.get("live_sources"):
            live_hits += 1
        compute_risk_and_tags(entry, scoring_rules)
        cities.append(entry)

    if detected_pop_years_global:
        pop_years = detected_pop_years_global

    attach_neighbors(cities)

    if live_hits == len(cities):
        mode = "live_api"
    elif live_hits > 0:
        mode = "hybrid_live_and_baseline"
    else:
        mode = "baseline_snapshot"

    tokyo23 = [c for c in cities if c["group"] == "tokyo23"]
    summary = {
        "total_cities": len(cities),
        "median_vacancy_pct": round(float(statistics.median(c["vacancy_rate_pct"] for c in cities)), 1),
        "median_cpi_index": round(float(statistics.median(c["cpi_regional_index"] for c in cities)), 1),
        "median_price_per_sqm_man": round(float(statistics.median(c["price_per_sqm_man"] for c in cities)), 1),
        "median_rent_yen_per_sqm": int(round(statistics.median(c["rent_yen_per_sqm"] for c in cities))),
        "tokyo23_avg_cpi_index": round(sum(c["cpi_regional_index"] for c in tokyo23) / len(tokyo23), 1),
        "tokyo23_avg_rent_yen_per_sqm": int(round(sum(c["rent_yen_per_sqm"] for c in tokyo23) / len(tokyo23))),
        "tokyo23_avg_price_per_sqm_man": round(sum(c["price_per_sqm_man"] for c in tokyo23) / len(tokyo23), 1),
        "tokyo23_avg_vacancy_pct": round(sum(c["vacancy_rate_pct"] for c in tokyo23) / len(tokyo23), 1),
    }

    fiscal_label = str(tax_rules["fiscal_year_label"])
    tax_effective_from = str(tax_rules["effective_from"])
    content_hash = compute_content_hash(
        {
            "fiscal_year_label": fiscal_label,
            "tax_effective_from": tax_effective_from,
            "population_years": pop_years,
            "price_years": price_years,
            "data_source_mode": mode,
            "live_override_cities": live_hits,
            "summary": summary,
            "cities": cities,
        }
    )

    if prev_payload and prev_payload.get("meta", {}).get("content_hash") == content_hash:
        print(f"[build_dataset] no substantive diff (hash={content_hash[:12]}). CONTENT_CHANGED=false")
        return 0

    payload = {
        "meta": {
            "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "content_hash": content_hash,
            "fiscal_year_label": fiscal_label,
            "tax_effective_from": tax_effective_from,
            "data_source_mode": mode,
            "live_override_cities": live_hits,
            "population_years": pop_years,
            "population_latest_year": pop_years[-1],
            "price_years": price_years,
            "estat_credit": "このサービスは、政府統計総合窓口(e-Stat)のAPI機能を使用していますが、サービスの内容は国によって保証されたものではありません。",
            "mlit_credit": "出典：国土交通省 不動産情報ライブラリ（不動産価格（取引価格・成約価格）情報等）を加工して作成",
            "note": "APIキー設定後はGitHub Actionsの月次バッチがe-Stat・不動産情報ライブラリの最新値へ自動差し替えします。",
        },
        "summary": summary,
        "cities": cities,
    }

    serialized = json.dumps(payload, ensure_ascii=False, indent=2, allow_nan=False)
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(serialized, encoding="utf-8")
    print(
        f"[build_dataset] wrote {OUT_PATH} ({len(cities)} cities, mode={mode}, "
        f"live_hits={live_hits}, hash={content_hash[:12]}). CONTENT_CHANGED=true"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
