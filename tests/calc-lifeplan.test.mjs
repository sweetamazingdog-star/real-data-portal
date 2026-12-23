import test from 'node:test';
import assert from 'node:assert/strict';
import { simulateLifePlan } from '../src/lib/calc-lifeplan-core.mjs';

test('35歳・年収600万・賃貸 vs 40歳・年収800万・住宅ローン4,000万の通算整合性', () => {
  const rentPlan = simulateLifePlan({
    currentAge: 35,
    familyPreset: 'single',
    annualIncomeYen: 6000000,
    housingMode: 'rent',
    monthlyRentYen: 100000,
    nisaMonthlyYen: 40000,
    idecoMonthlyYen: 23000,
    currentAssetsYen: 4000000,
    basicLivingMonthlyYen: 160000,
    pensionMonthly65Yen: 150000,
    retirementLivingMonthlyYen: 200000,
    activeReturnPct: 5.0,
    retirementReturnPct: 3.0,
    inflationPct: 0,
  });

  const loanPlan = simulateLifePlan({
    currentAge: 40,
    familyPreset: 'spouse_child',
    annualIncomeYen: 8000000,
    housingMode: 'mortgage',
    mortgagePrincipalYen: 40000000,
    mortgageYears: 35,
    mortgageRatePct: 0.6,
    mortgageCategory: 'new_zeh',
    nisaMonthlyYen: 40000,
    idecoMonthlyYen: 23000,
    currentAssetsYen: 6000000,
    basicLivingMonthlyYen: 220000,
    pensionMonthly65Yen: 160000,
    retirementLivingMonthlyYen: 240000,
    activeReturnPct: 5.0,
    retirementReturnPct: 3.0,
    inflationPct: 0,
  });

  assert.equal(rentPlan.timeline[0].age, 35);
  assert.equal(rentPlan.timeline[rentPlan.timeline.length - 1].age, 100);
  assert.equal(rentPlan.timeline.every((p) => p.loanBalanceYen === 0), true);

  assert.equal(loanPlan.timeline[0].age, 40);
  assert.equal(loanPlan.timeline[loanPlan.timeline.length - 1].age, 100);
  assert.ok(loanPlan.loanBalanceAt65Yen > 0);
  assert.equal(loanPlan.timeline[loanPlan.timeline.length - 1].loanBalanceYen, 0);

  for (let i = 1; i < loanPlan.timeline.length; i++) {
    assert.equal(loanPlan.timeline[i].age, loanPlan.timeline[i - 1].age + 1);
    assert.ok(Number.isFinite(loanPlan.timeline[i].netWorthYen));
    assert.equal(
      loanPlan.timeline[i].netWorthYen,
      loanPlan.timeline[i].financialAssetsYen - loanPlan.timeline[i].loanBalanceYen
    );
  }
});

test('現役期65歳到達資産が老後期スタート資産へ途切れなく接続される', () => {
  const plan = simulateLifePlan({
    currentAge: 40,
    familyPreset: 'spouse',
    annualIncomeYen: 7000000,
    housingMode: 'rent',
    monthlyRentYen: 120000,
    nisaMonthlyYen: 50000,
    idecoMonthlyYen: 23000,
    currentAssetsYen: 5000000,
    basicLivingMonthlyYen: 200000,
    pensionMonthly65Yen: 160000,
    retirementLivingMonthlyYen: 220000,
    activeReturnPct: 5.0,
    retirementReturnPct: 3.0,
    inflationPct: 1,
  });

  assert.equal(plan.retirement.initialAssetsYen, plan.assetsAt65NetYen);
  const pt65 = plan.timeline.find((p) => p.age === 65);
  assert.ok(pt65);
  assert.equal(pt65.financialAssetsYen, plan.assetsAt65NetYen);
  assert.equal(pt65.phase, 'retirement');
  assert.ok(plan.assetsAt65NetYen > plan.currentAssetsYen);
});

test('優先アクションTOP3：赤字家計・iDeCo未活用・ローン逆ザヤ・老後枯渇を自動検出', () => {
  const risky = simulateLifePlan({
    currentAge: 42,
    familyPreset: 'spouse_child',
    annualIncomeYen: 5000000,
    housingMode: 'mortgage',
    mortgagePrincipalYen: 45000000,
    mortgageYears: 35,
    mortgageRatePct: 0.6,
    mortgageCategory: 'new_zeh',
    nisaMonthlyYen: 10000,
    idecoMonthlyYen: 0,
    currentAssetsYen: 1000000,
    basicLivingMonthlyYen: 280000,
    pensionMonthly65Yen: 120000,
    retirementLivingMonthlyYen: 260000,
    activeReturnPct: 3.0,
    retirementReturnPct: 2.0,
    inflationPct: 1,
  });

  assert.ok(risky.monthlyFreeCashflowYen < 0);
  assert.ok(risky.retirement.patternA.depletionAge !== null);
  assert.equal(risky.isMortgageReverseSpread, true);
  assert.ok(risky.priorityActions.length === 3);

  const ids = risky.priorityActions.map((a) => a.id);
  assert.ok(ids.includes('cashflow_deficit'));
  assert.ok(ids.includes('retirement_depletion'));
  assert.ok(ids.includes('ideco_unused'));
  assert.equal(risky.grade, 'C');

  // 収支黒字・iDeCo活用時は逆ザヤアクションが上位に表示される
  const reverseSpreadCase = simulateLifePlan({
    currentAge: 40,
    familyPreset: 'spouse_child',
    annualIncomeYen: 9000000,
    housingMode: 'mortgage',
    mortgagePrincipalYen: 40000000,
    mortgageYears: 35,
    mortgageRatePct: 0.6,
    mortgageCategory: 'new_zeh',
    nisaMonthlyYen: 50000,
    idecoMonthlyYen: 23000,
    currentAssetsYen: 10000000,
    basicLivingMonthlyYen: 200000,
    pensionMonthly65Yen: 170000,
    retirementLivingMonthlyYen: 220000,
    activeReturnPct: 5.0,
    retirementReturnPct: 3.0,
    inflationPct: 0,
  });
  assert.ok(reverseSpreadCase.priorityActions.some((a) => a.id === 'mortgage_reverse_spread'));
});

test('エッジケース：64歳/65歳/70歳・年収0円・ローンなし・極端な入力', () => {
  const age64 = simulateLifePlan({ currentAge: 64, annualIncomeYen: 6000000, currentAssetsYen: 20000000 });
  assert.equal(age64.workingYears, 1);
  assert.equal(age64.timeline[0].age, 64);
  assert.ok(age64.timeline.some((p) => p.age === 65));

  const age65 = simulateLifePlan({ currentAge: 65, annualIncomeYen: 0, currentAssetsYen: 25000000, housingMode: 'rent' });
  assert.equal(age65.workingYears, 0);
  assert.equal(age65.timeline[0].age, 65);
  assert.equal(age65.timeline[age65.timeline.length - 1].age, 100);
  assert.ok(Number.isFinite(age65.score));

  const age70 = simulateLifePlan({ currentAge: 70, annualIncomeYen: 0, currentAssetsYen: 15000000, housingMode: 'rent' });
  assert.equal(age70.timeline[0].age, 70);
  assert.equal(age70.timeline[age70.timeline.length - 1].age, 100);

  const extreme = simulateLifePlan({
    currentAge: 25,
    annualIncomeYen: 0,
    housingMode: 'mortgage',
    mortgagePrincipalYen: 200000000,
    mortgageYears: 50,
    mortgageRatePct: 2.5,
    mortgageCategory: 'none',
    nisaMonthlyYen: 0,
    idecoMonthlyYen: 0,
    currentAssetsYen: 0,
    basicLivingMonthlyYen: 300000,
    pensionMonthly65Yen: 0,
    retirementLivingMonthlyYen: 300000,
  });
  assert.ok(extreme.timeline.every((p) => Number.isFinite(p.financialAssetsYen) && Number.isFinite(p.netWorthYen)));
  assert.ok(Number.isFinite(extreme.assetsAt65NetYen));
});
