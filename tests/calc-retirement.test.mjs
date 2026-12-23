import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calcPensionAdjustmentFactor,
  calcPublicPensionDeduction2026,
  calcPensionNetIncome,
  simulateRetirementDrawdown,
  comparePensionClaimAges,
} from '../src/lib/calc-retirement-core.mjs';

test('65+ pension 2,140,000 yen/year has 0 income tax under 2026 basic deduction (104万)', () => {
  assert.equal(calcPublicPensionDeduction2026(2140000, 65), 1100000);
  const p214 = calcPensionNetIncome({
    baseMonthlyPension65Yen: 2140000 / 12,
    startAge: 65,
    currentAge: 65,
    hasSpouse: false,
  });
  assert.equal(p214.incomeTaxYen, 0);
  assert.ok(p214.netAnnualYen > 0 && p214.netAnnualYen < p214.grossAnnualYen);

  const p400 = calcPensionNetIncome({
    baseMonthlyPension65Yen: 4000000 / 12,
    startAge: 65,
    currentAge: 65,
    hasSpouse: false,
  });
  assert.ok(p400.incomeTaxYen > 0);
});

test('early/delayed claim factors and gross vs net breakeven ages behave realistically', () => {
  assert.equal(calcPensionAdjustmentFactor(60), 0.76);
  assert.equal(calcPensionAdjustmentFactor(65), 1.0);
  assert.equal(calcPensionAdjustmentFactor(70), 1.42);
  assert.equal(calcPensionAdjustmentFactor(75), 1.84);

  const rows = comparePensionClaimAges({ baseMonthlyPension65Yen: 150000, hasSpouse: false });
  assert.equal(rows.length, 4);
  const r60 = rows.find((r) => r.startAge === 60);
  const r65 = rows.find((r) => r.startAge === 65);
  const r70 = rows.find((r) => r.startAge === 70);
  const r75 = rows.find((r) => r.startAge === 75);

  assert.equal(r60.diffPct, -24);
  assert.equal(r70.diffPct, 42);
  assert.equal(r75.diffPct, 84);
  assert.ok(r70.netMonthlyYen > r65.netMonthlyYen && r75.netMonthlyYen > r70.netMonthlyYen);
  assert.ok(r70.grossBreakevenAge >= 78 && r70.grossBreakevenAge <= 84);
  assert.ok(r70.netBreakevenAge >= r70.grossBreakevenAge);
  assert.ok(r75.netBreakevenAge >= r75.grossBreakevenAge);
});

test('20M assets, 250k living, 150k pension, 3% return drawdown vs inflation and taxable account', () => {
  const base = {
    initialAssetsYen: 20000000,
    monthlyLivingCostYen: 250000,
    baseMonthlyPension65Yen: 150000,
    pensionStartAge: 65,
    expectedReturnPct: 3.0,
    inflationPct: 0,
    accountType: 'nisa',
    swrPct: 4.0,
    hasSpouse: false,
  };
  const rBase = simulateRetirementDrawdown(base);
  assert.ok(rBase.patternA.depletionAge !== null && rBase.patternA.depletionAge < 100);
  assert.ok(rBase.patternCash.depletionAge <= rBase.patternA.depletionAge);
  assert.ok(rBase.safeMonthlyBudget100Yen < rBase.safeMonthlyBudget95Yen || rBase.safeMonthlyBudget100Yen === rBase.safeMonthlyBudget95Yen);
  assert.ok(rBase.patternB.finalBalanceYen > 0);

  const rInf = simulateRetirementDrawdown({ ...base, inflationPct: 2.0 });
  assert.ok(rInf.patternA.depletionAge <= rBase.patternA.depletionAge);
  assert.ok(rInf.safeMonthlyBudget100Yen < rBase.safeMonthlyBudget100Yen);

  const rTax = simulateRetirementDrawdown({ ...base, accountType: 'taxable' });
  assert.ok(rTax.patternA.depletionAge <= rBase.patternA.depletionAge);
  assert.ok(rTax.patternB.initialSwrMonthlyNetYen <= rBase.patternB.initialSwrMonthlyNetYen);
});

test('edge cases: 0 assets, surplus pension, negative clamp, extreme wealth', () => {
  const zero = simulateRetirementDrawdown({
    initialAssetsYen: 0,
    monthlyLivingCostYen: 200000,
    baseMonthlyPension65Yen: 150000,
  });
  assert.equal(zero.patternA.depletionAge, 65);
  assert.equal(zero.patternB.finalBalanceYen, 0);
  assert.ok(Number.isFinite(zero.safeMonthlyBudget100Yen));

  const surplus = simulateRetirementDrawdown({
    initialAssetsYen: 10000000,
    monthlyLivingCostYen: 100000,
    baseMonthlyPension65Yen: 200000,
    expectedReturnPct: 2.0,
  });
  assert.equal(surplus.patternA.depletionAge, null);
  assert.ok(surplus.patternA.finalBalanceYen > 10000000);

  const neg = simulateRetirementDrawdown({
    initialAssetsYen: -5000000,
    monthlyLivingCostYen: -100000,
    baseMonthlyPension65Yen: -50000,
  });
  assert.equal(neg.initialAssetsYen, 0);
  assert.equal(neg.activePension.netMonthlyYen, 0);
});
