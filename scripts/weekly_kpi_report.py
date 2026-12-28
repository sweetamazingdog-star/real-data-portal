#!/usr/bin/env python3
"""PC-independent weekly KPI & health-check reporter for RealData Lab.

Runs on GitHub Actions (every Monday 06:00 JST / Sunday 21:00 UTC) using only
Python 3.12 stdlib (+ openssl CLI when GSC service-account JSON is supplied).

Security & public-repo guarantees:
- Never writes credentials, tokens, or personal email addresses into repo files.
- Redacts all configured secrets from stdout, stderr, and Markdown summary output.
- Each collector is isolated so one missing secret or API failure never aborts
  the remaining sections or the weekly email delivery.
"""

from __future__ import annotations

import argparse
import base64
import datetime as dt
import html
import json
import os
import re
import smtplib
import ssl
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from pathlib import Path
from typing import Any
from xml.etree import ElementTree as ET

REPO_ROOT = Path(__file__).resolve().parent.parent
JST = dt.timezone(dt.timedelta(hours=9))
USER_AGENT = "RealDataLab-WeeklyKPI/1.0 (+https://real-data-portal.pages.dev)"

HEALTH_PATHS = [
    "/",
    "/robots.txt",
    "/sitemap-index.xml",
    "/sitemap-0.xml",
    "/tools/nisa-ideco-exit/",
    "/tools/takehome-tax/",
    "/tools/life-plan/",
]


def collect_secrets_to_redact(env: dict[str, str]) -> list[str]:
    values: list[str] = []
    for key in (
        "GMAIL_USER",
        "GMAIL_APP_PASSWORD",
        "REPORT_TO_EMAIL",
        "CLOUDFLARE_API_TOKEN",
        "CLOUDFLARE_ACCOUNT_ID",
        "CF_WEB_ANALYTICS_SITE_TAG",
    ):
        val = env.get(key, "").strip()
        if len(val) >= 4:
            values.append(val)

    gsc_raw = env.get("GSC_SERVICE_ACCOUNT_JSON", "").strip()
    if gsc_raw:
        values.append(gsc_raw)
        try:
            gsc_obj = json.loads(gsc_raw)
            if isinstance(gsc_obj, dict):
                for k in ("private_key", "private_key_id", "client_email", "client_id"):
                    v = str(gsc_obj.get(k, "")).strip()
                    if len(v) >= 4:
                        values.append(v)
        except json.JSONDecodeError:
            pass

    # Replace longest secrets first to avoid partial remnants.
    return sorted(set(values), key=len, reverse=True)


def redact(text: str, secrets: list[str]) -> str:
    if not text:
        return text
    out = str(text)
    for secret in secrets:
        out = out.replace(secret, "[REDACTED]")
    out = re.sub(
        r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}",
        "[EMAIL_REDACTED]",
        out,
    )
    return out


def http_request(
    url: str,
    *,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    data: bytes | None = None,
    timeout: int = 20,
) -> tuple[int, bytes, float]:
    req_headers = {"User-Agent": USER_AGENT}
    if headers:
        req_headers.update(headers)
    req = urllib.request.Request(url, data=data, headers=req_headers, method=method)
    t0 = time.monotonic()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = resp.read()
            ms = (time.monotonic() - t0) * 1000.0
            return resp.status, body, ms
    except urllib.error.HTTPError as exc:
        body = exc.read() if exc.fp is not None else b""
        ms = (time.monotonic() - t0) * 1000.0
        return exc.code, body, ms


def b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def fmt_delta(cur: int | float | None, prev: int | float | None, suffix: str = "") -> str:
    if cur is None or prev is None:
        return "—"
    diff = cur - prev
    if isinstance(cur, float) or isinstance(prev, float):
        sign = "+" if diff > 0 else ""
        return f"{sign}{diff:.1f}{suffix}"
    sign = "+" if diff > 0 else ""
    return f"{sign}{int(diff):,}{suffix}"


def fmt_int(val: int | None) -> str:
    return "—" if val is None else f"{int(val):,}"


def check_site_health(site_url: str, secrets: list[str]) -> dict[str, Any]:
    base = site_url.rstrip("/")
    checks: list[dict[str, Any]] = []
    sitemap_locs: int | None = None
    for path in HEALTH_PATHS:
        url = base + path
        try:
            status, body, ms = http_request(url, timeout=20)
            ok = status == 200
            if path == "/sitemap-0.xml" and ok:
                try:
                    root = ET.fromstring(body)
                    sitemap_locs = sum(
                        1 for el in root.iter() if el.tag.endswith("loc") and (el.text or "").strip()
                    )
                except ET.ParseError:
                    sitemap_locs = None
            checks.append({"path": path, "status": status, "latency_ms": round(ms), "ok": ok})
        except Exception as exc:
            checks.append(
                {
                    "path": path,
                    "status": None,
                    "latency_ms": None,
                    "ok": False,
                    "error": redact(str(exc), secrets),
                }
            )

    all_ok = all(c["ok"] for c in checks)
    return {
        "status": "ok" if all_ok else "degraded",
        "site_url": base,
        "sitemap_locs": sitemap_locs,
        "checks": checks,
    }


def check_local_data_freshness() -> dict[str, Any]:
    cities_info: dict[str, Any] = {"status": "missing"}
    cities_path = REPO_ROOT / "data" / "generated" / "cities_100.json"
    if cities_path.exists():
        try:
            obj = json.loads(cities_path.read_text(encoding="utf-8"))
            meta = obj.get("meta", {})
            summary = obj.get("summary", {})
            cities_info = {
                "status": "ok",
                "generated_at": meta.get("generated_at"),
                "data_source_mode": meta.get("data_source_mode"),
                "live_override_cities": meta.get("live_override_cities"),
                "total_cities": summary.get("total_cities", len(obj.get("cities", []))),
            }
        except Exception as exc:
            cities_info = {"status": "error", "error": str(exc)}

    market_info: dict[str, Any] = {"status": "missing"}
    market_path = REPO_ROOT / "data" / "market_indicators" / "latest.json"
    if market_path.exists():
        try:
            obj = json.loads(market_path.read_text(encoding="utf-8"))
            inds = obj.get("indicators", {})
            market_info = {
                "status": "ok",
                "as_of_date": obj.get("as_of_date"),
                "updated_at": obj.get("updated_at"),
                "vix_status_label": obj.get("vix_status_label"),
                "indicators": {
                    k: {
                        "label": v.get("label", k),
                        "value": v.get("value"),
                        "unit": v.get("unit", ""),
                        "delta": v.get("delta"),
                        "date": v.get("date"),
                    }
                    for k, v in inds.items()
                    if isinstance(v, dict)
                },
            }
        except Exception as exc:
            market_info = {"status": "error", "error": str(exc)}

    return {"cities": cities_info, "market": market_info}


def check_cloudflare_web_analytics(
    env: dict[str, str],
    site_url: str,
    now_utc: dt.datetime,
    secrets: list[str],
) -> dict[str, Any]:
    account_id = env.get("CLOUDFLARE_ACCOUNT_ID", "").strip()
    api_token = env.get("CLOUDFLARE_API_TOKEN", "").strip()
    site_tag = env.get("CF_WEB_ANALYTICS_SITE_TAG", "").strip()

    if not account_id or not api_token:
        return {
            "status": "not_configured",
            "message": "CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN が未設定です。",
        }

    headers = {
        "Authorization": f"Bearer {api_token}",
        "Content-Type": "application/json",
    }

    host = urllib.parse.urlparse(site_url).hostname or "real-data-portal.pages.dev"

    if not site_tag:
        list_url = f"https://api.cloudflare.com/client/v4/accounts/{urllib.parse.quote(account_id)}/rum/site_info/list"
        try:
            code, body, _ = http_request(list_url, headers=headers, timeout=20)
            payload = json.loads(body.decode("utf-8", "replace"))
            if code in (401, 403) or not payload.get("success", False):
                return {
                    "status": "needs_permission",
                    "message": "Cloudflare APIトークンに Account > Account Analytics > Read 権限を追加するか、CF_WEB_ANALYTICS_SITE_TAG を Variables に設定してください。",
                }
            sites = payload.get("result") or []
            matched = None
            for s in sites:
                if isinstance(s, dict) and s.get("host") == host:
                    matched = s
                    break
            if matched is None and sites:
                matched = sites[0]
            if matched and matched.get("site_tag"):
                site_tag = str(matched["site_tag"])
        except Exception as exc:
            return {
                "status": "error",
                "message": redact(f"site_tag 自動取得に失敗: {exc}", secrets),
            }

    if not site_tag:
        return {
            "status": "not_found",
            "message": "Web Analytics の site_tag が見つかりませんでした。Variables に CF_WEB_ANALYTICS_SITE_TAG を設定してください。",
        }

    cur_end = now_utc.replace(microsecond=0)
    cur_start = cur_end - dt.timedelta(days=7)
    prev_end = cur_start
    prev_start = prev_end - dt.timedelta(days=7)

    query = """
    query WeeklyWebAnalytics($accountTag: String!, $siteTag: String!, $curStart: Time!, $curEnd: Time!, $prevStart: Time!, $prevEnd: Time!) {
      viewer {
        accounts(filter: { accountTag: $accountTag }) {
          current: rumPageloadEventsAdaptiveGroups(
            limit: 1
            filter: { siteTag: $siteTag, datetime_geq: $curStart, datetime_leq: $curEnd }
          ) {
            count
            sum { visits }
          }
          previous: rumPageloadEventsAdaptiveGroups(
            limit: 1
            filter: { siteTag: $siteTag, datetime_geq: $prevStart, datetime_leq: $prevEnd }
          ) {
            count
            sum { visits }
          }
          topPaths: rumPageloadEventsAdaptiveGroups(
            limit: 5
            orderBy: [count_DESC]
            filter: { siteTag: $siteTag, datetime_geq: $curStart, datetime_leq: $curEnd }
          ) {
            count
            dimensions { requestPath }
          }
          topReferers: rumPageloadEventsAdaptiveGroups(
            limit: 5
            orderBy: [count_DESC]
            filter: { siteTag: $siteTag, datetime_geq: $curStart, datetime_leq: $curEnd }
          ) {
            count
            dimensions { refererHost }
          }
        }
      }
    }
    """

    req_body = json.dumps(
        {
            "query": query,
            "variables": {
                "accountTag": account_id,
                "siteTag": site_tag,
                "curStart": cur_start.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "curEnd": cur_end.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "prevStart": prev_start.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "prevEnd": prev_end.strftime("%Y-%m-%dT%H:%M:%SZ"),
            },
        }
    ).encode("utf-8")

    try:
        code, body, _ = http_request(
            "https://api.cloudflare.com/client/v4/graphql",
            method="POST",
            headers=headers,
            data=req_body,
            timeout=25,
        )
        payload = json.loads(body.decode("utf-8", "replace"))
        if code in (401, 403):
            return {
                "status": "needs_permission",
                "message": "CLOUDFLARE_API_TOKEN に Account > Account Analytics > Read 権限を追加してください。",
            }
        errors = payload.get("errors")
        if errors:
            err_msg = "; ".join(str(e.get("message", "")) for e in errors if isinstance(e, dict))
            lower = err_msg.lower()
            status_name = "needs_permission" if ("auth" in lower or "permission" in lower or "access" in lower) else "error"
            hint = "（CLOUDFLARE_API_TOKEN に Account > Account Analytics > Read 権限が必要）" if status_name == "needs_permission" else ""
            return {"status": status_name, "message": redact(f"{err_msg}{hint}", secrets)}

        accounts = (((payload.get("data") or {}).get("viewer") or {}).get("accounts")) or []
        if not accounts:
            return {"status": "error", "message": "Cloudflare GraphQL 応答に account データがありません。"}
        acc = accounts[0]
        cur_row = (acc.get("current") or [{}])[0]
        prev_row = (acc.get("previous") or [{}])[0]

        def row_totals(row: dict[str, Any]) -> tuple[int, int]:
            pvs = int(row.get("count") or 0)
            visits = int(((row.get("sum") or {}).get("visits")) or 0)
            return visits, pvs

        cur_visits, cur_pvs = row_totals(cur_row)
        prev_visits, prev_pvs = row_totals(prev_row)

        top_paths = [
            {
                "label": str(((r.get("dimensions") or {}).get("requestPath")) or "/"),
                "count": int(r.get("count") or 0),
            }
            for r in (acc.get("topPaths") or [])
        ]
        top_referers = [
            {
                "label": str(((r.get("dimensions") or {}).get("refererHost")) or "").strip() or "Direct",
                "count": int(r.get("count") or 0),
            }
            for r in (acc.get("topReferers") or [])
        ]

        return {
            "status": "ok",
            "range_label": f"{cur_start.strftime('%m/%d')}〜{cur_end.strftime('%m/%d')}",
            "visits": cur_visits,
            "prev_visits": prev_visits,
            "page_views": cur_pvs,
            "prev_page_views": prev_pvs,
            "top_paths": top_paths,
            "top_referers": top_referers,
        }
    except Exception as exc:
        return {"status": "error", "message": redact(f"GraphQL 取得失敗: {exc}", secrets)}


def sign_rs256_jwt(header_obj: dict[str, Any], claim_obj: dict[str, Any], private_key_pem: str) -> str:
    signing_input = f"{b64url(json.dumps(header_obj, separators=(',', ':')).encode('utf-8'))}.{b64url(json.dumps(claim_obj, separators=(',', ':')).encode('utf-8'))}"
    key_path = None
    try:
        with tempfile.NamedTemporaryFile("w", encoding="utf-8", delete=False, suffix=".pem") as tf:
            tf.write(private_key_pem)
            key_path = tf.name
        proc = subprocess.run(
            ["openssl", "dgst", "-sha256", "-sign", key_path],
            input=signing_input.encode("ascii"),
            capture_output=True,
            timeout=15,
            check=False,
        )
        if proc.returncode != 0 or not proc.stdout:
            raise RuntimeError("openssl RS256 signing failed")
        return f"{signing_input}.{b64url(proc.stdout)}"
    finally:
        if key_path and os.path.exists(key_path):
            try:
                os.remove(key_path)
            except OSError:
                pass


def check_gsc(
    env: dict[str, str],
    site_url: str,
    now_utc: dt.datetime,
    secrets: list[str],
) -> dict[str, Any]:
    raw_sa = env.get("GSC_SERVICE_ACCOUNT_JSON", "").strip()
    if not raw_sa:
        return {
            "status": "not_configured",
            "message": "GSC_SERVICE_ACCOUNT_JSON が未設定です（任意設定）。",
        }

    try:
        sa = json.loads(raw_sa)
        client_email = sa["client_email"]
        private_key = sa["private_key"]
        token_uri = sa.get("token_uri") or "https://oauth2.googleapis.com/token"
        iat = int(now_utc.timestamp())
        jwt_token = sign_rs256_jwt(
            {"alg": "RS256", "typ": "JWT"},
            {
                "iss": client_email,
                "scope": "https://www.googleapis.com/auth/webmasters.readonly",
                "aud": token_uri,
                "exp": iat + 3600,
                "iat": iat,
            },
            private_key,
        )
        form = urllib.parse.urlencode(
            {
                "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
                "assertion": jwt_token,
            }
        ).encode("utf-8")
        code, body, _ = http_request(
            token_uri,
            method="POST",
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            data=form,
            timeout=20,
        )
        tok = json.loads(body.decode("utf-8", "replace"))
        if code != 200 or not tok.get("access_token"):
            return {"status": "error", "message": "Google OAuth トークン取得に失敗しました。"}

        access_token = tok["access_token"]
        if access_token not in secrets:
            secrets.append(access_token)
        auth_headers = {
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json",
        }

        norm_site = site_url if site_url.endswith("/") else site_url + "/"
        encoded_site = urllib.parse.quote(norm_site, safe="")
        base_api = f"https://searchconsole.googleapis.com/webmasters/v3/sites/{encoded_site}"

        # Account for GSC reporting lag (typically 2-3 days).
        end_date = now_utc.astimezone(JST).date() - dt.timedelta(days=3)
        cur_start = end_date - dt.timedelta(days=6)
        prev_end = cur_start - dt.timedelta(days=1)
        prev_start = prev_end - dt.timedelta(days=6)

        def query_period(d_start: dt.date, d_end: dt.date) -> dict[str, Any]:
            q_body = json.dumps(
                {"startDate": d_start.isoformat(), "endDate": d_end.isoformat(), "rowLimit": 1}
            ).encode("utf-8")
            c, b, _ = http_request(
                f"{base_api}/searchAnalytics/query",
                method="POST",
                headers=auth_headers,
                data=q_body,
                timeout=20,
            )
            if c != 200:
                raise RuntimeError(f"searchAnalytics HTTP {c}")
            obj = json.loads(b.decode("utf-8", "replace"))
            rows = obj.get("rows") or []
            if not rows:
                return {"clicks": 0, "impressions": 0, "ctr_pct": 0.0, "position": None}
            r = rows[0]
            return {
                "clicks": int(r.get("clicks") or 0),
                "impressions": int(r.get("impressions") or 0),
                "ctr_pct": round(float(r.get("ctr") or 0.0) * 100.0, 2),
                "position": round(float(r.get("position") or 0.0), 1),
            }

        cur_stats = query_period(cur_start, end_date)
        prev_stats = query_period(prev_start, prev_end)

        top_queries: list[dict[str, Any]] = []
        tq_body = json.dumps(
            {
                "startDate": cur_start.isoformat(),
                "endDate": end_date.isoformat(),
                "dimensions": ["query"],
                "rowLimit": 5,
            }
        ).encode("utf-8")
        c_q, b_q, _ = http_request(
            f"{base_api}/searchAnalytics/query",
            method="POST",
            headers=auth_headers,
            data=tq_body,
            timeout=20,
        )
        if c_q == 200:
            q_obj = json.loads(b_q.decode("utf-8", "replace"))
            for row in (q_obj.get("rows") or []):
                keys = row.get("keys") or []
                if keys:
                    top_queries.append(
                        {
                            "query": str(keys[0]),
                            "clicks": int(row.get("clicks") or 0),
                            "impressions": int(row.get("impressions") or 0),
                        }
                    )

        sitemaps: list[dict[str, Any]] = []
        c_sm, b_sm, _ = http_request(f"{base_api}/sitemaps", headers=auth_headers, timeout=20)
        if c_sm == 200:
            sm_obj = json.loads(b_sm.decode("utf-8", "replace"))
            for sm in (sm_obj.get("sitemap") or []):
                contents = sm.get("contents") or []
                submitted = sum(int(x.get("submitted") or 0) for x in contents if isinstance(x, dict))
                indexed = sum(int(x.get("indexed") or 0) for x in contents if isinstance(x, dict))
                sitemaps.append(
                    {
                        "path": str(sm.get("path", "")),
                        "errors": int(sm.get("errors") or 0),
                        "warnings": int(sm.get("warnings") or 0),
                        "submitted": submitted,
                        "indexed": indexed,
                    }
                )

        return {
            "status": "ok",
            "range_label": f"{cur_start.strftime('%m/%d')}〜{end_date.strftime('%m/%d')}",
            "clicks": cur_stats["clicks"],
            "prev_clicks": prev_stats["clicks"],
            "impressions": cur_stats["impressions"],
            "prev_impressions": prev_stats["impressions"],
            "ctr_pct": cur_stats["ctr_pct"],
            "position": cur_stats["position"],
            "top_queries": top_queries,
            "sitemaps": sitemaps,
        }
    except Exception as exc:
        return {"status": "error", "message": redact(f"GSC 取得失敗: {exc}", secrets)}


def check_note_public(creator_id: str, secrets: list[str]) -> dict[str, Any]:
    cid = urllib.parse.quote(creator_id.strip())
    if not cid:
        return {"status": "not_configured", "message": "NOTE_CREATOR_ID が未設定です。"}
    try:
        c1, b1, _ = http_request(f"https://note.com/api/v2/creators/{cid}", timeout=20)
        if c1 != 200:
            return {"status": "error", "message": f"note プロフィールAPI HTTP {c1}"}
        prof = (json.loads(b1.decode("utf-8", "replace")).get("data")) or {}
        followers = int(prof.get("followerCount") or 0)
        following = int(prof.get("followingCount") or 0)
        note_count = int(prof.get("noteCount") or 0)

        total_likes = 0
        latest_title = ""
        latest_likes = 0
        c2, b2, _ = http_request(
            f"https://note.com/api/v2/creators/{cid}/contents?kind=note&page=1",
            timeout=20,
        )
        if c2 == 200:
            contents = ((json.loads(b2.decode("utf-8", "replace")).get("data")) or {}).get("contents") or []
            for idx, item in enumerate(contents):
                likes = int(item.get("likeCount") or 0)
                total_likes += likes
                if idx == 0:
                    latest_title = str(item.get("name") or "")
                    latest_likes = likes

        return {
            "status": "ok",
            "creator_id": creator_id,
            "followers": followers,
            "following": following,
            "note_count": note_count,
            "recent_likes_sum": total_likes,
            "latest_title": latest_title,
            "latest_likes": latest_likes,
        }
    except Exception as exc:
        return {"status": "error", "message": redact(f"note 公開情報取得失敗: {exc}", secrets)}


def build_mock_report(now_jst: dt.datetime) -> dict[str, Any]:
    return {
        "date": now_jst.strftime("%Y-%m-%d"),
        "generated_at_jst": now_jst.strftime("%Y-%m-%d %H:%M JST"),
        "mode": "mock_offline",
        "site_health": {
            "status": "ok",
            "site_url": "https://real-data-portal.pages.dev",
            "sitemap_locs": 133,
            "checks": [
                {"path": "/", "status": 200, "latency_ms": 180, "ok": True},
                {"path": "/robots.txt", "status": 200, "latency_ms": 95, "ok": True},
                {"path": "/sitemap-index.xml", "status": 200, "latency_ms": 102, "ok": True},
                {"path": "/sitemap-0.xml", "status": 200, "latency_ms": 115, "ok": True},
            ],
        },
        "data_freshness": {
            "cities": {
                "status": "ok",
                "generated_at": "2026-12-21T22:07:41Z",
                "data_source_mode": "live_api",
                "live_override_cities": 100,
                "total_cities": 100,
            },
            "market": {
                "status": "ok",
                "as_of_date": "2026-12-23",
                "updated_at": "2026-12-24T22:26:54Z",
                "vix_status_label": "平常水準",
                "indicators": {
                    "vix": {"label": "VIX指数（恐怖指数）", "value": 15.68, "unit": "", "delta": -1.67, "date": "2026-12-23"},
                },
            },
        },
        "cloudflare": {
            "status": "ok",
            "range_label": "12/22〜12/29",
            "visits": 42,
            "prev_visits": 18,
            "page_views": 115,
            "prev_page_views": 54,
            "top_paths": [{"label": "/", "count": 48}, {"label": "/tools/takehome-tax/", "count": 32}],
            "top_referers": [{"label": "t.co", "count": 14}, {"label": "Direct", "count": 20}],
        },
        "gsc": {
            "status": "ok",
            "range_label": "12/20〜12/26",
            "clicks": 12,
            "prev_clicks": 1,
            "impressions": 240,
            "prev_impressions": 10,
            "ctr_pct": 5.0,
            "position": 14.2,
            "top_queries": [{"query": "年収600万 手取り 2026", "clicks": 4, "impressions": 80}],
            "sitemaps": [{"path": "https://real-data-portal.pages.dev/sitemap-index.xml", "errors": 0, "warnings": 0, "submitted": 133, "indexed": 12}],
        },
        "note": {
            "status": "ok",
            "creator_id": "realdatalab_jp",
            "followers": 3,
            "following": 1,
            "note_count": 2,
            "recent_likes_sum": 5,
            "latest_title": "モック記事タイトル",
            "latest_likes": 3,
        },
        "x_note": "X（@realdatalab_jp）のインプレッションは無料クラウドAPIでは取得対象外です。Xからの実クリック送客数は Cloudflare Top Referers の t.co で確認できます。",
    }


def render_markdown_summary(report: dict[str, Any], email_status: str) -> str:
    lines: list[str] = [
        f"# 実態データ診断ラボ 週次KPI＆ヘルスチェック ({report['date']})",
        "",
        f"- 実行時刻: {report['generated_at_jst']}（GitHub Actions クラウド自動実行）",
        f"- メール配信: `{email_status}`",
        "",
        "## 1. 主要KPIサマリー（先週比）",
        "",
        "| 区分 | 指標 | 今週 | 先週 | 差分 | 状態 |",
        "| :--- | :--- | ---: | ---: | ---: | :--- |",
    ]

    cf = report["cloudflare"]
    if cf["status"] == "ok":
        lines.append(f"| Cloudflare | Visits ({cf['range_label']}) | {fmt_int(cf['visits'])} | {fmt_int(cf['prev_visits'])} | {fmt_delta(cf['visits'], cf['prev_visits'])} | ok |")
        lines.append(f"| Cloudflare | Page Views | {fmt_int(cf['page_views'])} | {fmt_int(cf['prev_page_views'])} | {fmt_delta(cf['page_views'], cf['prev_page_views'])} | ok |")
    else:
        lines.append(f"| Cloudflare | Visits / PV | — | — | — | {cf['status']}: {cf.get('message', '')} |")

    gsc = report["gsc"]
    if gsc["status"] == "ok":
        lines.append(f"| Search Console | Clicks ({gsc['range_label']}) | {fmt_int(gsc['clicks'])} | {fmt_int(gsc['prev_clicks'])} | {fmt_delta(gsc['clicks'], gsc['prev_clicks'])} | ok |")
        lines.append(f"| Search Console | Impressions | {fmt_int(gsc['impressions'])} | {fmt_int(gsc['prev_impressions'])} | {fmt_delta(gsc['impressions'], gsc['prev_impressions'])} | ok |")
    else:
        lines.append(f"| Search Console | Clicks / Impressions | — | — | — | {gsc['status']}: {gsc.get('message', '')} |")

    note = report["note"]
    if note["status"] == "ok":
        lines.append(f"| note（公開API） | フォロワー / 公開記事 / スキ計 | {note['followers']} / {note['note_count']} / {note['recent_likes_sum']} | — | — | ok |")
    else:
        lines.append(f"| note（公開API） | 公開情報 | — | — | — | {note['status']}: {note.get('message', '')} |")

    sh = report["site_health"]
    ok_cnt = sum(1 for c in sh["checks"] if c["ok"])
    lines.extend([
        "",
        "## 2. サイト稼働・データ鮮度",
        "",
        f"- HTTP疎通: **{ok_cnt}/{len(sh['checks'])}** 正常（sitemap-0.xml URL数: `{sh['sitemap_locs']}`）",
    ])
    cities = report["data_freshness"]["cities"]
    market = report["data_freshness"]["market"]
    lines.append(
        f"- 自治体データ: `{cities.get('total_cities', '—')}都市` / mode=`{cities.get('data_source_mode', '—')}` / generated_at=`{cities.get('generated_at', '—')}`"
    )
    lines.append(
        f"- 市場リスク指標（FRED）: as_of=`{market.get('as_of_date', '—')}` / VIX=`{market.get('vix_status_label', '—')}`"
    )

    if cf["status"] == "ok":
        lines.extend(["", "## 3. Cloudflare 流入元 / 人気パス（上位5件）", ""])
        refs = ", ".join(f"{r['label']} ({r['count']})" for r in cf.get("top_referers", [])) or "データなし"
        paths = ", ".join(f"{p['label']} ({p['count']})" for p in cf.get("top_paths", [])) or "データなし"
        lines.append(f"- Top Referers: {refs}")
        lines.append(f"- Top Paths: {paths}")

    lines.extend([
        "",
        "## 4. 補足",
        "",
        f"- {report['x_note']}",
        "- note の非公開ダッシュボード数値（インプレッション・ビュー）は公開API非対応のため、公開指標（フォロワー・記事数・スキ）のみ集計しています。",
        "",
    ])
    return "\n".join(lines)


def render_html_email(report: dict[str, Any]) -> str:
    esc = html.escape
    cf = report["cloudflare"]
    gsc = report["gsc"]
    note = report["note"]
    sh = report["site_health"]
    cities = report["data_freshness"]["cities"]
    market = report["data_freshness"]["market"]

    td_style = "padding:9px 10px;border:1px solid #e2e6ec;font-size:13px;color:#111827;"
    th_style = "padding:9px 10px;border:1px solid #cbd5e1;background:#f0f2f5;font-size:12px;color:#334155;text-align:left;"

    kpi_rows: list[str] = []
    if cf["status"] == "ok":
        kpi_rows.append(
            f"<tr><td style='{td_style}'><strong>Cloudflare Visits</strong><br><span style='color:#6b7280;font-size:11px;'>{esc(cf['range_label'])}</span></td>"
            f"<td style='{td_style}text-align:right;font-weight:700;'>{fmt_int(cf['visits'])}</td>"
            f"<td style='{td_style}text-align:right;'>{fmt_int(cf['prev_visits'])}</td>"
            f"<td style='{td_style}text-align:right;color:#0f766e;font-weight:700;'>{esc(fmt_delta(cf['visits'], cf['prev_visits']))}</td></tr>"
        )
        kpi_rows.append(
            f"<tr><td style='{td_style}'><strong>Cloudflare Page Views</strong></td>"
            f"<td style='{td_style}text-align:right;font-weight:700;'>{fmt_int(cf['page_views'])}</td>"
            f"<td style='{td_style}text-align:right;'>{fmt_int(cf['prev_page_views'])}</td>"
            f"<td style='{td_style}text-align:right;color:#0f766e;font-weight:700;'>{esc(fmt_delta(cf['page_views'], cf['prev_page_views']))}</td></tr>"
        )
    else:
        kpi_rows.append(
            f"<tr><td style='{td_style}'><strong>Cloudflare Web Analytics</strong></td>"
            f"<td colspan='3' style='{td_style}color:#b45309;'>[{esc(cf['status'])}] {esc(cf.get('message', ''))}</td></tr>"
        )

    if gsc["status"] == "ok":
        kpi_rows.append(
            f"<tr><td style='{td_style}'><strong>Search Console Clicks</strong><br><span style='color:#6b7280;font-size:11px;'>{esc(gsc['range_label'])}</span></td>"
            f"<td style='{td_style}text-align:right;font-weight:700;'>{fmt_int(gsc['clicks'])}</td>"
            f"<td style='{td_style}text-align:right;'>{fmt_int(gsc['prev_clicks'])}</td>"
            f"<td style='{td_style}text-align:right;color:#0f766e;font-weight:700;'>{esc(fmt_delta(gsc['clicks'], gsc['prev_clicks']))}</td></tr>"
        )
        kpi_rows.append(
            f"<tr><td style='{td_style}'><strong>Search Console Impressions</strong></td>"
            f"<td style='{td_style}text-align:right;font-weight:700;'>{fmt_int(gsc['impressions'])}</td>"
            f"<td style='{td_style}text-align:right;'>{fmt_int(gsc['prev_impressions'])}</td>"
            f"<td style='{td_style}text-align:right;color:#0f766e;font-weight:700;'>{esc(fmt_delta(gsc['impressions'], gsc['prev_impressions']))}</td></tr>"
        )
    else:
        kpi_rows.append(
            f"<tr><td style='{td_style}'><strong>Google Search Console</strong></td>"
            f"<td colspan='3' style='{td_style}color:#4b5563;'>[{esc(gsc['status'])}] {esc(gsc.get('message', ''))}</td></tr>"
        )

    if note["status"] == "ok":
        kpi_rows.append(
            f"<tr><td style='{td_style}'><strong>note（公開情報）</strong><br><span style='color:#6b7280;font-size:11px;'>@{esc(note['creator_id'])}</span></td>"
            f"<td colspan='3' style='{td_style}'>フォロワー <strong>{note['followers']}</strong> ／ 公開記事 <strong>{note['note_count']}</strong> ／ スキ合計 <strong>{note['recent_likes_sum']}</strong></td></tr>"
        )
    else:
        kpi_rows.append(
            f"<tr><td style='{td_style}'><strong>note（公開情報）</strong></td>"
            f"<td colspan='3' style='{td_style}color:#b45309;'>[{esc(note['status'])}] {esc(note.get('message', ''))}</td></tr>"
        )

    health_rows = []
    for c in sh["checks"]:
        badge_color = "#0f766e" if c["ok"] else "#b91c1c"
        status_text = f"HTTP {c['status']} ({c['latency_ms']}ms)" if c["status"] is not None else "接続エラー"
        health_rows.append(
            f"<tr><td style='{td_style}font-family:monospace;'>{esc(c['path'])}</td>"
            f"<td style='{td_style}color:{badge_color};font-weight:700;'>{esc(status_text)}</td></tr>"
        )

    cf_detail_html = ""
    if cf["status"] == "ok":
        ref_items = "".join(
            f"<li style='margin:3px 0;font-size:13px;'>{esc(r['label'])}: <strong>{r['count']}</strong></li>"
            for r in cf.get("top_referers", [])
        ) or "<li style='font-size:13px;color:#6b7280;'>データなし</li>"
        path_items = "".join(
            f"<li style='margin:3px 0;font-size:13px;font-family:monospace;'>{esc(p['label'])}: <strong>{p['count']}</strong></li>"
            for p in cf.get("top_paths", [])
        ) or "<li style='font-size:13px;color:#6b7280;'>データなし</li>"
        cf_detail_html = (
            "<h2 style='font-size:16px;color:#0f172a;margin:22px 0 8px;'>流入元・閲覧ページ上位（Cloudflare 7日）</h2>"
            "<table style='width:100%;border-collapse:collapse;'>"
            f"<tr><th style='{th_style}width:50%;'>Top Referers</th><th style='{th_style}width:50%;'>Top Paths</th></tr>"
            f"<tr><td style='{td_style}vertical-align:top;'><ul style='margin:0;padding-left:18px;'>{ref_items}</ul></td>"
            f"<td style='{td_style}vertical-align:top;'><ul style='margin:0;padding-left:18px;'>{path_items}</ul></td></tr>"
            "</table>"
        )

    return f"""<!DOCTYPE html>
<html lang="ja">
<head><meta charset="utf-8"><title>実態データ診断ラボ 週次KPIレポート</title></head>
<body style="margin:0;padding:16px;background:#f2f4f8;font-family:'Hiragino Kaku Gothic ProN','Yu Gothic UI',system-ui,sans-serif;color:#111827;">
  <div style="max-width:680px;margin:0 auto;background:#ffffff;border:1px solid #d5dce6;border-radius:12px;overflow:hidden;">
    <div style="height:5px;background:linear-gradient(90deg,#1d4ed8 0%,#1d4ed8 60%,#0f766e 60%,#0f766e 100%);"></div>
    <div style="padding:22px 24px;">
      <div style="font-size:12px;font-weight:700;color:#1d4ed8;letter-spacing:0.04em;">REALDATA LAB｜CLOUD WEEKLY REPORT</div>
      <h1 style="font-size:21px;margin:6px 0 4px;color:#0f172a;">実態データ診断ラボ 週次KPIレポート</h1>
      <div style="font-size:12px;color:#6b7280;margin-bottom:18px;">集計日時: {esc(report['generated_at_jst'])}（PC電源オフでもGitHub Actionsから自動配信）</div>

      <h2 style="font-size:16px;color:#0f172a;margin:16px 0 8px;">1. 主要KPIサマリー（先週比）</h2>
      <table style="width:100%;border-collapse:collapse;">
        <thead>
          <tr>
            <th style="{th_style}">指標</th>
            <th style="{th_style}text-align:right;">今週</th>
            <th style="{th_style}text-align:right;">先週</th>
            <th style="{th_style}text-align:right;">差分</th>
          </tr>
        </thead>
        <tbody>{''.join(kpi_rows)}</tbody>
      </table>

      {cf_detail_html}

      <h2 style="font-size:16px;color:#0f172a;margin:22px 0 8px;">2. サイト稼働・データ鮮度</h2>
      <table style="width:100%;border-collapse:collapse;">
        <thead><tr><th style="{th_style}">チェックパス</th><th style="{th_style}">応答</th></tr></thead>
        <tbody>{''.join(health_rows)}</tbody>
      </table>
      <p style="font-size:12.5px;color:#374151;line-height:1.6;margin:10px 0 0;">
        サイトマップ URL数: <strong>{esc(str(sh['sitemap_locs']))}</strong> ／
        自治体データ: <strong>{esc(str(cities.get('total_cities', '—')))}都市</strong>（更新: {esc(str(cities.get('generated_at', '—')))}）／
        FRED市場指標: 基準日 <strong>{esc(str(market.get('as_of_date', '—')))}</strong>（VIX: {esc(str(market.get('vix_status_label', '—')))}）
      </p>

      <div style="margin-top:20px;padding:12px 14px;background:#f0f2f5;border-left:4px solid #1d4ed8;border-radius:0 6px 6px 0;font-size:12.5px;color:#374151;line-height:1.55;">
        <strong>補足：</strong>{esc(report['x_note'])}<br>
        note のインプレッション・ビュー等の非公開数値は、公開APIでは取得できないため PC 稼働時の確認対象です。
      </div>
    </div>
    <div style="padding:12px 24px;border-top:1px solid #e5e7eb;background:#f9fafb;font-size:11.5px;color:#6b7280;">
      実態データ診断ラボ｜GitHub Actions 週次自動レポート（<a href="{esc(sh['site_url'])}" style="color:#1d4ed8;text-decoration:none;">{esc(sh['site_url'])}</a>）
    </div>
  </div>
</body>
</html>"""


def send_gmail_smtp(
    env: dict[str, str],
    subject: str,
    plain_text: str,
    html_body: str,
    secrets: list[str],
) -> str:
    gmail_user = env.get("GMAIL_USER", "").strip()
    gmail_pass = env.get("GMAIL_APP_PASSWORD", "").strip()
    recipient = env.get("REPORT_TO_EMAIL", "").strip() or gmail_user

    if not gmail_user or not gmail_pass:
        return "not_configured"

    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = gmail_user
    msg["To"] = recipient
    msg.attach(MIMEText(plain_text, "plain", "utf-8"))
    msg.attach(MIMEText(html_body, "html", "utf-8"))

    context = ssl.create_default_context()
    try:
        with smtplib.SMTP_SSL("smtp.gmail.com", 465, context=context, timeout=25) as server:
            server.login(gmail_user, gmail_pass)
            server.sendmail(gmail_user, [recipient], msg.as_string())
        return "sent"
    except Exception as exc:
        print(redact(f"[warn] Gmail SMTP send failed: {exc}", secrets), file=sys.stderr)
        return "send_failed"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="RealData Lab Cloud Weekly KPI Reporter")
    parser.add_argument("--dry-run", action="store_true", help="Skip SMTP email send.")
    parser.add_argument("--mock-offline", action="store_true", help="Use offline mock metrics for unit tests.")
    parser.add_argument("--summary-out", type=str, default="", help="Write sanitized Markdown summary to path.")
    parser.add_argument("--html-out", type=str, default="", help="Write rendered HTML email to path.")
    args = parser.parse_args(argv)

    env = dict(os.environ)
    secrets = collect_secrets_to_redact(env)
    now_utc = dt.datetime.now(dt.timezone.utc)
    now_jst = now_utc.astimezone(JST)

    site_url = env.get("SITE_URL", "https://real-data-portal.pages.dev").strip() or "https://real-data-portal.pages.dev"
    note_creator_id = env.get("NOTE_CREATOR_ID", "realdatalab_jp").strip() or "realdatalab_jp"

    if args.mock_offline:
        report = build_mock_report(now_jst)
    else:
        report = {
            "date": now_jst.strftime("%Y-%m-%d"),
            "generated_at_jst": now_jst.strftime("%Y-%m-%d %H:%M JST"),
            "mode": "live",
            "site_health": check_site_health(site_url, secrets),
            "data_freshness": check_local_data_freshness(),
            "cloudflare": check_cloudflare_web_analytics(env, site_url, now_utc, secrets),
            "gsc": check_gsc(env, site_url, now_utc, secrets),
            "note": check_note_public(note_creator_id, secrets),
            "x_note": "X（@realdatalab_jp）のインプレッションは無料クラウドAPIでは取得対象外です。Xからの実クリック送客数は Cloudflare Top Referers の t.co で確認できます。",
        }

    html_body = render_html_email(report)
    if args.html_out:
        out_html = Path(args.html_out)
        out_html.parent.mkdir(parents=True, exist_ok=True)
        out_html.write_text(html_body, encoding="utf-8")

    # Send email before finalizing summary status line.
    if args.dry_run:
        email_status = "dry_run"
    else:
        subject = f"実態データ診断ラボ 週次KPIレポート {report['date']} (Cloud)"
        plain_preview = redact(render_markdown_summary(report, "sending"), secrets)
        email_status = send_gmail_smtp(env, subject, plain_preview, html_body, secrets)

    summary_md = redact(render_markdown_summary(report, email_status), secrets)
    if args.summary_out:
        out_md = Path(args.summary_out)
        out_md.parent.mkdir(parents=True, exist_ok=True)
        out_md.write_text(summary_md, encoding="utf-8")

    print(
        redact(
            json.dumps(
                {
                    "ok": True,
                    "date": report["date"],
                    "site_health": report["site_health"]["status"],
                    "cloudflare": report["cloudflare"]["status"],
                    "gsc": report["gsc"]["status"],
                    "note": report["note"]["status"],
                    "email_status": email_status,
                },
                ensure_ascii=False,
            ),
            secrets,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
