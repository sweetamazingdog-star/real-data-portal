import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  calcRetirementDeduction,
  calcRetirementTax,
  calcIdecoAnnualTaxSavingFromTaxableIncome,
  getIdecoMonthlyCap2027,
  validateIdecoMonthlyCap2027,
  simulateTaxSavingReinvestment,
  buildNisaQuickTable,
  formatMonthsAsYearsMonths,
  calcIdecoContributionDuration,
  simulateAccumulation,
  calculateNoSellRebalance,
  compareIdecoExitStrategies,
  simulateRetirementCashflow,
  LIFECYCLE_ALLOCATION_PRESETS,
  normalizeAllocation,
  combineInvestAndCashAllocation,
  estimatePortfolioExpectedReturn,
  buildMonthlyAllocationPlan,
  simulateGeopoliticalStress,
  classifyVixStatus,
  IDECO_CONTRIBUTION_TIERS,
  DEFAULT_IDECO_ANNUAL_FEE_YEN,
  compareIdecoContributionTiers,
  calculateIdecoNetTaxBenefit,
  estimatePastBenefit,
  buildObjectiveSummary,
  buildTaxAdvantageSeries,
  taxRules,
} from '../src/lib/calc-nisa-ideco-core.mjs';

test('calcRetirementDeduction handles minimum floor, 20-year threshold, and fractional rounding', () => {
  assert.equal(calcRetirementDeduction(0), 0);
  assert.equal(calcRetirementDeduction(1), 800000);
  assert.equal(calcRetirementDeduction(2), 800000);
  assert.equal(calcRetirementDeduction(20), 8000000);
  assert.equal(calcRetirementDeduction(21), 8700000);
  assert.equal(calcRetirementDeduction(20.2), 8700000);
  assert.equal(calcRetirementDeduction(30), 15000000);
});

test('calcRetirementTax applies half taxation and zero tax inside deduction', () => {
  const inside = calcRetirementTax(10000000, 15000000);
  assert.equal(inside.totalTaxYen, 0);
  assert.equal(inside.netYen, 10000000);

  const over = calcRetirementTax(20000000, 15000000);
  assert.equal(over.taxableYen, 2500000);
  assert.ok(over.incomeTaxYen > 0);
  assert.equal(over.residentTaxYen, 250000);
});

test('simulateAccumulation enforces NISA 18M lifetime limit and inflation discounting', () => {
  const res = simulateAccumulation({
    currentAge: 40,
    receiveAge: 65,
    annualIncomeYen: 8000000,
    nisaCurrentYen: 2000000,
    nisaMonthlyYen: 200000,
    idecoCurrentYen: 1000000,
    idecoMonthlyYen: 23000,
    idecoCurrentYears: 3,
    expectedReturnPct: 5,
    trustFeePct: 0.1,
    inflationPct: 2,
  });

  assert.ok(res.nisaBookUsedEndYen <= taxRules.nisa.lifetime_limit_yen);
  assert.ok(res.nisaCapReachedAge !== null && res.nisaCapReachedAge < 65);
  assert.ok(res.nisaOverflowBudgetYen > 0);
  assert.ok(res.totalRealYen < res.totalNominalYen);
  assert.ok(res.totalIdecoTaxSavingYen > 0);
});

test('compareIdecoExitStrategies enforces 10-year and 20-year overlap adjustment rules', () => {
  const base = {
    idecoBalanceYen: 12000000,
    idecoYears: 20,
    annuityYears: 10,
    corpRetirementYen: 20000000,
    corpServiceYears: 35,
    annualPublicPensionYen: 1800000,
    publicPensionStartAge: 65,
  };

  // iDeCo 60歳 -> 企業退職金 65歳 (差5年 < 10年: overlap_10y)
  const overlap10 = compareIdecoExitStrategies({ ...base, receiveAge: 60, corpReceiveAge: 65 });
  assert.equal(overlap10.overlapInfo.type, 'overlap_10y');

  // iDeCo 60歳 -> 企業退職金 70歳 (差10年 >= 10年: reset_10y)
  const reset10 = compareIdecoExitStrategies({ ...base, receiveAge: 60, corpReceiveAge: 70 });
  assert.equal(reset10.overlapInfo.type, 'reset_10y');

  const lumpOverlap10 = overlap10.strategies.find((s) => s.id === 'lump_sum');
  const lumpReset10 = reset10.strategies.find((s) => s.id === 'lump_sum');
  assert.ok(lumpOverlap10.idecoIncrementalTaxYen > lumpReset10.idecoIncrementalTaxYen);

  // 企業退職金 60歳 -> iDeCo 65歳 (差5年 < 20年: overlap_20y)
  const overlap20 = compareIdecoExitStrategies({ ...base, receiveAge: 65, corpReceiveAge: 60 });
  assert.equal(overlap20.overlapInfo.type, 'overlap_20y');

  // 企業退職金 55歳 -> iDeCo 75歳 (差20年 >= 20年: reset_20y)
  const reset20 = compareIdecoExitStrategies({ ...base, receiveAge: 75, corpReceiveAge: 55 });
  assert.equal(reset20.overlapInfo.type, 'reset_20y');
});

test('hybrid strategy always achieves at least the net payout of lump-sum and annuity', () => {
  const res = compareIdecoExitStrategies({
    idecoBalanceYen: 20000000,
    idecoYears: 25,
    receiveAge: 65,
    annuityYears: 10,
    corpRetirementYen: 20000000,
    corpReceiveAge: 65,
    corpServiceYears: 30,
    annualPublicPensionYen: 1800000,
    publicPensionStartAge: 65,
  });

  const lump = res.strategies.find((s) => s.id === 'lump_sum');
  const annuity = res.strategies.find((s) => s.id === 'annuity');
  const hybrid = res.strategies.find((s) => s.id === 'hybrid');
  assert.ok(hybrid.idecoNetYen >= lump.idecoNetYen);
  assert.ok(hybrid.idecoNetYen >= annuity.idecoNetYen);
  assert.ok(res.maxSavingsVsWorstYen > 0);
});

test('calculateNoSellRebalance assigns 0 to overweight assets and handles edge cases', () => {
  const reb = calculateNoSellRebalance(
    [
      { name: '全世界株', currentYen: 8000000, targetPct: 60 },
      { name: '国内債券', currentYen: 1000000, targetPct: 25 },
      { name: '現金', currentYen: 1000000, targetPct: 15 },
    ],
    100000
  );
  assert.equal(reb.allocatedSumYen, 100000);
  assert.equal(reb.items[0].recommendedMonthlyYen, 0);
  assert.equal(reb.items[0].isOverweight, true);
  assert.ok(reb.monthsToConverge !== null && reb.monthsToConverge > 0);

  // 非100%目標の正規化
  const norm = calculateNoSellRebalance(
    [
      { name: 'A', currentYen: 100000, targetPct: 50 },
      { name: 'B', currentYen: 100000, targetPct: 30 },
      { name: 'C', currentYen: 100000, targetPct: 10 },
    ],
    50000
  );
  assert.equal(norm.isNormalized, true);
  assert.equal(norm.allocatedSumYen, 50000);

  // 予算0円・残高0円
  const zero = calculateNoSellRebalance(
    [
      { name: 'A', currentYen: 0, targetPct: 70 },
      { name: 'B', currentYen: 0, targetPct: 30 },
    ],
    0
  );
  assert.equal(zero.allocatedSumYen, 0);
  assert.equal(zero.monthsToConverge, null);
  for (const item of zero.items) {
    assert.ok(Number.isFinite(item.currentPct));
    assert.ok(Number.isFinite(item.afterPct));
  }
});

test('simulateRetirementCashflow detects depletion in fixed mode and stays finite in rate mode', () => {
  const fixedCf = simulateRetirementCashflow({
    receiveAge: 65,
    endAge: 95,
    nisaBalanceYen: 5000000,
    nisaWithdrawalMode: 'fixed',
    nisaWithdrawalMonthlyYen: 100000,
    postRetirementReturnPct: 2,
    idecoStrategy: { lumpSumNetYen: 8000000, annuityAnnualNetYen: 0 },
    annuityYears: 10,
    annualPublicPensionYen: 1800000,
    publicPensionStartAge: 65,
  });
  assert.ok(fixedCf.nisaDepletionAge !== null && fixedCf.nisaDepletionAge < 95);
  assert.ok(fixedCf.points.every((p) => p.nisaEndBalanceYen >= 0));

  const rateCf = simulateRetirementCashflow({
    receiveAge: 65,
    endAge: 95,
    nisaBalanceYen: 15000000,
    nisaWithdrawalMode: 'rate',
    nisaWithdrawalRatePct: 4,
    postRetirementReturnPct: 3,
    idecoStrategy: { lumpSumNetYen: 5000000, annuityAnnualNetYen: 600000 },
    annuityYears: 10,
    annualPublicPensionYen: 1800000,
    publicPensionStartAge: 65,
  });
  assert.equal(rateCf.nisaDepletionAge, null);
  assert.ok(rateCf.finalNisaBalanceYen > 0);
  assert.ok(rateCf.avgMonthlyCashflowAge65to84Yen > 0);
});

test('lifecycle allocation presets sum to 100% and expected returns decrease with age', () => {
  const order = ['age20_30', 'age40', 'age50', 'age60'];
  const returns = [];
  for (const id of order) {
    const p = LIFECYCLE_ALLOCATION_PRESETS[id];
    assert.ok(p);
    assert.equal(p.equity + p.bond + p.reit + p.cash, 100);
    returns.push(estimatePortfolioExpectedReturn(p));
  }
  assert.ok(returns[0] > returns[1] && returns[1] > returns[2] && returns[2] > returns[3]);

  const norm = normalizeAllocation({ equity: 60, bond: 20, reit: 0, cash: 0 });
  assert.equal(norm.isNormalized, true);
  assert.equal(norm.equity, 75);
  assert.equal(norm.bond, 25);
  assert.equal(norm.cash, 0);
});

test('buildMonthlyAllocationPlan prioritizes equity in NISA, keeps cash outside tax accounts, and matches totals', () => {
  const plan = buildMonthlyAllocationPlan({
    nisaMonthlyYen: 50000,
    idecoMonthlyYen: 23000,
    cashMonthlyYen: 10000,
    allocation: LIFECYCLE_ALLOCATION_PRESETS.age40,
  });

  assert.equal(plan.totalMonthlyYen, 83000);
  assert.equal(plan.accounts.nisa.cash, 0);
  assert.equal(plan.accounts.ideco.cash, 0);
  assert.equal(plan.accounts.cash.cash, 10000);
  assert.equal(
    plan.accounts.nisa.equity + plan.accounts.nisa.bond + plan.accounts.nisa.reit,
    50000
  );
  assert.equal(
    plan.accounts.ideco.equity + plan.accounts.ideco.bond + plan.accounts.ideco.reit,
    23000
  );
  assert.equal(
    plan.totalsByAsset.equity + plan.totalsByAsset.bond + plan.totalsByAsset.reit + plan.totalsByAsset.cash,
    83000
  );
  assert.ok(plan.accounts.nisa.equity >= plan.accounts.nisa.bond);

  const zeroPlan = buildMonthlyAllocationPlan({
    nisaMonthlyYen: 0,
    idecoMonthlyYen: 0,
    cashMonthlyYen: 0,
    allocation: LIFECYCLE_ALLOCATION_PRESETS.age40,
  });
  assert.equal(zeroPlan.totalMonthlyYen, 0);
  assert.equal(zeroPlan.cashGapYen, 0);
});

test('simulateGeopoliticalStress computes cushion defense, stagflation bond drop, and post-shock drift', () => {
  const alloc = LIFECYCLE_ALLOCATION_PRESETS.age40;
  const mild = simulateGeopoliticalStress({ baseAssetsYen: 10000000, allocation: alloc, scenario: 'mild' });
  const severe = simulateGeopoliticalStress({ baseAssetsYen: 10000000, allocation: alloc, scenario: 'severe' });
  const stag = simulateGeopoliticalStress({ baseAssetsYen: 10000000, allocation: alloc, scenario: 'stagflation' });

  assert.ok(severe.portfolioLossYen > mild.portfolioLossYen);
  assert.ok(severe.cushionDefenseYen > 0);
  assert.equal(severe.equity100LossYen - severe.portfolioLossYen, severe.cushionDefenseYen);
  // stagflationでは債券(-10%)も下落するため、bond=+2%のsevereよりbond比率が高い場合の防御余地が縮小する
  assert.ok(stag.portfolioLossYen > 0 && stag.cushionDefenseYen > 0);
  const sumPost =
    severe.postAllocationPct.equity +
    severe.postAllocationPct.bond +
    severe.postAllocationPct.reit +
    severe.postAllocationPct.cash;
  assert.ok(Math.abs(sumPost - 100) <= 0.2);

  const zero = simulateGeopoliticalStress({ baseAssetsYen: 0, allocation: alloc, scenario: 'severe' });
  assert.equal(zero.portfolioLossYen, 0);
  assert.equal(zero.cushionDefenseYen, 0);
  assert.ok(Number.isFinite(zero.portfolioDrawdownPct));
});

test('classifyVixStatus classifies exact boundary values accurately', () => {
  assert.equal(classifyVixStatus(null).status, 'unknown');
  assert.equal(classifyVixStatus(19.99).status, 'normal');
  assert.equal(classifyVixStatus(20.0).status, 'caution');
  assert.equal(classifyVixStatus(29.99).status, 'caution');
  assert.equal(classifyVixStatus(30.0).status, 'shock');
});

test('data/market_indicators/latest.json has valid schema for all 4 FRED indicators', () => {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const jsonPath = path.resolve(__dirname, '../data/market_indicators/latest.json');
  const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

  assert.match(data.as_of_date, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(typeof data.source === 'string' && data.source.includes('FRED'));
  assert.ok(['normal', 'caution', 'shock', 'unknown'].includes(data.vix_status));

  for (const key of ['vix', 'us10y', 'wti', 'usdjpy']) {
    const item = data.indicators[key];
    assert.ok(item, `missing indicator ${key}`);
    assert.ok(Number.isFinite(item.value), `${key}.value must be finite`);
    assert.ok(Number.isFinite(item.delta), `${key}.delta must be finite`);
    assert.match(item.date, /^\d{4}-\d{2}-\d{2}$/, `${key}.date must be YYYY-MM-DD`);
    assert.match(item.source_url, /^https:\/\/fred\.stlouisfed\.org\//, `${key}.source_url must be FRED`);
  }
});

test('compareIdecoContributionTiers evaluates all 5 tiers with accurate tax savings, monotonicity, and edge cases', () => {
  const res = compareIdecoContributionTiers({
    annualIncomeMan: 700,
    currentAge: 42,
    endAge: 65,
    currentMonthlyYen: 23000,
  });

  assert.deepEqual(
    res.tiers.map((t) => t.monthlyYen),
    IDECO_CONTRIBUTION_TIERS
  );
  assert.equal(res.contribYears, 23);
  assert.equal(res.currentSummary.monthlyYen, 23000);
  assert.equal(res.tiers.filter((t) => t.isCurrent).length, 1);

  for (let i = 0; i < res.tiers.length; i++) {
    const t = res.tiers[i];
    assert.equal(t.annualYen, t.monthlyYen * 12);
    assert.equal(t.totalTaxSavingAnnualYen, t.incomeTaxSavingAnnualYen + t.residentTaxSavingAnnualYen);
    assert.equal(t.cumulativeTaxSavingYen, Math.round(t.totalTaxSavingAnnualYen * 23));
    assert.ok(t.effectiveMonthlyBurdenYen < t.monthlyYen);
    assert.ok(t.effectiveDiscountPct > 0);
    if (i > 0) {
      assert.ok(t.totalTaxSavingAnnualYen > res.tiers[i - 1].totalTaxSavingAnnualYen);
    }
  }

  // 上限65歳以上・年収0円エッジケース
  const edgeAge = compareIdecoContributionTiers({
    annualIncomeMan: 700,
    currentAge: 65,
    endAge: 70,
    currentMonthlyYen: 23000,
  });
  assert.equal(edgeAge.contribYears, 0);
  assert.equal(edgeAge.currentSummary.cumulativeTaxSavingYen, 0);

  const edgeZero = compareIdecoContributionTiers({
    annualIncomeMan: 0,
    currentAge: 40,
    endAge: 65,
    currentMonthlyYen: 20000,
  });
  assert.equal(edgeZero.currentSummary.totalTaxSavingAnnualYen, 0);
  assert.equal(edgeZero.currentSummary.effectiveMonthlyBurdenYen, 20000);

  // 近似ハイライト（15,000円 -> 12,000円が最近傍）
  const approx = compareIdecoContributionTiers({
    annualIncomeMan: 600,
    currentAge: 40,
    endAge: 65,
    currentMonthlyYen: 15000,
  });
  assert.equal(approx.tiers.some((t) => t.isCurrent), false);
  assert.equal(approx.tiers.find((t) => t.isClosest)?.monthlyYen, 12000);
});

test('calculateIdecoNetTaxBenefit calculates entry + growth - exit - fees and clamps negative gain', () => {
  const net = calculateIdecoNetTaxBenefit({
    entryTaxSavingYen: 1500000,
    idecoGainYen: 4000000,
    optimalExitTaxYen: 120000,
    contributeYears: 20,
    annualAccountFeeYen: DEFAULT_IDECO_ANNUAL_FEE_YEN,
  });

  assert.equal(net.growthTaxSavingYen, Math.round(4000000 * 0.20315));
  assert.equal(net.accountFeeTotalYen, 2052 * 20);
  assert.equal(
    net.netTaxBenefitYen,
    1500000 + net.growthTaxSavingYen - 120000 - net.accountFeeTotalYen
  );

  const negGain = calculateIdecoNetTaxBenefit({
    entryTaxSavingYen: 100000,
    idecoGainYen: -500000,
    optimalExitTaxYen: 200000,
    contributeYears: 10,
  });
  assert.equal(negGain.growthTaxSavingYen, 0);
  assert.equal(negGain.netTaxBenefitYen, 100000 - 200000 - 20520);
});

test('buildObjectiveSummary returns balanced 4-axis good status for low-cost balanced profile', () => {
  const alloc = LIFECYCLE_ALLOCATION_PRESETS.age40;
  const stressSevere = simulateGeopoliticalStress({
    baseAssetsYen: 4500000,
    allocation: alloc,
    scenario: 'severe',
  });
  const exitComparison = {
    bestStrategyId: 'lump_sum',
    maxSavingsVsWorstYen: 120000,
    overlapInfo: { type: 'no_corp', label: '企業退職金なし' },
    strategies: [{ id: 'lump_sum', title: 'パターン1：全額一時金受取', idecoNetYen: 12000000 }],
  };

  const summary = buildObjectiveSummary({
    costRatePct: 0.1,
    pdfSummary: null,
    idecoMonthlyYen: 23000,
    annualIncomeMan: 700,
    netTaxBenefit: { netTaxBenefitYen: 1800000 },
    currentTierSummary: { effectiveMonthlyBurdenYen: 16500, effectiveDiscountPct: 28.3 },
    allocation: alloc,
    stressSevere,
    exitComparison,
  });

  assert.equal(summary.axes.length, 4);
  assert.equal(summary.byAxis.cost.status, 'good');
  assert.equal(summary.byAxis.tax.status, 'good');
  assert.equal(summary.byAxis.resilience.status, 'good');
  assert.equal(summary.byAxis.exit.status, 'good');
  assert.equal(summary.priorityAction.hasChecks, false);
  assert.match(summary.priorityAction.text, /バランスの取れた試算条件/);
});

test('buildObjectiveSummary flags check statuses and builds priorityAction for high-cost equity-heavy zero-iDeCo profile', () => {
  const alloc = { equity: 100, bond: 0, reit: 0, cash: 0 };
  const stressSevere = simulateGeopoliticalStress({
    baseAssetsYen: 10000000,
    allocation: alloc,
    scenario: 'severe',
  });
  const exitComparison = {
    bestStrategyId: 'hybrid',
    maxSavingsVsWorstYen: 450000,
    overlapInfo: { type: 'overlap_10y', label: '令和7年度改正 10年ルール重複調整' },
    strategies: [{ id: 'hybrid', title: 'パターン3：併用', idecoNetYen: 15000000 }],
  };

  const summary = buildObjectiveSummary({
    costRatePct: 1.2,
    pdfSummary: null,
    idecoMonthlyYen: 0,
    annualIncomeMan: 700,
    netTaxBenefit: { netTaxBenefitYen: 0 },
    currentTierSummary: { effectiveMonthlyBurdenYen: 0, effectiveDiscountPct: 0 },
    allocation: alloc,
    stressSevere,
    exitComparison,
  });

  assert.equal(summary.byAxis.cost.status, 'check');
  assert.equal(summary.byAxis.cost.badge, '高コスト帯');
  assert.equal(summary.byAxis.tax.status, 'check');
  assert.equal(summary.byAxis.resilience.status, 'check');
  assert.equal(summary.byAxis.exit.status, 'check');
  assert.equal(summary.priorityAction.hasChecks, true);
  assert.equal(summary.priorityAction.count, 4);
  assert.equal(summary.priorityAction.items.length, 2);
});

test('buildObjectiveSummary marks tax axis as info when income is low or net benefit is non-positive', () => {
  const summary = buildObjectiveSummary({
    costRatePct: 0.6,
    idecoMonthlyYen: 0,
    annualIncomeMan: 200,
    netTaxBenefit: { netTaxBenefitYen: 0 },
    allocation: LIFECYCLE_ALLOCATION_PRESETS.age40,
    exitComparison: {
      bestStrategyId: 'lump_sum',
      maxSavingsVsWorstYen: 0,
      overlapInfo: { type: 'no_corp', label: '単独控除' },
      strategies: [{ id: 'lump_sum', title: '全額一時金受取', idecoNetYen: 3000000 }],
    },
  });

  assert.equal(summary.byAxis.cost.status, 'check');
  assert.equal(summary.byAxis.cost.badge, '確認ポイント');
  assert.equal(summary.byAxis.tax.status, 'info');
  assert.equal(summary.byAxis.tax.badge, 'NISA優先検討');
});

test('buildObjectiveSummary supports accountMode=nisa with tax-free gain and cashflow sustainability axes', () => {
  const alloc = LIFECYCLE_ALLOCATION_PRESETS.age40;
  const stressSevere = simulateGeopoliticalStress({
    baseAssetsYen: 5000000,
    allocation: alloc,
    scenario: 'severe',
  });

  const healthy = buildObjectiveSummary({
    accountMode: 'nisa',
    costRatePct: 0.1,
    nisaGainYen: 6000000,
    cashflow: {
      nisaDepletionAge: null,
      finalNisaBalanceYen: 8500000,
      avgMonthlyCashflowAge65to84Yen: 210000,
    },
    allocation: alloc,
    stressSevere,
  });

  assert.equal(healthy.accountMode, 'nisa');
  assert.equal(healthy.axes.length, 4);
  assert.equal(healthy.byAxis.cost.status, 'good');
  assert.equal(healthy.byAxis.tax.title, 'NISA 非課税メリット');
  assert.equal(healthy.byAxis.tax.status, 'good');
  assert.equal(healthy.byAxis.resilience.status, 'good');
  assert.equal(healthy.byAxis.exit.title, '取り崩し持続性（老後キャッシュフロー）');
  assert.equal(healthy.byAxis.exit.status, 'good');
  assert.equal(healthy.byAxis.exit.badge, '95歳まで維持');
  assert.equal(healthy.priorityAction.hasChecks, false);
  for (const ax of healthy.axes) {
    assert.ok(!ax.title.includes('iDeCo'));
    assert.ok(!ax.headline.includes('iDeCo'));
    assert.ok(!ax.detail.includes('iDeCo'));
  }

  const depleted = buildObjectiveSummary({
    accountMode: 'nisa',
    costRatePct: 0.1,
    nisaGainYen: 0,
    cashflow: {
      nisaDepletionAge: 81,
      finalNisaBalanceYen: 0,
      avgMonthlyCashflowAge65to84Yen: 180000,
    },
    allocation: alloc,
    stressSevere,
  });
  assert.equal(depleted.byAxis.tax.status, 'info');
  assert.equal(depleted.byAxis.exit.status, 'check');
  assert.equal(depleted.byAxis.exit.badge, '枯渇年齢に注意');
  assert.equal(depleted.priorityAction.hasChecks, true);
  assert.match(depleted.priorityAction.text, /81歳枯渇見込/);
});

test('buildObjectiveSummary supports accountMode=ideco cleanly', () => {
  const summary = buildObjectiveSummary({
    accountMode: 'ideco',
    costRatePct: 0.15,
    idecoMonthlyYen: 23000,
    annualIncomeMan: 700,
    netTaxBenefit: { netTaxBenefitYen: 1200000 },
    currentTierSummary: { effectiveMonthlyBurdenYen: 16500, effectiveDiscountPct: 28.3 },
    allocation: LIFECYCLE_ALLOCATION_PRESETS.age50,
    exitComparison: {
      bestStrategyId: 'lump_sum',
      maxSavingsVsWorstYen: 150000,
      overlapInfo: { type: 'no_corp', label: '企業退職金なし' },
      strategies: [{ id: 'lump_sum', title: 'パターン1：全額一時金受取', idecoNetYen: 9000000 }],
    },
  });

  assert.equal(summary.accountMode, 'ideco');
  assert.equal(summary.byAxis.tax.title, 'iDeCo 節税・枠活用');
  assert.equal(summary.byAxis.tax.status, 'good');
  assert.equal(summary.byAxis.exit.title, '出口（受取方法）の試算結果');
  assert.equal(summary.byAxis.exit.status, 'good');
});

test('calcIdecoContributionDuration computes remaining/total months and statutory rounded-up deduction years', () => {
  const ym = formatMonthsAsYearsMonths(76);
  assert.equal(ym.years, 6);
  assert.equal(ym.remMonths, 4);
  assert.equal(ym.label, '6年4ヶ月');

  // 42歳・過去76ヶ月（6年4ヶ月）・65歳受取 -> これから23年(276ヶ月)・通算352ヶ月(29年4ヶ月)・控除計算30年
  const mid = calcIdecoContributionDuration({
    currentAge: 42,
    receiveAge: 65,
    pastMonths: 76,
  });
  assert.equal(mid.futureYears, 23);
  assert.equal(mid.futureMonths, 276);
  assert.equal(mid.totalMonths, 352);
  assert.equal(mid.totalWholeYears, 29);
  assert.equal(mid.totalRemMonths, 4);
  assert.equal(mid.deductionYears, 30);

  // 過去0ヶ月（新規開始）
  const fresh = calcIdecoContributionDuration({
    currentAge: 42,
    receiveAge: 65,
    pastMonths: 0,
  });
  assert.equal(fresh.futureYears, 23);
  assert.equal(fresh.futureMonths, 276);
  assert.equal(fresh.totalMonths, 276);
  assert.equal(fresh.deductionYears, 23);

  // 65歳以上・過去0ヶ月
  const capped = calcIdecoContributionDuration({
    currentAge: 65,
    receiveAge: 70,
    pastMonths: 0,
  });
  assert.equal(capped.futureMonths, 0);
  assert.equal(capped.totalMonths, 0);
  assert.equal(capped.deductionYears, 0);

  // simulateAccumulation と idecoPastMonths の統合
  const acc = simulateAccumulation({
    currentAge: 42,
    receiveAge: 65,
    annualIncomeYen: 7000000,
    nisaCurrentYen: 0,
    nisaMonthlyYen: 0,
    idecoCurrentYen: 1500000,
    idecoMonthlyYen: 23000,
    idecoPastMonths: 76,
    expectedReturnPct: 5,
    trustFeePct: 0.1,
    inflationPct: 2,
  });
  assert.equal(acc.idecoPastMonths, 76);
  assert.equal(acc.idecoTotalMonths, 352);
  assert.equal(acc.idecoTotalWholeYears, 29);
  assert.equal(acc.idecoTotalRemMonths, 4);
  assert.equal(acc.idecoDeductionYears, 30);
});

test('buildObjectiveSummary decisionPillars calculates gain across modes, 3 risks, and prioritized actions', () => {
  const alloc = LIFECYCLE_ALLOCATION_PRESETS.age40;
  const stressSevere = simulateGeopoliticalStress({
    baseAssetsYen: 5000000,
    allocation: alloc,
    scenario: 'severe',
  });
  const baseParams = {
    costRatePct: 0.1,
    nisaGainYen: 4000000,
    netTaxBenefit: { netTaxBenefitYen: 1500000 },
    currentTierSummary: { effectiveMonthlyBurdenYen: 16500, effectiveDiscountPct: 28.3 },
    totalNominalYen: 20000000,
    totalRealYen: 13000000,
    inflationPct: 2.0,
    receiveAge: 65,
    idecoMonthlyYen: 23000,
    annualIncomeMan: 700,
    allocation: alloc,
    stressSevere,
    exitComparison: {
      bestStrategyId: 'lump_sum',
      maxSavingsVsWorstYen: 100000,
      overlapInfo: { type: 'no_corp', label: '企業退職金なし' },
      strategies: [{ id: 'lump_sum', title: 'パターン1：全額一時金受取', idecoNetYen: 10000000 }],
    },
  };

  const nisaRes = buildObjectiveSummary({ ...baseParams, accountMode: 'nisa' });
  const idecoRes = buildObjectiveSummary({ ...baseParams, accountMode: 'ideco' });
  const bothRes = buildObjectiveSummary({ ...baseParams, accountMode: 'both' });

  assert.equal(nisaRes.decisionPillars.gain.totalTaxBenefitYen, Math.round(4000000 * 0.20315));
  assert.equal(idecoRes.decisionPillars.gain.totalTaxBenefitYen, 1500000);
  assert.equal(
    bothRes.decisionPillars.gain.totalTaxBenefitYen,
    nisaRes.decisionPillars.gain.totalTaxBenefitYen + idecoRes.decisionPillars.gain.totalTaxBenefitYen
  );
  assert.equal(bothRes.decisionPillars.risks.items.length, 3);
  assert.equal(nisaRes.decisionPillars.risks.items.length, 3);
  assert.equal(bothRes.decisionPillars.actions.isBalanced, true);
  assert.match(bothRes.decisionPillars.actions.items[0], /バランス良好/);

  const flagged = buildObjectiveSummary({
    ...baseParams,
    accountMode: 'both',
    costRatePct: 1.2,
    idecoMonthlyYen: 0,
    allocation: { equity: 100, bond: 0, reit: 0, cash: 0 },
    exitComparison: {
      bestStrategyId: 'hybrid',
      maxSavingsVsWorstYen: 500000,
      overlapInfo: { type: 'overlap_10y', label: '10年ルール重複調整' },
      strategies: [{ id: 'hybrid', title: 'パターン3：併用', idecoNetYen: 9000000 }],
    },
  });
  assert.equal(flagged.decisionPillars.actions.isBalanced, false);
  assert.ok(flagged.decisionPillars.actions.items.length >= 1 && flagged.decisionPillars.actions.items.length <= 3);
  assert.match(flagged.decisionPillars.risks.items[2].text, /10年／20年ルール重複/);
});

test('estimatePastBenefit calculates historical principal, gain, and tax savings and handles 0-month start', () => {
  const past = estimatePastBenefit({
    accountMode: 'ideco',
    idecoCurrentMan: 230.2,
    idecoMonthlyYen: 23000,
    idecoPastMonths: 76,
    annualIdecoTaxSavingYen: 82800,
  });
  assert.equal(past.hasPastRecord, true);
  assert.equal(past.idecoPrincipalYen, 1748000);
  assert.equal(past.idecoGainYen, 554000);
  assert.equal(past.totalPrincipalYen, 1748000);
  assert.equal(past.totalGainYen, 554000);
  assert.equal(past.pastGrowthTaxSavedYen, Math.round(554000 * 0.20315));
  assert.equal(past.pastIdecoTaxSavingYen, Math.round((82800 * 76) / 12));
  assert.equal(past.pastTotalTaxBenefitYen, past.pastIdecoTaxSavingYen + past.pastGrowthTaxSavedYen);

  const fresh = estimatePastBenefit({
    accountMode: 'both',
    nisaCurrentMan: 0,
    nisaMonthlyMan: 5,
    nisaPastMonths: 0,
    idecoCurrentMan: 0,
    idecoMonthlyYen: 23000,
    idecoPastMonths: 0,
    annualIdecoTaxSavingYen: 82800,
  });
  assert.equal(fresh.hasPastRecord, false);
  assert.equal(fresh.totalPrincipalYen, 0);
  assert.equal(fresh.totalGainYen, 0);
  assert.equal(fresh.pastTotalTaxBenefitYen, 0);

  const sumWithPast = buildObjectiveSummary({ accountMode: 'ideco', pastBenefit: past });
  assert.equal(sumWithPast.decisionPillars.gain.past.hasPastRecord, true);
  assert.match(sumWithPast.decisionPillars.gain.past.totalGainLabel, /\+55\.4万円/);

  const sumFresh = buildObjectiveSummary({ accountMode: 'both', pastBenefit: fresh });
  assert.equal(sumFresh.decisionPillars.gain.past.hasPastRecord, false);
  assert.equal(sumFresh.decisionPillars.gain.past.totalGainLabel, 'これからスタート');
});

test('buildTaxAdvantageSeries produces monotonic principal and tax advantage across all 3 modes', () => {
  for (const mode of ['nisa', 'ideco', 'both']) {
    const s = buildTaxAdvantageSeries({
      accountMode: mode,
      currentAge: 42,
      receiveAge: 65,
      annualIncomeYen: 7000000,
      nisaCurrentYen: 3000000,
      nisaMonthlyYen: 50000,
      idecoCurrentYen: 1500000,
      idecoMonthlyYen: 23000,
      expectedReturnPct: 5.0,
      trustFeePct: 0.1,
    });
    assert.equal(s.points.length, 24);
    assert.equal(s.points[0].age, 42);
    assert.equal(s.points[s.points.length - 1].age, 65);
    assert.ok(s.finalPoint.advantagedTotalYen > s.finalPoint.taxableAccountYen, `${mode}: advantaged should beat taxable`);
    assert.ok(s.finalAdvantageYen > 0);
    for (let i = 0; i < s.points.length; i++) {
      const p = s.points[i];
      assert.ok(Number.isFinite(p.principalYen) && p.principalYen >= 0);
      assert.ok(Number.isFinite(p.taxableAccountYen) && p.taxableAccountYen >= 0);
      assert.ok(Number.isFinite(p.advantagedTotalYen) && p.advantagedTotalYen >= 0);
      if (i > 0) {
        assert.ok(p.principalYen >= s.points[i - 1].principalYen);
      }
    }
  }
});

test('buildObjectiveSummary tailors crash risk and allocation review copy for bond-100, cash-100, and cash-0 balanced portfolios', () => {
  const base = {
    accountMode: 'ideco',
    costRatePct: 0.1,
    idecoMonthlyYen: 23000,
    annualIncomeMan: 700,
    netTaxBenefit: { netTaxBenefitYen: 1000000 },
    currentTierSummary: { effectiveMonthlyBurdenYen: 16500, effectiveDiscountPct: 28.3 },
    totalNominalYen: 10000000,
    totalRealYen: 8000000,
    inflationPct: 2.0,
    receiveAge: 65,
    exitComparison: {
      bestStrategyId: 'lump_sum',
      maxSavingsVsWorstYen: 0,
      overlapInfo: { type: 'no_corp', label: '企業退職金なし' },
      strategies: [{ id: 'lump_sum', title: 'パターン1：全額一時金受取', idecoNetYen: 10000000 }],
    },
  };

  // 債券100%（株式0%・現金0%）
  const bondAlloc = { equity: 0, bond: 100, reit: 0, cash: 0 };
  const bondSevere = simulateGeopoliticalStress({
    baseAssetsYen: 5000000,
    allocation: bondAlloc,
    scenario: 'severe',
  });
  const bondSum = buildObjectiveSummary({ ...base, allocation: bondAlloc, stressSevere: bondSevere });
  const bondCrash = bondSum.decisionPillars.risks.items[0].text;
  assert.ok(!bondCrash.includes('-0.0万円'));
  assert.match(bondCrash, /\+2\.0%/);
  assert.match(bondCrash, /金利上昇・インフレ同時ショック時は想定 -50\.0万円（-10\.0%）の下落リスクがあります/);
  assert.ok(!bondSum.decisionPillars.actions.items.some((t) => t.includes('債券クッション')));
  assert.ok(bondSum.decisionPillars.actions.items.some((t) => t.includes('成長資産（株式等）の比率を確認')));

  // 現金100%
  const cashAlloc = { equity: 0, bond: 0, reit: 0, cash: 100 };
  const cashSevere = simulateGeopoliticalStress({
    baseAssetsYen: 5000000,
    allocation: cashAlloc,
    scenario: 'severe',
  });
  const cashSum = buildObjectiveSummary({ ...base, allocation: cashAlloc, stressSevere: cashSevere });
  const cashCrash = cashSum.decisionPillars.risks.items[0].text;
  assert.ok(!cashCrash.includes('-0.0万円'));
  assert.match(cashCrash, /元本下落はほぼありませんが/);

  // 株式60%・債券30%・REIT10%・現金0%
  const midAlloc = { equity: 60, bond: 30, reit: 10, cash: 0 };
  const midSevere = simulateGeopoliticalStress({
    baseAssetsYen: 5000000,
    allocation: midAlloc,
    scenario: 'severe',
  });
  const midSum = buildObjectiveSummary({ ...base, allocation: midAlloc, stressSevere: midSevere });
  assert.ok(
    midSum.decisionPillars.actions.items.includes(
      '債券クッション（30.0%）は確保されていますが、手元現金（5%〜）を口座外で別管理できているか確認'
    )
  );
});

test('combineInvestAndCashAllocation computes effective 4-asset ratio and eliminates contradictory cash-zero warning', () => {
  const combined = combineInvestAndCashAllocation({
    equity: 60,
    bond: 30,
    reit: 10,
    investMonthlyYen: 23000,
    cashMonthlyYen: 30000,
  });

  assert.equal(combined.totalMonthlyYen, 53000);
  assert.equal(combined.household.cash, 56.6);
  const totalPct =
    Math.round(
      (combined.household.equity +
        combined.household.bond +
        combined.household.reit +
        combined.household.cash) *
        10
    ) / 10;
  assert.equal(totalPct, 100.0);

  const base = {
    accountMode: 'ideco',
    costRatePct: 0.1,
    idecoMonthlyYen: 23000,
    annualIncomeMan: 700,
    netTaxBenefit: { netTaxBenefitYen: 1000000 },
    currentTierSummary: { effectiveMonthlyBurdenYen: 16500, effectiveDiscountPct: 28.3 },
    totalNominalYen: 10000000,
    totalRealYen: 8000000,
    inflationPct: 2.0,
    receiveAge: 65,
    exitComparison: {
      bestStrategyId: 'lump_sum',
      maxSavingsVsWorstYen: 0,
      overlapInfo: { type: 'no_corp', label: '企業退職金なし' },
      strategies: [{ id: 'lump_sum', title: 'パターン1：全額一時金受取', idecoNetYen: 10000000 }],
    },
  };

  // 手元現金30,000円（56.6%）あり -> 「別管理できているか確認」は絶対に出ず、現金比率高め確認が出る
  const highCashSum = buildObjectiveSummary({
    ...base,
    allocation: combined.household,
    cashMonthlyYen: 30000,
  });
  assert.ok(!highCashSum.decisionPillars.actions.items.some((t) => t.includes('別管理できているか確認')));
  assert.ok(highCashSum.decisionPillars.actions.items.some((t) => t.includes('手元現金の比率が高め')));

  // 手元現金0円のときだけ「別管理できているか確認」が出る
  const zeroCashCombined = combineInvestAndCashAllocation({
    equity: 60,
    bond: 30,
    reit: 10,
    investMonthlyYen: 23000,
    cashMonthlyYen: 0,
  });
  const zeroCashSum = buildObjectiveSummary({
    ...base,
    allocation: zeroCashCombined.household,
    cashMonthlyYen: 0,
  });
  assert.ok(zeroCashSum.decisionPillars.actions.items.some((t) => t.includes('別管理できているか確認')));
});

test('getIdecoMonthlyCap2027 returns Jan 2027 reform limits for categories 1, 2, and 3', () => {
  const c1 = getIdecoMonthlyCap2027('category1');
  const c2 = getIdecoMonthlyCap2027('category2');
  const c3 = getIdecoMonthlyCap2027('category3');

  assert.equal(c1.monthlyYen, 75000);
  assert.equal(c1.annualYen, 900000);
  assert.equal(c2.monthlyYen, 62000);
  assert.equal(c2.annualYen, 744000);
  assert.equal(c3.monthlyYen, 23000);
  assert.equal(c3.annualYen, 276000);
  assert.equal(c1.effectiveFrom, '2027-01-01');

  assert.ok(IDECO_CONTRIBUTION_TIERS.includes(62000));
  assert.ok(IDECO_CONTRIBUTION_TIERS.includes(75000));
  assert.equal(getIdecoMonthlyCap2027('self_employed').monthlyYen, 75000);
  assert.equal(getIdecoMonthlyCap2027('employee').monthlyYen, 62000);
  assert.equal(getIdecoMonthlyCap2027('dependent').monthlyYen, 23000);
});

test('tax-saving reinvestment ON outperforms OFF and handles NISA lifetime cap overflow', () => {
  const baseInput = {
    currentAge: 40,
    receiveAge: 65,
    annualIncomeYen: 7000000,
    nisaCurrentYen: 0,
    nisaMonthlyYen: 50000,
    idecoCurrentYen: 0,
    idecoMonthlyYen: 23000,
    idecoPastMonths: 0,
    expectedReturnPct: 5.0,
    trustFeePct: 0.1,
    inflationPct: 2.0,
  };

  const off = simulateAccumulation({ ...baseInput, reinvestTaxSaving: false });
  const on = simulateAccumulation({ ...baseInput, reinvestTaxSaving: true });

  assert.equal(off.reinvestment.enabled, false);
  assert.equal(off.reinvestment.upliftYen, 0);
  assert.equal(on.reinvestment.enabled, true);
  assert.ok(on.reinvestment.upliftYen > 0);
  assert.ok(on.reinvestment.totalEndNetYen > on.reinvestment.principalYen);
  assert.ok(on.totalNominalWithReinvestYen > off.totalNominalYen + off.totalIdecoTaxSavingYen);

  // NISA生涯枠満額スタート時は全額課税口座へオーバーフローし20.315%課税後額が返る
  const full = simulateTaxSavingReinvestment({
    enabled: true,
    annualTaxSavingYen: 100000,
    currentAge: 45,
    receiveAge: 65,
    nisaStartBookUsedYen: taxRules.nisa.lifetime_limit_yen,
    nisaMonthlyYen: 0,
    expectedReturnPct: 5.0,
    trustFeePct: 0.1,
  });
  assert.equal(full.nisaPrincipalYen, 0);
  assert.ok(full.overflowToTaxableYen > 0);
  assert.ok(full.taxableEndNetYen < full.taxableEndGrossYen);

  // buildTaxAdvantageSeries と buildObjectiveSummary でも ON > OFF となる
  const seriesOff = buildTaxAdvantageSeries({ ...baseInput, accountMode: 'both', reinvestTaxSaving: false });
  const seriesOn = buildTaxAdvantageSeries({ ...baseInput, accountMode: 'both', reinvestTaxSaving: true });
  assert.ok(seriesOn.finalPoint.advantagedTotalYen > seriesOff.finalPoint.advantagedTotalYen);
  assert.ok(seriesOn.reinvestUpliftYen > 0);

  const sumOff = buildObjectiveSummary({
    accountMode: 'both',
    costRatePct: 0.1,
    nisaGainYen: 3000000,
    netTaxBenefit: { netTaxBenefitYen: 1500000 },
    reinvestEnabled: false,
    reinvestUpliftYen: 0,
  });
  const sumOn = buildObjectiveSummary({
    accountMode: 'both',
    costRatePct: 0.1,
    nisaGainYen: 3000000,
    netTaxBenefit: { netTaxBenefitYen: 1500000 },
    reinvestEnabled: true,
    reinvestUpliftYen: on.reinvestment.upliftYen,
    reinvestTotalNetEndYen: on.reinvestment.totalEndNetYen,
  });
  assert.equal(
    sumOn.decisionPillars.gain.totalTaxBenefitYen,
    sumOff.decisionPillars.gain.totalTaxBenefitYen + on.reinvestment.upliftYen
  );
  assert.match(sumOn.decisionPillars.gain.reinvestLine, /節税額再投資による上乗せ効果/);
});

test('beginner mode (zero balance/past months, taxable income) stays consistent with active mode', () => {
  const sav = calcIdecoAnnualTaxSavingFromTaxableIncome(3500000, 276000);
  assert.ok(sav.incomeTaxSavingYen > 0);
  assert.equal(sav.residentTaxSavingYen, 27600);
  assert.equal(sav.annualSavingYen, sav.incomeTaxSavingYen + sav.residentTaxSavingYen);

  const beginnerAcc = simulateAccumulation({
    currentAge: 45,
    receiveAge: 65,
    taxableIncomeYen: 3500000,
    nisaCurrentYen: 0,
    nisaMonthlyYen: 50000,
    idecoCurrentYen: 0,
    idecoMonthlyYen: 23000,
    idecoPastMonths: 0,
    expectedReturnPct: 5.0,
    trustFeePct: 0.1,
    inflationPct: 2.0,
  });
  const activeAcc = simulateAccumulation({
    currentAge: 45,
    receiveAge: 65,
    taxableIncomeYen: 3500000,
    nisaCurrentYen: 3000000,
    nisaMonthlyYen: 50000,
    idecoCurrentYen: 1500000,
    idecoMonthlyYen: 23000,
    idecoPastMonths: 60,
    expectedReturnPct: 5.0,
    trustFeePct: 0.1,
    inflationPct: 2.0,
  });

  assert.equal(beginnerAcc.annualIdecoTaxSavingYen, sav.annualSavingYen);
  assert.ok(activeAcc.totalNominalYen > beginnerAcc.totalNominalYen);
  assert.equal(activeAcc.idecoDeductionYears, beginnerAcc.idecoDeductionYears + 5);

  const begPast = estimatePastBenefit({
    accountMode: 'both',
    nisaCurrentMan: 0,
    nisaMonthlyMan: 5,
    nisaPastMonths: 0,
    idecoCurrentMan: 0,
    idecoMonthlyYen: 23000,
    idecoPastMonths: 0,
    annualIdecoTaxSavingYen: beginnerAcc.annualIdecoTaxSavingYen,
  });
  const actPast = estimatePastBenefit({
    accountMode: 'both',
    nisaCurrentMan: 300,
    nisaMonthlyMan: 5,
    nisaPastMonths: 24,
    idecoCurrentMan: 150,
    idecoMonthlyYen: 23000,
    idecoPastMonths: 60,
    annualIdecoTaxSavingYen: activeAcc.annualIdecoTaxSavingYen,
  });
  assert.equal(begPast.hasPastRecord, false);
  assert.equal(actPast.hasPastRecord, true);
  assert.ok(actPast.pastIdecoTaxSavingYen > 0);
});

test('buildNisaQuickTable produces 4x4 matrix respecting 18M lifetime cap', () => {
  const qt = buildNisaQuickTable({ ratePct: 5.0 });
  assert.equal(qt.rows.length, 4);
  assert.deepEqual(
    qt.rows.map((r) => r.monthlyYen),
    [10000, 30000, 50000, 100000]
  );
  assert.deepEqual(qt.yearsList, [10, 15, 20, 30]);

  for (const row of qt.rows) {
    assert.equal(row.cells.length, 4);
    for (let i = 0; i < row.cells.length; i++) {
      const c = row.cells[i];
      assert.ok(c.finalYen > c.principalYen);
      assert.equal(c.gainYen, c.finalYen - c.principalYen);
      assert.ok(c.principalYen <= taxRules.nisa.lifetime_limit_yen);
      if (i > 0) {
        assert.ok(c.finalYen > row.cells[i - 1].finalYen);
      }
    }
  }
  const r10 = qt.rows[3]; // 月10万円
  assert.equal(r10.cells[2].capReached, true); // 20年
  assert.equal(r10.cells[2].principalYen, taxRules.nisa.lifetime_limit_yen);
  assert.equal(r10.cells[3].capReached, true); // 30年
  assert.equal(r10.cells[3].principalYen, taxRules.nisa.lifetime_limit_yen);
});

test('validateIdecoMonthlyCap2027 clamps inputs above 75,000 yen and flags category thresholds', () => {
  const ok = validateIdecoMonthlyCap2027(23000);
  assert.equal(ok.effectiveMonthlyYen, 23000);
  assert.equal(ok.exceedsMaxCap, false);
  assert.equal(ok.exceedsCat2Cap, false);
  assert.equal(ok.exceedsCat3Cap, false);
  assert.equal(ok.notice, '');

  const overCat3 = validateIdecoMonthlyCap2027(24000);
  assert.equal(overCat3.effectiveMonthlyYen, 24000);
  assert.equal(overCat3.exceedsCat3Cap, true);
  assert.equal(overCat3.exceedsCat2Cap, false);
  assert.equal(overCat3.exceedsMaxCap, false);

  const overCat2 = validateIdecoMonthlyCap2027(63000);
  assert.equal(overCat2.effectiveMonthlyYen, 63000);
  assert.equal(overCat2.exceedsCat2Cap, true);
  assert.equal(overCat2.exceedsMaxCap, false);

  const overMax = validateIdecoMonthlyCap2027(100000);
  assert.equal(overMax.effectiveMonthlyYen, 75000);
  assert.equal(overMax.exceedsMaxCap, true);
  assert.match(overMax.notice, /75,000円/);

  // simulateAccumulation / compareIdecoContributionTiers / buildTaxAdvantageSeries also clamp to 75,000
  const acc75 = simulateAccumulation({
    currentAge: 40,
    receiveAge: 65,
    annualIncomeYen: 7000000,
    nisaCurrentYen: 0,
    nisaMonthlyYen: 0,
    idecoCurrentYen: 0,
    idecoMonthlyYen: 75000,
    expectedReturnPct: 5,
    trustFeePct: 0.1,
    inflationPct: 2,
  });
  const acc100 = simulateAccumulation({
    currentAge: 40,
    receiveAge: 65,
    annualIncomeYen: 7000000,
    nisaCurrentYen: 0,
    nisaMonthlyYen: 0,
    idecoCurrentYen: 0,
    idecoMonthlyYen: 100000,
    expectedReturnPct: 5,
    trustFeePct: 0.1,
    inflationPct: 2,
  });
  assert.equal(acc100.idecoNominalYen, acc75.idecoNominalYen);
  assert.equal(acc100.totalIdecoTaxSavingYen, acc75.totalIdecoTaxSavingYen);
  assert.equal(acc100.idecoCapStatus.exceedsMaxCap, true);

  const tiers100 = compareIdecoContributionTiers({
    annualIncomeMan: 700,
    currentAge: 40,
    endAge: 65,
    currentMonthlyYen: 100000,
  });
  assert.equal(tiers100.currentMonthlyYen, 75000);
  assert.equal(tiers100.capStatus.exceedsMaxCap, true);
});

test('boundary values (0 yen, 100M balance, 480 months, all-0% allocation, nisa-only reinvest isolation) produce finite consistent results', () => {
  const zeroAcc = simulateAccumulation({
    currentAge: 40,
    receiveAge: 65,
    annualIncomeYen: 0,
    taxableIncomeYen: 0,
    nisaCurrentYen: 0,
    nisaMonthlyYen: 0,
    idecoCurrentYen: 0,
    idecoMonthlyYen: 0,
    idecoPastMonths: 0,
    expectedReturnPct: 0,
    trustFeePct: 0,
    inflationPct: 0,
    reinvestTaxSaving: true,
  });
  assert.equal(zeroAcc.totalNominalYen, 0);
  assert.equal(zeroAcc.reinvestment.upliftYen, 0);

  const bigAcc = simulateAccumulation({
    currentAge: 40,
    receiveAge: 65,
    annualIncomeYen: 12000000,
    nisaCurrentYen: 100000000,
    nisaMonthlyYen: 300000,
    idecoCurrentYen: 100000000,
    idecoMonthlyYen: 75000,
    idecoPastMonths: 480,
    expectedReturnPct: 15,
    trustFeePct: 0.1,
    inflationPct: 2,
    reinvestTaxSaving: true,
  });
  assert.ok(Number.isFinite(bigAcc.totalNominalWithReinvestYen) && bigAcc.totalNominalWithReinvestYen > 0);
  assert.equal(bigAcc.idecoPastMonths, 480);

  const zeroAlloc = combineInvestAndCashAllocation({
    equity: 0,
    bond: 0,
    reit: 0,
    investMonthlyYen: 50000,
    cashMonthlyYen: 0,
  });
  assert.equal(zeroAlloc.invest.isNormalized, true);
  assert.equal(
    Math.round((zeroAlloc.household.equity + zeroAlloc.household.bond + zeroAlloc.household.reit + zeroAlloc.household.cash) * 10) / 10,
    100
  );

  // NISA only mode ignores reinvestTaxSaving even if true
  const sNisaOn = buildTaxAdvantageSeries({
    accountMode: 'nisa',
    currentAge: 40,
    receiveAge: 65,
    nisaMonthlyYen: 50000,
    idecoMonthlyYen: 23000,
    reinvestTaxSaving: true,
  });
  const sNisaOff = buildTaxAdvantageSeries({
    accountMode: 'nisa',
    currentAge: 40,
    receiveAge: 65,
    nisaMonthlyYen: 50000,
    idecoMonthlyYen: 23000,
    reinvestTaxSaving: false,
  });
  assert.equal(sNisaOn.reinvestUpliftYen, 0);
  assert.equal(sNisaOn.finalPoint.advantagedTotalYen, sNisaOff.finalPoint.advantagedTotalYen);
});
