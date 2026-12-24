"""Check HTTP liveness of enabled affiliate URLs in src/config/affiliates.ts (stdlib only)."""

from __future__ import annotations

import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
AFF_PATH = ROOT / "src" / "config" / "affiliates.ts"


def extract_active_urls(ts_text: str) -> list[tuple[str, str]]:
    active: list[tuple[str, str]] = []
    # Restrict parsing strictly to the AFFILIATE_OFFERS object literal
    start_m = re.search(r"export\s+const\s+AFFILIATE_OFFERS\b[^=]*=\s*\{", ts_text)
    if not start_m:
        return active
    end_m = re.search(r"export\s+function\s+getActiveOffers\b", ts_text[start_m.end():])
    section = ts_text[start_m.end(): start_m.end() + end_m.start()] if end_m else ts_text[start_m.end():]

    # Match top-level offer blocks like sell_appraisal: { ... }
    pattern = re.compile(r"^\s*([a-z_]+)\s*:\s*\{([^{}]*)\}", re.DOTALL | re.MULTILINE)
    for m in pattern.finditer(section):
        key = m.group(1)
        block = m.group(2)
        if not re.search(r"\benabled\s*:\s*true\b", block):
            continue
        url_m = re.search(r"\burl\s*:\s*['\"]([^'\"]+)['\"]", block)
        if url_m and url_m.group(1).strip():
            active.append((key, url_m.group(1).strip()))
    return active


def check_url(url: str) -> tuple[bool, str]:
    headers = {"User-Agent": "RealDataLabLinkCheck/1.0"}
    for method in ("HEAD", "GET"):
        req = urllib.request.Request(url, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                if 200 <= resp.status < 400:
                    return True, f"HTTP {resp.status}"
                return False, f"HTTP {resp.status}"
        except urllib.error.HTTPError as exc:
            if method == "HEAD" and exc.code in (403, 405, 501):
                continue
            return False, f"HTTP {exc.code}"
        except Exception as exc:
            if method == "HEAD":
                continue
            return False, str(exc)[:120]
    return False, "unreachable"


def main() -> int:
    if not AFF_PATH.exists():
        print(f"[check_affiliates] FAIL: missing {AFF_PATH}", file=sys.stderr)
        return 1
    urls = extract_active_urls(AFF_PATH.read_text(encoding="utf-8"))
    if not urls:
        print("[check_affiliates] PASS: 0 active affiliate URLs (skip).")
        return 0

    broken: list[str] = []
    for key, url in urls:
        ok, detail = check_url(url)
        status = "OK" if ok else "FAIL"
        print(f"[check_affiliates] {status}: {key} -> {detail} ({url})")
        if not ok:
            broken.append(f"{key}: {url} ({detail})")

    if broken:
        print(f"[check_affiliates] FAIL: {len(broken)} broken link(s).", file=sys.stderr)
        return 1
    print(f"[check_affiliates] PASS: all {len(urls)} active link(s) healthy.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
