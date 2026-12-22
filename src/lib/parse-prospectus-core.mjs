export const MEDIUM_COST_THRESHOLD_PCT = 0.5;
export const HIGH_COST_THRESHOLD_PCT = 1.0;
export const BENCHMARK_LOW_COST_PCT = 0.1;

/**
 * 採用コスト（年率%）から3段階コスト帯を分類
 * @param {number|null|undefined} rate
 * @returns {'unknown'|'low'|'medium'|'high'}
 */
export function classifyCostTier(rate) {
  if (rate === null || rate === undefined || !Number.isFinite(rate)) return 'unknown';
  if (rate < MEDIUM_COST_THRESHOLD_PCT) return 'low';
  if (rate < HIGH_COST_THRESHOLD_PCT) return 'medium';
  return 'high';
}
export const ASSET_CLASSES = [
  '国内株式',
  '海外株式',
  '国内債券',
  '海外債券',
  '国内REIT',
  '海外REIT',
  'バランス・その他',
];

const FUND_NAME_SYMBOL_START_RE = /^[●○◯◎■□▲△▼▽◆◇★☆※・•‣▪▫\-–—>＞【\[]/;

const FUND_NAME_BOILERPLATE_RE =
  /金融商品取引法|第13条|投資信託説明書|交付目論見書|請求目論見書|使用開始日|ご購入に際しては|本書は|この目論見書|委託会社|受託会社|販売会社|商品分類|属性区分|設定日|信託期間|決算日|追加型投信|単位型投信|対象インデックス|追加的記載事項|手続・手数料等|ファンドの目的|ファンドの特色|ファンドの費用・税金|ファンドの費用|ファンドの仕組み|ファンドの総経費率|基準価額の変動要因|分配方針|主な投資制限|主な投資対象|ファンドの関係法人|ファンドの概要|お申込みメモ|課税関係|投資リスク|運用実績|手続・手数料|お申込み|照会先|ホームページ|フリーダイヤル/;

const FUND_NAME_SKIP_PATTERNS = [
  /^\d{4}[年./-]\d{1,2}[月./-]\d{1,2}日?$/,
  /^[\d\s\-./:()]+$/,
  /^(?:対象インデックス|インデックス|ファンド名|ファンド名称)(?:について|の概要|とは)?$/,
  /(?:。|です|ます|ください)$/,
];

const FUND_NAME_HINT_RE =
  /ファンド|インデックス|eMAXIS|ニッセイ|三井住友|野村|大和|SBI|楽天|たわら|つみたて|オール・カントリー|オルカン|S&P|TOPIX|日経|リート|REIT|オープン|株式|債券|バランス|先進国|新興国|全世界|米国/i;

/**
 * 全角数字・記号・改行を正規化
 * @param {string} rawText
 * @returns {string}
 */
export function normalizeProspectusText(rawText) {
  if (typeof rawText !== 'string') return '';
  return rawText
    .replace(/\r\n?/g, '\n')
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[Ａ-Ｚａ-ｚ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/．/g, '.')
    .replace(/％/g, '%')
    .replace(/＆/g, '&')
    .replace(/[～〜−－–—]/g, '〜')
    .replace(/／/g, '/')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/\u3000/g, ' ');
}

function stripFileExtension(fileName) {
  if (typeof fileName !== 'string') return '';
  return fileName
    .replace(/^.*[\\/]/, '')
    .replace(/\.pdf$/i, '')
    .trim();
}

function roundPct(val) {
  return Math.round(val * 100000) / 100000;
}

function extractFundName(normalized, fallbackFileName) {
  const lines = normalized
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length >= 3);

  let fallbackCandidate = '';

  for (const line of lines.slice(0, 35)) {
    if (FUND_NAME_SYMBOL_START_RE.test(line)) continue;
    if (FUND_NAME_BOILERPLATE_RE.test(line)) continue;
    if (FUND_NAME_SKIP_PATTERNS.some((re) => re.test(line))) continue;
    if (line.length > 75) continue;
    if (/^(三菱UFJ|ニッセイ|三井住友DS|野村|大和|SBI|楽天|アセットマネジメント|アセマネ).*(株式会社)$/.test(line)) continue;

    if (FUND_NAME_HINT_RE.test(line)) {
      return line;
    }
    if (!fallbackCandidate && line.length >= 4 && line.length <= 60) {
      fallbackCandidate = line;
    }
  }

  return fallbackCandidate || stripFileExtension(fallbackFileName) || '名称未検出ファンド';
}

function mapRegionAndAsset(region, asset) {
  const isDomestic = region === '国内';
  if (/不動産投信|リート|REIT/i.test(asset)) {
    return isDomestic ? '国内REIT' : '海外REIT';
  }
  if (/株式/.test(asset)) {
    return isDomestic ? '国内株式' : '海外株式';
  }
  if (/債券/.test(asset)) {
    return isDomestic ? '国内債券' : '海外債券';
  }
  if (/資産複合/.test(asset)) {
    return 'バランス・その他';
  }
  return null;
}

/**
 * ファンド名文字列から資産クラスを補完推定
 * @param {string} fundName
 * @returns {{ assetClass: string, detected: boolean }}
 */
export function inferAssetClassFromFundName(fundName) {
  const target = normalizeProspectusText(String(fundName || '')).toLowerCase();
  if (/外国リート|海外リート|先進国リート|グローバル[\s・]?リート|米国リート|海外reit|外国reit|グローバル[\s・]?reit/.test(target)) {
    return { assetClass: '海外REIT', detected: true };
  }
  if (/j[\s\-・]?リート|j[\s\-・]?reit|国内リート|国内reit|日本リート|日本reit|東証reit/.test(target)) {
    return { assetClass: '国内REIT', detected: true };
  }
  if (/日経平均|日経225|topix|国内株式|日本株/.test(target)) {
    return { assetClass: '国内株式', detected: true };
  }
  if (/全世界株式|全世界|オール・カントリー|オルカン|s&p\s*500|nasdaq|先進国株式|米国株式|全米株式|海外株式|外国株式/.test(target)) {
    return { assetClass: '海外株式', detected: true };
  }
  if (/国内債券|日本債券|日本国債|個人向け国債/.test(target)) {
    return { assetClass: '国内債券', detected: true };
  }
  if (/先進国債券|外国債券|海外債券|米国債券|グローバル債券/.test(target)) {
    return { assetClass: '海外債券', detected: true };
  }
  if (/バランス|資産複合|ターゲット|均等/.test(target)) {
    return { assetClass: 'バランス・その他', detected: true };
  }
  return { assetClass: 'バランス・その他', detected: false };
}

function detectAssetClass(normalized, fundName) {
  const clsIdx = normalized.search(/商品分類/);
  const searchArea =
    clsIdx >= 0 ? normalized.slice(clsIdx, Math.min(normalized.length, clsIdx + 420)) : '';

  let mappedFromTable = null;
  if (searchArea) {
    // 1. スラッシュ区切り形式: 追加型投信/海外/株式/インデックス型
    const slashMatch = searchArea.match(
      /(?:追加型投信|単位型投信)\s*\/\s*(国内|海外|内外)\s*\/\s*(株式|債券|不動産投信|リート|REIT|資産複合|その他資産)/i
    );
    if (slashMatch) {
      mappedFromTable = mapRegionAndAsset(slashMatch[1], slashMatch[2]);
    }

    // 2. 表形式（空白区切り）: 追加型投信 国内 株式 インデックス型
    if (!mappedFromTable) {
      const tableMatch = searchArea.match(
        /(?:追加型|単位型)(?:投信)?[\s\S]{0,120}?(国内|海外|内外)\s+(株式|債券|不動産投信|リート|REIT|資産複合|その他資産)/i
      );
      if (tableMatch) {
        mappedFromTable = mapRegionAndAsset(tableMatch[1], tableMatch[2]);
      }
    }
  }

  if (mappedFromTable && mappedFromTable !== 'バランス・その他') {
    return { assetClass: mappedFromTable, detected: true };
  }

  // 3. ファンド名フォールバック補完（商品分類が取得不可 or バランス・その他時）
  const fromName = inferAssetClassFromFundName(fundName);
  if (fromName.detected) {
    return fromName;
  }

  // 4. 商品分類周辺テキストによる補助推定
  const fromArea = inferAssetClassFromFundName(searchArea);
  if (fromArea.detected) {
    return fromArea;
  }

  if (mappedFromTable) {
    return { assetClass: mappedFromTable, detected: true };
  }

  return { assetClass: 'バランス・その他', detected: false };
}

function stripTaxExcludedParens(text) {
  return text.replace(/\([^)]*税抜[^)]*\)/g, ' ');
}

function isValidFeePct(val) {
  return Number.isFinite(val) && val > 0 && val <= 5.0;
}

function extractTrustFeePct(normalized) {
  const keywordRe = /運用管理費用|信託報酬|実質的な負担/g;
  let match;
  let best = null;

  while ((match = keywordRe.exec(normalized)) !== null) {
    const kw = match[0];
    const afterKw = normalized.slice(match.index + kw.length, Math.min(normalized.length, match.index + kw.length + 24));
    // 運用実績グラフの注記・乖離要因説明などの誤爆コンテキストを除外
    if (/^\s*(?:控除後|控除前|を控除|等の|などの|が含まれ)/.test(afterKw)) {
      continue;
    }

    const beforeWindow = normalized.slice(Math.max(0, match.index - 100), match.index);
    const rawWindow = normalized.slice(match.index, Math.min(normalized.length, match.index + 320));
    // 総経費率・監査費用・その他費用・支払先内訳の手前で切り詰める
    const cutIdx = rawWindow.search(/総経費率|その他の費用|監査費用|購入時手数料|信託財産留保額|支払先|配分/);
    const bounded = cutIdx > 12 ? rawWindow.slice(0, cutIdx) : rawWindow;
    const cleaned = stripTaxExcludedParens(bounded);

    const hasFeeContext =
      kw === '運用管理費用' ||
      /純資産総額|年率|年\s*\d|税込|税抜|以内|程度|かけた額|乗じて得た額/.test(bounded);
    if (!hasFeeContext) continue;

    const rangeRe = /(?:年率?|年)?\s*([0-4]\.\d{1,5})\s*%\s*〜\s*(?:年率?|年)?\s*([0-4]\.\d{1,5})\s*%/;
    const singleRe = /(?:年率?|年)?\s*([0-4]\.\d{1,5})\s*%/;

    const rm = cleaned.match(rangeRe);
    const sm = cleaned.match(singleRe);

    let candidateVal = null;
    let matchedText = '';
    if (rm && (!sm || rm.index <= sm.index + 1)) {
      const a = Number(rm[1]);
      const b = Number(rm[2]);
      const hi = Math.max(a, b);
      if (isValidFeePct(hi)) {
        candidateVal = roundPct(hi);
        matchedText = rm[0];
      }
    } else if (sm) {
      const v = Number(sm[1]);
      if (isValidFeePct(v)) {
        candidateVal = roundPct(v);
        matchedText = sm[0];
      }
    }

    if (candidateVal === null) continue;

    let score = 0;
    if (/純資産総額(?:に対(?:し|して)|に)[^%\n]{0,40}(?:年率?|年)\s*[0-4]\.\d+/.test(cleaned)) {
      score += 50;
    }
    if (kw === '運用管理費用') score += 35;
    if (/ファンドの費用|間接的に負担する費用/.test(beforeWindow)) score += 25;
    if (/^(?:年率?|年)/.test(matchedText.trim())) score += 20;
    if (/税込|税抜/.test(bounded)) score += 15;
    if (/以内|かけた額|乗じて得た額/.test(cleaned)) score += 10;

    if (!best || score > best.score) {
      best = { value: candidateVal, score };
    }
  }

  return best ? best.value : null;
}

function extractTotalExpenseRatioPct(normalized) {
  const keywordRe = /ファンドの総経費率|総経費率/g;
  let match;

  while ((match = keywordRe.exec(normalized)) !== null) {
    const rawWindow = normalized.slice(match.index, Math.min(normalized.length, match.index + 240));
    const cleaned = stripTaxExcludedParens(
      rawWindow
        .replace(/\([①②③+\s]+\)/g, ' ')
        .replace(/\(\s*1\s*\+\s*2\s*\)/g, ' ')
    );

    const m = cleaned.match(/(?:年率?|年)?\s*([0-4]\.\d{1,5})\s*%/);
    if (m) {
      const v = Number(m[1]);
      if (isValidFeePct(v)) return roundPct(v);
    }
  }
  return null;
}

/**
 * 交付目論見書テキストから事実データのみを抽出（本文保持・転載なし）
 * @param {string} rawText
 * @param {string} [fallbackFileName]
 */
export function parseProspectusText(rawText, fallbackFileName = '') {
  const normalized = normalizeProspectusText(rawText);
  const compactLen = normalized.replace(/\s+/g, '').length;

  const fundName = extractFundName(normalized, fallbackFileName);
  const { assetClass, detected: assetClassDetected } = detectAssetClass(normalized, fundName);
  const trustFeePct = compactLen >= 10 ? extractTrustFeePct(normalized) : null;
  const totalExpenseRatioPct = compactLen >= 10 ? extractTotalExpenseRatioPct(normalized) : null;

  const effectiveCostRate =
    totalExpenseRatioPct !== null
      ? totalExpenseRatioPct
      : trustFeePct !== null
        ? trustFeePct
        : null;
  const costBasis =
    totalExpenseRatioPct !== null
      ? '総経費率'
      : trustFeePct !== null
        ? '信託報酬'
        : '未検出';
  const costTier = classifyCostTier(effectiveCostRate);
  const isHighCost = costTier === 'high';

  let status = 'partial';
  let statusLabel = '一部要確認';
  if (compactLen < 20 || (effectiveCostRate === null && !assetClassDetected)) {
    status = 'unreadable';
    statusLabel = 'テキスト抽出不可（スキャンPDF等）';
  } else if (effectiveCostRate !== null && assetClassDetected) {
    status = 'complete';
    statusLabel = '全項目取得';
  }

  return {
    fundName,
    assetClass,
    assetClassDetected,
    trustFeePct,
    totalExpenseRatioPct,
    effectiveCostRate,
    costBasis,
    costTier,
    isHighCost,
    status,
    statusLabel,
  };
}

/**
 * 年率コスト差による複利の理論コスト影響（中立的な数値試算）
 * @param {number|null} avgCostPct
 * @param {{ benchmarkCostPct?: number, years?: number, grossReturnPct?: number, principalYen?: number }} [options]
 */
export function calcCompoundCostImpact(avgCostPct, options = {}) {
  if (typeof avgCostPct !== 'number' || !Number.isFinite(avgCostPct)) {
    return null;
  }
  const benchmarkCostPct = options.benchmarkCostPct ?? BENCHMARK_LOW_COST_PCT;
  const years = options.years ?? 20;
  const grossReturnPct = options.grossReturnPct ?? 5.0;
  const principalYen = options.principalYen ?? 10000000;

  const lowFactor = Math.pow(1 + (grossReturnPct - benchmarkCostPct) / 100, years);
  const curFactor = Math.pow(1 + Math.max(-99, grossReturnPct - avgCostPct) / 100, years);
  const diffYen = Math.round(principalYen * (lowFactor - curFactor));
  const diffPct = Math.round(((lowFactor - curFactor) / lowFactor) * 1000) / 10;

  return {
    benchmarkCostPct,
    avgCostPct: roundPct(avgCostPct),
    years,
    grossReturnPct,
    principalYen,
    diffPct,
    diffYen,
  };
}

/**
 * 複数ファンドの残高加重平均コスト・高コスト帯件数・資産クラス別残高集計
 * @param {Array<{ assetClass?: string, trustFeePct?: number|null, totalExpenseRatioPct?: number|null, effectiveCostRate?: number|null, balanceYen?: number }>} funds
 * @param {{ benchmarkCostPct?: number, years?: number, grossReturnPct?: number, principalYen?: number }} [options]
 */
export function summarizePortfolioCosts(funds, options = {}) {
  const list = Array.isArray(funds) ? funds : [];
  let totalBalanceYen = 0;
  let weightedBalSum = 0;
  let weightedCostSum = 0;
  let simpleCount = 0;
  let simpleCostSum = 0;
  let lowCostCount = 0;
  let mediumCostCount = 0;
  let highCostCount = 0;
  const assetClassTotals = {};

  for (const fund of list) {
    const bal = Math.max(0, Number(fund?.balanceYen ?? 0) || 0);
    const assetClass = ASSET_CLASSES.includes(fund?.assetClass) ? fund.assetClass : 'バランス・その他';
    const rawCost =
      fund?.totalExpenseRatioPct !== null && fund?.totalExpenseRatioPct !== undefined
        ? Number(fund.totalExpenseRatioPct)
        : fund?.trustFeePct !== null && fund?.trustFeePct !== undefined
          ? Number(fund.trustFeePct)
          : fund?.effectiveCostRate !== null && fund?.effectiveCostRate !== undefined
            ? Number(fund.effectiveCostRate)
            : NaN;

    totalBalanceYen += bal;
    if (bal > 0) {
      assetClassTotals[assetClass] = (assetClassTotals[assetClass] ?? 0) + Math.round(bal);
    }

    if (Number.isFinite(rawCost) && rawCost >= 0) {
      simpleCount += 1;
      simpleCostSum += rawCost;
      if (bal > 0) {
        weightedBalSum += bal;
        weightedCostSum += rawCost * bal;
      }
      const tier = classifyCostTier(rawCost);
      if (tier === 'low') {
        lowCostCount += 1;
      } else if (tier === 'medium') {
        mediumCostCount += 1;
      } else if (tier === 'high') {
        highCostCount += 1;
      }
    }
  }

  let averageCostPct = null;
  let averageMethod = '未算出';
  if (weightedBalSum > 0) {
    averageCostPct = Math.round((weightedCostSum / weightedBalSum) * 10000) / 10000;
    averageMethod = '残高加重平均';
  } else if (simpleCount > 0) {
    averageCostPct = Math.round((simpleCostSum / simpleCount) * 10000) / 10000;
    averageMethod = '単純平均';
  }

  const compoundImpact20y = calcCompoundCostImpact(averageCostPct, {
    benchmarkCostPct: options.benchmarkCostPct ?? BENCHMARK_LOW_COST_PCT,
    years: options.years ?? 20,
    grossReturnPct: options.grossReturnPct ?? 5.0,
    principalYen: options.principalYen ?? (totalBalanceYen > 0 ? totalBalanceYen : 10000000),
  });

  return {
    fundCount: list.length,
    costKnownCount: simpleCount,
    lowCostCount,
    mediumCostCount,
    highCostCount,
    totalBalanceYen: Math.round(totalBalanceYen),
    averageCostPct,
    averageCostTier: classifyCostTier(averageCostPct),
    averageMethod,
    assetClassTotals,
    compoundImpact20y,
  };
}

/**
 * 円入力文字列（カンマ・全角数字・円記号・空白許容）を非負整数円に変換
 * @param {string|number|null|undefined} raw
 * @returns {number}
 */
export function parseYenInput(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
  }
  if (typeof raw !== 'string') return 0;
  const cleaned = raw
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[,\s，、円¥￥]/g, '')
    .trim();
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

/**
 * 円を万円へ換算（例: 705481 -> 70.5481）
 * @param {number} yen
 * @returns {number}
 */
export function yenToMan(yen) {
  const n = Number(yen);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n / 10000;
}

/**
 * 資産クラス別残高をノーセル・リバランス計算の最大4枠へ整理
 * @param {Record<string, number>} assetClassTotals
 * @param {number} [maxSlots=4]
 */
export function mapAssetTotalsToRebalanceSlots(assetClassTotals, maxSlots = 4) {
  const entries = Object.entries(assetClassTotals || {})
    .filter(([, yen]) => Number.isFinite(yen) && yen > 0)
    .sort((a, b) => b[1] - a[1]);

  if (entries.length <= maxSlots) {
    return entries.map(([name, currentYen]) => ({ name, currentYen: Math.round(currentYen) }));
  }

  const head = entries.slice(0, maxSlots - 1).map(([name, currentYen]) => ({
    name,
    currentYen: Math.round(currentYen),
  }));
  const tailSum = entries.slice(maxSlots - 1).reduce((s, [, yen]) => s + yen, 0);
  head.push({ name: 'バランス・その他', currentYen: Math.round(tailSum) });
  return head;
}
