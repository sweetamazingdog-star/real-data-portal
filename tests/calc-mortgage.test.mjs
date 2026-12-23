import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calcMonthlyPayment,
  simulateLoanSchedule,
  findBreakevenRateAfter5Years,
  simulateMortgageCompare,
} from '../src/lib/calc-mortgage-core.mjs';

test('4,000万円・35年 元利均等（変動0.60% vs 固定1.90%）の月額・総利息精度', () => {
  const mVar = Math.round(calcMonthlyPayment(40000000, 0.6, 420));
  const mFix = Math.round(calcMonthlyPayment(40000000, 1.9, 420));
  assert.ok(Math.abs(mVar - 105611) <= 2, `expected ~105611, got ${mVar}`);
  assert.ok(Math.abs(mFix - 130462) <= 1, `expected ~130462, got ${mFix}`);

  const sVar = simulateLoanSchedule({
    principalYen: 40000000,
    years: 35,
    baseRatePct: 0.6,
    scenario: 'none',
    housingCategory: 'none',
  });
  const sFix = simulateLoanSchedule({
    principalYen: 40000000,
    years: 35,
    baseRatePct: 1.9,
    scenario: 'none',
    housingCategory: 'none',
  });
  assert.ok(sFix.totalInterestYen > sVar.totalInterestYen * 2.5);
  assert.equal(sVar.yearly.length, 36);
  assert.equal(sVar.yearly[0].remainingBalanceYen, 40000000);
  assert.equal(sVar.yearly[35].remainingBalanceYen, 0);
  for (let i = 1; i < sVar.yearly.length; i++) {
    assert.ok(sVar.yearly[i].remainingBalanceYen <= sVar.yearly[i - 1].remainingBalanceYen);
    assert.ok(sVar.yearly[i].cumulativePaymentYen >= sVar.yearly[i - 1].cumulativePaymentYen);
  }
});

test('金利上昇ストレスシナリオと5年後損益分岐金利の整合性', () => {
  const base = simulateLoanSchedule({
    principalYen: 40000000,
    years: 35,
    baseRatePct: 0.6,
    scenario: 'none',
    housingCategory: 'new_zeh',
  });
  const gradual = simulateLoanSchedule({
    principalYen: 40000000,
    years: 35,
    baseRatePct: 0.6,
    scenario: 'gradual',
    housingCategory: 'new_zeh',
  });
  const sharp = simulateLoanSchedule({
    principalYen: 40000000,
    years: 35,
    baseRatePct: 0.6,
    scenario: 'sharp',
    housingCategory: 'new_zeh',
  });
  assert.ok(gradual.maxMonthlyPaymentYen > base.initialMonthlyPaymentYen);
  assert.ok(sharp.totalInterestYen > gradual.totalInterestYen);
  assert.ok(gradual.totalInterestYen > base.totalInterestYen);

  const fixed = simulateLoanSchedule({
    principalYen: 40000000,
    years: 35,
    baseRatePct: 1.9,
    scenario: 'none',
    housingCategory: 'new_zeh',
  });
  const be = findBreakevenRateAfter5Years({
    principalYen: 40000000,
    years: 35,
    variableRatePct: 0.6,
    fixedRatePct: 1.9,
    housingCategory: 'new_zeh',
    fixedSchedule: fixed,
  });
  assert.equal(be.status, 'found');
  assert.ok(be.ratePct > 1.9 && be.ratePct < 3.5, `unexpected breakeven rate: ${be.ratePct}`);

  const atBreakeven = simulateLoanSchedule({
    principalYen: 40000000,
    years: 35,
    baseRatePct: 0.6,
    scenario: 'none',
    customRateAfter5Pct: be.ratePct,
    housingCategory: 'new_zeh',
  });
  assert.ok(
    Math.abs(atBreakeven.netTotalCostYen - fixed.netTotalCostYen) < 250000,
    `breakeven mismatch: ${atBreakeven.netTotalCostYen} vs ${fixed.netTotalCostYen}`
  );
});

test('令和8年改正 住宅ローン減税（長期優良新築5,000万 / 中古ZEH 3,500万 / その他中古2,000万 / なし）', () => {
  const newLongChild = simulateLoanSchedule({
    principalYen: 55000000,
    years: 35,
    baseRatePct: 0.6,
    scenario: 'none',
    housingCategory: 'new_long_term',
    isChildHousehold: true,
  });
  const usedZehGeneral = simulateLoanSchedule({
    principalYen: 55000000,
    years: 35,
    baseRatePct: 0.6,
    scenario: 'none',
    housingCategory: 'used_zeh_long',
    isChildHousehold: false,
  });
  const usedOther = simulateLoanSchedule({
    principalYen: 55000000,
    years: 35,
    baseRatePct: 0.6,
    scenario: 'none',
    housingCategory: 'used_other',
    isChildHousehold: false,
  });
  const none = simulateLoanSchedule({
    principalYen: 55000000,
    years: 35,
    baseRatePct: 0.6,
    scenario: 'none',
    housingCategory: 'none',
  });

  // 1年目上限チェック：5,000万×0.7%=35万 / 3,500万×0.7%=24.5万 / 2,000万×0.7%=14万
  assert.equal(newLongChild.yearly[1].cumulativeTaxCreditYen, 350000);
  assert.equal(usedZehGeneral.yearly[1].cumulativeTaxCreditYen, 245000);
  assert.equal(usedOther.yearly[1].cumulativeTaxCreditYen, 140000);
  assert.equal(none.totalTaxCreditYen, 0);

  // 期間：その他中古は10年で控除終了、長期優良・中古ZEHは13年
  assert.equal(usedOther.yearly[10].cumulativeTaxCreditYen, usedOther.yearly[13].cumulativeTaxCreditYen);
  assert.ok(newLongChild.totalTaxCreditYen > usedZehGeneral.totalTaxCreditYen);
  assert.ok(usedZehGeneral.totalTaxCreditYen > usedOther.totalTaxCreditYen);
});

test('繰上返済 vs 新NISA運用：低金利控除中の逆ザヤ判定と高金利時の逆転', () => {
  const lowRate = simulateMortgageCompare({
    principalYen: 40000000,
    years: 35,
    variableRatePct: 0.6,
    fixedRatePct: 1.9,
    stressScenario: 'none',
    housingCategory: 'new_zeh',
    isChildHousehold: true,
    prepayLumpYen: 3000000,
    prepayMonthlyYen: 30000,
    prepayStartYear: 5,
    nisaReturnPct: 5.0,
    annualIncomeYen: 7000000,
  });
  assert.equal(lowRate.prepayVsNisa.isReverseSpreadDuringCredit, true);
  assert.equal(lowRate.prepayVsNisa.winner, 'nisa');
  assert.ok(lowRate.prepayVsNisa.netAdvantageYen > 0);
  assert.ok(lowRate.prepayVsNisa.taxCreditLostYen > 0);

  const highRate = simulateMortgageCompare({
    principalYen: 40000000,
    years: 35,
    variableRatePct: 3.5,
    fixedRatePct: 4.0,
    stressScenario: 'none',
    housingCategory: 'none',
    isChildHousehold: false,
    prepayLumpYen: 5000000,
    prepayMonthlyYen: 30000,
    prepayStartYear: 5,
    nisaReturnPct: 1.0,
    annualIncomeYen: 7000000,
  });
  assert.equal(highRate.prepayVsNisa.isReverseSpreadDuringCredit, false);
  assert.equal(highRate.prepayVsNisa.winner, 'prepay');
  assert.ok(highRate.prepayVsNisa.netAdvantageYen < 0);

  // 境界値：適用金利 0.70% === 控除率 0.70% では浮動小数誤差（0.007*100=0.7000000000000001）で逆ザヤ誤判定しない
  const exactBorder = simulateMortgageCompare({
    principalYen: 28000000,
    years: 35,
    variableRatePct: 0.7,
    fixedRatePct: 2.0,
    stressScenario: 'none',
    housingCategory: 'used_energy',
    prepayStartYear: 5,
  });
  assert.equal(exactBorder.prepayVsNisa.isReverseSpreadDuringCredit, false);
});

test('エッジケース：借入0円・金利0%・5年〜50年・繰上額が残債超過時のクランプ', () => {
  const zeroLoan = simulateMortgageCompare({
    principalYen: 0,
    years: 35,
    variableRatePct: 0.6,
    fixedRatePct: 1.9,
    stressScenario: 'gradual',
    housingCategory: 'new_zeh',
    prepayLumpYen: 3000000,
    prepayMonthlyYen: 30000,
    prepayStartYear: 5,
    nisaReturnPct: 5.0,
    annualIncomeYen: 0,
  });
  assert.equal(zeroLoan.variable.initialMonthlyPaymentYen, 0);
  assert.equal(zeroLoan.variable.totalInterestYen, 0);
  assert.equal(zeroLoan.prepayVsNisa.totalContributedYen, 0);
  assert.equal(zeroLoan.breakeven.status, 'short_term');
  assert.equal(zeroLoan.burden.tier, 'unknown');

  const zeroRate = simulateLoanSchedule({
    principalYen: 12000000,
    years: 10,
    baseRatePct: 0,
    scenario: 'none',
    housingCategory: 'none',
  });
  assert.equal(zeroRate.initialMonthlyPaymentYen, 100000);
  assert.equal(zeroRate.totalInterestYen, 0);

  const term5 = simulateMortgageCompare({
    principalYen: 10000000,
    years: 5,
    variableRatePct: 0.6,
    fixedRatePct: 1.9,
    stressScenario: 'gradual',
    housingCategory: 'none',
    prepayLumpYen: 99999999,
    prepayMonthlyYen: 100000,
    prepayStartYear: 1,
    nisaReturnPct: 4.0,
    annualIncomeYen: 5000000,
  });
  assert.equal(term5.breakeven.status, 'short_term');
  assert.ok(term5.prepayVsNisa.totalContributedYen <= 10000000);
  assert.ok(Number.isFinite(term5.prepayVsNisa.netAdvantageYen));

  const term50 = simulateMortgageCompare({
    principalYen: 60000000,
    years: 50,
    variableRatePct: 0.8,
    fixedRatePct: 2.2,
    stressScenario: 'step',
    housingCategory: 'new_long_term',
    isChildHousehold: true,
    prepayLumpYen: 5000000,
    prepayMonthlyYen: 50000,
    prepayStartYear: 5,
    nisaReturnPct: 5.0,
    annualIncomeYen: 10000000,
  });
  assert.equal(term50.variable.yearly.length, 51);
  assert.equal(term50.variable.yearly[50].remainingBalanceYen, 0);
  assert.ok(Number.isFinite(term50.prepayVsNisa.nisaFinalValueAfterTaxYen));
  assert.equal(term50.prepayVsNisa.nisaOverflowUsed, true);
});
