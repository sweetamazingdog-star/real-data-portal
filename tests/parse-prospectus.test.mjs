import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyCostTier,
  parseProspectusText,
  summarizePortfolioCosts,
  mapAssetTotalsToRebalanceSlots,
  calcCompoundCostImpact,
  parseYenInput,
  yenToMan,
} from '../src/lib/parse-prospectus-core.mjs';

test('parses eMAXIS Slim style prospectus with range trust fee and total expense ratio', () => {
  const sample = `
投資信託説明書（交付目論見書）
使用開始日 2026年1月25日
eMAXIS Slim 全世界株式（オール・カントリー）
追加型投信／海外／株式／インデックス型
商品分類
追加型投信 海外 株式 インデックス型
ファンドの費用・税金
運用管理費用（信託報酬）
ファンドの日々の純資産総額に対して、年率0.05775％〜0.05753％（税抜 年率0.0525％〜0.0523％）をかけた額
総経費率（①＋②） 0.07％ ①運用管理費用の比率 0.06％ ②その他費用の比率 0.01％
`;
  const res = parseProspectusText(sample, 'emaxis_all_country.pdf');
  assert.equal(res.fundName, 'eMAXIS Slim 全世界株式(オール・カントリー)');
  assert.equal(res.assetClass, '海外株式');
  assert.equal(res.assetClassDetected, true);
  assert.equal(res.trustFeePct, 0.05775);
  assert.equal(res.totalExpenseRatioPct, 0.07);
  assert.equal(res.effectiveCostRate, 0.07);
  assert.equal(res.costBasis, '総経費率');
  assert.equal(res.costTier, 'low');
  assert.equal(res.isHighCost, false);
  assert.equal(res.status, 'complete');
});

test('parses Nissay domestic equity and J-REIT prospectuses accurately', () => {
  const stockSample = `
交付目論見書
＜購入・換金手数料なし＞ニッセイTOPIXインデックスファンド
商品分類：追加型投信／国内／株式／インデックス型
運用管理費用（信託報酬） 年率0.143%（税抜0.13%）以内
総経費率 0.14%
`;
  const stock = parseProspectusText(stockSample, 'nissay_topix.pdf');
  assert.equal(stock.assetClass, '国内株式');
  assert.equal(stock.trustFeePct, 0.143);
  assert.equal(stock.totalExpenseRatioPct, 0.14);
  assert.equal(stock.effectiveCostRate, 0.14);
  assert.equal(stock.costTier, 'low');
  assert.equal(stock.isHighCost, false);
  assert.equal(stock.status, 'complete');

  const reitSample = `
投資信託説明書（交付目論見書）
＜購入・換金手数料なし＞ニッセイJリートインデックスファンド
商品分類
追加型投信 国内 不動産投信 インデックス型
運用管理費用（信託報酬） 年率0.275%（税抜0.25%）
総経費率 0.28%
`;
  const reit = parseProspectusText(reitSample, 'nissay_jreit.pdf');
  assert.equal(reit.assetClass, '国内REIT');
  assert.equal(reit.trustFeePct, 0.275);
  assert.equal(reit.totalExpenseRatioPct, 0.28);
  assert.equal(reit.effectiveCostRate, 0.28);
  assert.equal(reit.costTier, 'low');
  assert.equal(reit.isHighCost, false);
});

test('parses Sumitomo Mitsui DS style range trust fee and overseas REIT', () => {
  const sample = `
投資信託説明書（交付目論見書）
三井住友・グローバル・REIT・インデックス・オープン
商品分類
追加型投信／海外／不動産投信／インデックス型
運用管理費用（信託報酬）
年0.297％〜0.264％（税抜0.27％〜0.24％）
ファンドの総経費率 0.33％
`;
  const res = parseProspectusText(sample, 'smds_global_reit.pdf');
  assert.equal(res.assetClass, '海外REIT');
  assert.equal(res.trustFeePct, 0.297);
  assert.equal(res.totalExpenseRatioPct, 0.33);
  assert.equal(res.effectiveCostRate, 0.33);
  assert.equal(res.costTier, 'low');
  assert.equal(res.isHighCost, false);
  assert.equal(res.status, 'complete');
});

test('classifies 3-tier cost bands accurately at exact boundaries (0.49 / 0.50 / 0.99 / 1.00 / null)', () => {
  assert.equal(classifyCostTier(null), 'unknown');
  assert.equal(classifyCostTier(0.49), 'low');
  assert.equal(classifyCostTier(0.5), 'medium');
  assert.equal(classifyCostTier(0.99), 'medium');
  assert.equal(classifyCostTier(1.0), 'high');

  const high = parseProspectusText(
    `サンプルアクティブ投信\n商品分類：追加型投信／海外／株式\n信託報酬 年1.54%（税込）\n総経費率 1.65%`,
    'high.pdf'
  );
  assert.equal(high.trustFeePct, 1.54);
  assert.equal(high.totalExpenseRatioPct, 1.65);
  assert.equal(high.effectiveCostRate, 1.65);
  assert.equal(high.costTier, 'high');
  assert.equal(high.isHighCost, true);

  const b049 = parseProspectusText(
    `境界テスト049\n商品分類：追加型投信／国内／債券\n信託報酬 年0.49%（税込）`,
    'b049.pdf'
  );
  assert.equal(b049.costTier, 'low');
  assert.equal(b049.isHighCost, false);

  const b050 = parseProspectusText(
    `境界テスト050\n商品分類：追加型投信／国内／債券\n信託報酬 年0.50%（税込）`,
    'b050.pdf'
  );
  assert.equal(b050.costTier, 'medium');
  assert.equal(b050.isHighCost, false);

  const below = parseProspectusText(
    `境界テスト099\n商品分類：追加型投信／国内／債券\n信託報酬 年0.99%（税込）`,
    'b099.pdf'
  );
  assert.equal(below.effectiveCostRate, 0.99);
  assert.equal(below.costBasis, '信託報酬');
  assert.equal(below.costTier, 'medium');
  assert.equal(below.isHighCost, false);

  const exact = parseProspectusText(
    `境界テスト100\n商品分類：追加型投信／国内／債券\n信託報酬 年1.00%（税込）`,
    'b100.pdf'
  );
  assert.equal(exact.effectiveCostRate, 1.0);
  assert.equal(exact.costTier, 'high');
  assert.equal(exact.isHighCost, true);
});

test('safely falls back for empty or scanned-PDF text', () => {
  const empty = parseProspectusText('', 'scan_document.pdf');
  assert.equal(empty.fundName, 'scan_document');
  assert.equal(empty.trustFeePct, null);
  assert.equal(empty.totalExpenseRatioPct, null);
  assert.equal(empty.effectiveCostRate, null);
  assert.equal(empty.costBasis, '未検出');
  assert.equal(empty.costTier, 'unknown');
  assert.equal(empty.isHighCost, false);
  assert.equal(empty.status, 'unreadable');
});

test('summarizePortfolioCosts computes weighted average, simple average, asset totals, and 20y impact', () => {
  const weighted = summarizePortfolioCosts([
    { assetClass: '海外株式', trustFeePct: 0.06, totalExpenseRatioPct: 0.07, balanceYen: 3000000 },
    { assetClass: '国内株式', trustFeePct: 1.2, totalExpenseRatioPct: 1.3, balanceYen: 1000000 },
    { assetClass: '海外株式', trustFeePct: 0.1, totalExpenseRatioPct: null, balanceYen: 1000000 },
  ]);
  // (0.07*3 + 1.3*1 + 0.1*1) / 5 = 1.61 / 5 = 0.322
  assert.equal(weighted.averageMethod, '残高加重平均');
  assert.equal(weighted.averageCostPct, 0.322);
  assert.equal(weighted.averageCostTier, 'low');
  assert.equal(weighted.lowCostCount, 2);
  assert.equal(weighted.mediumCostCount, 0);
  assert.equal(weighted.highCostCount, 1);
  assert.equal(weighted.totalBalanceYen, 5000000);
  assert.equal(weighted.assetClassTotals['海外株式'], 4000000);
  assert.equal(weighted.assetClassTotals['国内株式'], 1000000);
  assert.ok(weighted.compoundImpact20y.diffYen > 0);
  assert.ok(weighted.compoundImpact20y.diffPct > 0);

  const simple = summarizePortfolioCosts([
    { assetClass: '海外株式', trustFeePct: 0.1, totalExpenseRatioPct: null, balanceYen: 0 },
    { assetClass: 'バランス・その他', trustFeePct: 0.65, totalExpenseRatioPct: null, balanceYen: 0 },
    { assetClass: '国内債券', trustFeePct: 1.5, totalExpenseRatioPct: null, balanceYen: 0 },
  ]);
  assert.equal(simple.averageMethod, '単純平均');
  assert.equal(simple.averageCostPct, 0.75);
  assert.equal(simple.averageCostTier, 'medium');
  assert.equal(simple.lowCostCount, 1);
  assert.equal(simple.mediumCostCount, 1);
  assert.equal(simple.highCostCount, 1);

  assert.equal(calcCompoundCostImpact(null), null);

  const slots = mapAssetTotalsToRebalanceSlots({
    '海外株式': 5000000,
    '国内株式': 2000000,
    '国内債券': 1500000,
    '海外REIT': 800000,
    '国内REIT': 700000,
  });
  assert.equal(slots.length, 4);
  assert.equal(slots[3].name, 'バランス・その他');
  assert.equal(slots[3].currentYen, 1500000);
});

test('skips boilerplate notice lines starting with symbols like ●本書は… when extracting fund name', () => {
  const sample = `
●本書は、金融商品取引法第13条の規定に基づく目論見書です。
●ファンドに関する投資信託説明書（請求目論見書）を含む詳細な情報は委託会社のホームページで閲覧できます。
投資信託説明書（交付目論見書）
使用開始日 2026年1月25日
※ご購入に際しては、本書の内容を十分にお読みください。
三菱UFJアセットマネジメント株式会社
eMAXIS Slim 全世界株式（オール・カントリー）
商品分類：追加型投信／内外／株式／インデックス型
ファンドの費用
運用管理費用（信託報酬）
ファンドの純資産総額に対して年率0.05775%〜0.05753%（税抜0.0525%〜0.0523%）をかけた額
総経費率 0.07%
`;
  const res = parseProspectusText(sample, 'emaxis_slim_ac.pdf');
  assert.equal(res.fundName, 'eMAXIS Slim 全世界株式(オール・カントリー)');
  assert.equal(res.assetClass, '海外株式');
  assert.equal(res.trustFeePct, 0.05775);
  assert.equal(res.totalExpenseRatioPct, 0.07);
});

test('prefers statutory trust fee sentence over unrelated 0.9% mentions in body text', () => {
  const sample = `
交付目論見書
＜購入・換金手数料なし＞ニッセイ日経平均インデックスファンド
商品分類：追加型投信／国内／株式／インデックス型
運用実績
信託報酬控除後の騰落率は0.9%となっています。
また、信託報酬等の影響によりベンチマークと0.9%の乖離が生じる場合があります。
ファンドの費用・税金
運用管理費用（信託報酬）
ファンドの純資産総額に年率0.143%（税抜0.13%）をかけた額を日々負担します。
総経費率 0.14%
`;
  const res = parseProspectusText(sample, 'nissay_nikkei225.pdf');
  assert.equal(res.fundName, '＜購入・換金手数料なし＞ニッセイ日経平均インデックスファンド');
  assert.equal(res.assetClass, '国内株式');
  assert.equal(res.trustFeePct, 0.143);
  assert.equal(res.totalExpenseRatioPct, 0.14);
  assert.equal(res.costTier, 'low');
  assert.equal(res.status, 'complete');
});

test('skips section headings like 対象インデックス when extracting eMAXIS Slim fund name', () => {
  const sample = `
●本書は、金融商品取引法第13条の規定に基づく目論見書です。
投資信託説明書（交付目論見書）
対象インデックス
ファンドの目的
ファンドの特色
投資リスク
運用実績
手続・手数料等
追加的記載事項
eMAXIS Slim 全世界株式（除く日本）
商品分類：追加型投信／海外／株式／インデックス型
運用管理費用（信託報酬） ファンドの純資産総額に年率0.05775%（税抜0.0525%）をかけた額
総経費率 0.07%
`;
  const res = parseProspectusText(sample, 'emaxis_ex_jp.pdf');
  assert.equal(res.fundName, 'eMAXIS Slim 全世界株式(除く日本)');
  assert.equal(res.assetClass, '海外株式');
  assert.equal(res.trustFeePct, 0.05775);
});

test('infers asset class from fund name when classification table is corrupted', () => {
  const foreignReit = parseProspectusText(
    `三井住友・DC外国リートインデックスファンド\n商品分類（読み取り崩れ）\n運用管理費用（信託報酬） 年率0.297%（税込）\n総経費率 0.33%`,
    'foreign_reit.pdf'
  );
  assert.equal(foreignReit.assetClass, '海外REIT');
  assert.equal(foreignReit.assetClassDetected, true);

  const jReit = parseProspectusText(
    `ニッセイＪリートインデックスファンド\n信託報酬 年0.275%（税込）`,
    'jreit.pdf'
  );
  assert.equal(jReit.assetClass, '国内REIT');

  const jpBond = parseProspectusText(
    `テスト日本債券インデックス\n信託報酬 年0.132%（税込）`,
    'jp_bond.pdf'
  );
  assert.equal(jpBond.assetClass, '国内債券');
});

test('parses yen balance inputs accurately for weighted average and rebalance slots', () => {
  assert.equal(parseYenInput('705481'), 705481);
  assert.equal(parseYenInput('705,481'), 705481);
  assert.equal(parseYenInput('７０５，４８１円'), 705481);
  assert.equal(parseYenInput(''), 0);
  assert.equal(Math.abs(yenToMan(705481) - 70.5481) < 1e-9, true);

  const bal1 = parseYenInput('705,481');
  const bal2 = parseYenInput('294,519');
  const summary = summarizePortfolioCosts([
    { assetClass: '海外株式', trustFeePct: 0.07, balanceYen: bal1 },
    { assetClass: '国内株式', trustFeePct: 0.14, balanceYen: bal2 },
  ]);
  assert.equal(summary.totalBalanceYen, 1000000);
  assert.equal(summary.averageMethod, '残高加重平均');
  assert.ok(summary.averageCostPct > 0.07 && summary.averageCostPct < 0.14);

  const slots = mapAssetTotalsToRebalanceSlots(summary.assetClassTotals, 4);
  assert.equal(slots[0].name, '海外株式');
  assert.equal(slots[0].currentYen, 705481);
  assert.equal(slots[1].name, '国内株式');
  assert.equal(slots[1].currentYen, 294519);
});
