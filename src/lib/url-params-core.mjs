/**
 * URL クエリパラメータの安全な検証・サニタイズ・クランプ用純粋関数群
 * - NaN / Infinity / -Infinity / 空文字 / 非数値 / XSS 文字列 / 壊れたJSON を安全に拒否
 * - 範囲外の有限数値は [min, max] へクランプして初期値や安全な値に収束させる
 */

const STRICT_NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const MAX_NUMBER_RAW_LEN = 32;
const FORBIDDEN_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * @param {string | null | undefined} raw
 * @param {{ min: number, max: number, integer?: boolean, decimals?: number }} opts
 * @returns {number | null}
 */
export function parseSafeNumberParam(raw, opts) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_NUMBER_RAW_LEN) return null;
  if (!STRICT_NUMBER_RE.test(trimmed)) return null;

  const num = Number(trimmed);
  if (!Number.isFinite(num)) return null;

  let clamped = Math.max(opts.min, Math.min(opts.max, num));
  if (opts.integer) {
    clamped = Math.round(clamped);
  } else if (typeof opts.decimals === 'number' && opts.decimals >= 0) {
    const factor = Math.pow(10, Math.min(6, Math.round(opts.decimals)));
    clamped = Math.round(clamped * factor) / factor;
  }
  return Object.is(clamped, -0) ? 0 : clamped;
}

/**
 * @param {string | null | undefined} raw
 * @param {Iterable<string>} allowedValues
 * @returns {string | null}
 */
export function parseSafeEnumParam(raw, allowedValues) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const set = allowedValues instanceof Set ? allowedValues : new Set(allowedValues);
  return set.has(trimmed) ? trimmed : null;
}

/**
 * @param {string | null | undefined} raw
 * @param {Iterable<string>} allowedValues
 * @param {number} [maxItems=20]
 * @returns {string[]}
 */
export function parseSafeListParam(raw, allowedValues, maxItems = 20) {
  if (typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const set = allowedValues instanceof Set ? allowedValues : new Set(allowedValues);
  const out = [];
  const seen = new Set();
  for (const part of trimmed.split(',')) {
    const token = part.trim();
    if (!token || !set.has(token) || seen.has(token)) continue;
    seen.add(token);
    out.push(token);
    if (out.length >= maxItems) break;
  }
  return out;
}

function stripForbiddenKeys(value, depth = 0) {
  if (depth > 8 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripForbiddenKeys(item, depth + 1));
  }
  const clean = {};
  for (const [k, v] of Object.entries(value)) {
    if (FORBIDDEN_PROTO_KEYS.has(k)) continue;
    clean[k] = stripForbiddenKeys(v, depth + 1);
  }
  return clean;
}

/**
 * 壊れた JSON・長さ超過・プロトタイプ汚染キーを安全に弾く
 * @param {string | null | undefined} raw
 * @param {number} [maxLength=4096]
 * @returns {Record<string, unknown> | unknown[] | null}
 */
export function parseSafeJsonParam(raw, maxLength = 4096) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > maxLength) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed === null || typeof parsed !== 'object') return null;
    return stripForbiddenKeys(parsed);
  } catch {
    return null;
  }
}

const LIFEPLAN_NUM_SPECS = [
  { key: 'age', min: 20, max: 64, integer: true },
  { key: 'inc', min: 0, max: 3000, integer: true },
  { key: 'rent', min: 0, max: 100 },
  { key: 'lm', min: 0, max: 20000, integer: true },
  { key: 'ly', min: 1, max: 50, integer: true },
  { key: 'lr', min: 0, max: 10, decimals: 2 },
  { key: 'nisa', min: 0, max: 300000, integer: true },
  { key: 'ideco', min: 0, max: 75000, integer: true },
  { key: 'ast', min: 0, max: 50000, integer: true },
  { key: 'liv', min: 0, max: 200 },
  { key: 'pen', min: 0, max: 100 },
  { key: 'rliv', min: 0, max: 200 },
  { key: 'ar', min: 0, max: 12 },
  { key: 'rr', min: 0, max: 10 },
  { key: 'bon', min: 0, max: 10000, integer: true },
  { key: 'maj', min: 0, max: 3000, integer: true },
  { key: 'ch', min: 0, max: 3, integer: true },
];

/**
 * 人生マネー総合診断ダッシュボードの共有URLパラメータを一括検証・クランプ
 * @param {string} search
 * @param {{ families: string[], loanCategories: string[], whatIfKeys: string[] }} allowed
 */
export function parseLifePlanShareParams(search, allowed) {
  let params;
  try {
    params = new URLSearchParams(typeof search === 'string' ? search : '');
  } catch {
    return { values: {}, appliedCount: 0 };
  }

  /** @type {Record<string, number | string | string[]>} */
  const values = {};
  let appliedCount = 0;

  for (const spec of LIFEPLAN_NUM_SPECS) {
    const parsed = parseSafeNumberParam(params.get(spec.key), spec);
    if (parsed !== null) {
      values[spec.key] = parsed;
      appliedCount++;
    }
  }

  const fam = parseSafeEnumParam(params.get('fam'), allowed.families);
  if (fam !== null) {
    values.fam = fam;
    appliedCount++;
  }

  const hm = parseSafeEnumParam(params.get('hm'), ['rent', 'mortgage']);
  if (hm !== null) {
    values.hm = hm;
    appliedCount++;
  }

  const lc = parseSafeEnumParam(params.get('lc'), allowed.loanCategories);
  if (lc !== null) {
    values.lc = lc;
    appliedCount++;
  }

  const inf = parseSafeEnumParam(params.get('inf'), ['0', '1', '2']);
  if (inf !== null) {
    values.inf = inf;
    appliedCount++;
  }

  const st = parseSafeEnumParam(params.get('st'), ['standard', 'inflation2', 'crash25']);
  if (st !== null) {
    values.st = st;
    appliedCount++;
  }

  const et = parseSafeEnumParam(params.get('et'), ['public', 'private_hs']);
  if (et !== null) {
    values.et = et;
    appliedCount++;
  }

  const wi = parseSafeListParam(params.get('wi'), allowed.whatIfKeys, 10);
  if (wi.length > 0) {
    values.wi = wi;
    appliedCount++;
  }

  return { values, appliedCount };
}

/**
 * <script> 内へ安全に JSON を埋め込むためのエスケープ（</script> / <!-- / U+2028 / U+2029 対策）
 * @param {unknown} data
 * @returns {string}
 */
export function safeJsonForScript(data) {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

const LIFEPLAN_STORED_NUM_SPECS = {
  currentAge: { min: 20, max: 64, integer: true },
  annualIncomeMan: { min: 0, max: 3000, integer: true },
  mortgagePrincipalMan: { min: 0, max: 20000, integer: true },
  mortgageYears: { min: 1, max: 50, integer: true },
  mortgageRatePct: { min: 0, max: 10, decimals: 2 },
  nisaMonthlyYen: { min: 0, max: 300000, integer: true },
  idecoMonthlyYen: { min: 0, max: 75000, integer: true },
  currentAssetsMan: { min: 0, max: 50000, integer: true },
  activeReturnPct: { min: 0, max: 12 },
  retirementReturnPct: { min: 0, max: 10 },
  retirementLivingMonthlyMan: { min: 0, max: 200 },
  pensionMonthly65Man: { min: 0, max: 100 },
};

/**
 * localStorage（rdl_lifeplan_state_v1）から復元した値を厳密検証・クランプ
 * @param {unknown} data
 * @param {{ families: string[], loanCategories: string[] }} allowed
 * @returns {Record<string, number | string>}
 */
export function sanitizeLifePlanStoredData(data, allowed) {
  if (!data || typeof data !== 'object') return {};
  const src = /** @type {Record<string, unknown>} */ (data);
  /** @type {Record<string, number | string>} */
  const clean = {};

  for (const [key, spec] of Object.entries(LIFEPLAN_STORED_NUM_SPECS)) {
    const raw = src[key];
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      let clamped = Math.max(spec.min, Math.min(spec.max, raw));
      if (spec.integer) clamped = Math.round(clamped);
      else if (typeof spec.decimals === 'number') {
        const f = Math.pow(10, spec.decimals);
        clamped = Math.round(clamped * f) / f;
      }
      clean[key] = Object.is(clamped, -0) ? 0 : clamped;
    }
  }

  const fam = parseSafeEnumParam(typeof src.familyPreset === 'string' ? src.familyPreset : null, allowed.families);
  if (fam !== null) clean.familyPreset = fam;

  if (src.housingMode === 'rent' || src.housingMode === 'mortgage') {
    clean.housingMode = src.housingMode;
  }

  const lc = parseSafeEnumParam(
    typeof src.mortgageCategory === 'string' ? src.mortgageCategory : null,
    allowed.loanCategories
  );
  if (lc !== null) clean.mortgageCategory = lc;

  if (typeof src.inflationPct === 'number' && Number.isFinite(src.inflationPct)) {
    const infStr = String(Math.round(src.inflationPct));
    if (infStr === '0' || infStr === '1' || infStr === '2') {
      clean.inflationPct = infStr;
    }
  }

  return clean;
}
