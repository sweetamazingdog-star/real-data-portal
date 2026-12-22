import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calcRetirementDeduction,
  calcRetirementTax,
  simulateAccumulation,
  calculateNoSellRebalance,
  compareIdecoExitStrategies,
  simulateRetirementCashflow,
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
