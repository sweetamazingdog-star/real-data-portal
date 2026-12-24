import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calcTakehomeEmploymentDeduction,
  calcTakehomeBasicDeduction,
  calcTakehomeSpouseDeduction,
  calcIncomeAdjustmentDeduction,
  calcSocialInsurance2026,
  calculateTakehome,
  buildTakehomeQuickTable,
  buildIncomePageData,
  QUICK_TABLE_INCOMES_MAN,
} from '../src/lib/calc-takehome-core.mjs';

test('calculateTakehome produces accurate balanced totals across 300-1500 man incomes', () => {
  const incomes = [300, 500, 600, 800, 1000, 1500];
  let prevTakeHome = 0;
  let prevFurusato = 0;

  for (const man of incomes) {
    const res = calculateTakehome({
      annualIncomeYen: man * 10000,
      ageGroup: 'under_40',
      hasSpouseDeduction: false,
      idecoMonthlyYen: 0,
    });

    assert.equal(
      res.takeHomeAnnualYen + res.socialInsurance.totalYen + res.incomeTaxYen + res.residentTaxYen,
      res.annualIncomeYen
    );
    assert.ok(res.takeHomeRatePct > 60 && res.takeHomeRatePct < 90, `unexpected rate for ${man}万: ${res.takeHomeRatePct}`);
    assert.ok(res.takeHomeAnnualYen > prevTakeHome);
    assert.ok(res.furusatoLimitYen > prevFurusato);
    assert.equal(res.socialInsurance.nursingYen, 0);
    assert.equal(res.basicDeductionRtYen, 430000);
    prevTakeHome = res.takeHomeAnnualYen;
    prevFurusato = res.furusatoLimitYen;
  }
});

test('2026 Dec reform basic deduction enforces exact 489万 / 655万 / 2,500万 thresholds and separates RT', () => {
  assert.deepEqual(calcTakehomeBasicDeduction(4890000), { incomeTaxYen: 1040000, residentTaxYen: 430000 });
  assert.deepEqual(calcTakehomeBasicDeduction(4890001), { incomeTaxYen: 670000, residentTaxYen: 430000 });
  assert.deepEqual(calcTakehomeBasicDeduction(6550000), { incomeTaxYen: 670000, residentTaxYen: 430000 });
  assert.deepEqual(calcTakehomeBasicDeduction(6550001), { incomeTaxYen: 620000, residentTaxYen: 430000 });
  assert.deepEqual(calcTakehomeBasicDeduction(23500000), { incomeTaxYen: 620000, residentTaxYen: 430000 });
  assert.deepEqual(calcTakehomeBasicDeduction(24000000), { incomeTaxYen: 480000, residentTaxYen: 430000 });
  assert.deepEqual(calcTakehomeBasicDeduction(24500000), { incomeTaxYen: 320000, residentTaxYen: 290000 });
  assert.deepEqual(calcTakehomeBasicDeduction(25000000), { incomeTaxYen: 160000, residentTaxYen: 150000 });
  assert.deepEqual(calcTakehomeBasicDeduction(25000001), { incomeTaxYen: 0, residentTaxYen: 0 });

  // 給与所得控除（令和8年改正・最低74万円・収入額上限・上限195万円）
  assert.equal(calcTakehomeEmploymentDeduction(500000), 500000);
  assert.equal(calcTakehomeEmploymentDeduction(1900000), 740000);
  assert.equal(calcTakehomeEmploymentDeduction(2200000), 740000);
  assert.equal(calcTakehomeEmploymentDeduction(5000000), 1440000);
  assert.equal(calcTakehomeEmploymentDeduction(10000000), 1950000);
});

test('nursing care insurance activates only for age 40-64', () => {
  const u40 = calcSocialInsurance2026({ annualIncomeYen: 6000000, ageGroup: 'under_40' });
  const mid = calcSocialInsurance2026({ annualIncomeYen: 6000000, ageGroup: '40_64' });
  const s65 = calcSocialInsurance2026({ annualIncomeYen: 6000000, ageGroup: '65_plus' });

  assert.equal(u40.nursingYen, 0);
  assert.equal(s65.nursingYen, 0);
  assert.ok(mid.nursingYen > 0);
  assert.equal(mid.totalYen - u40.totalYen, mid.nursingYen);
});

test('iDeCo 23,000/mo lowers IT/RT and furusato limit while yielding positive net combined benefit', () => {
  const off = calculateTakehome({ annualIncomeYen: 6000000, ageGroup: 'under_40', idecoMonthlyYen: 0 });
  const on = calculateTakehome({ annualIncomeYen: 6000000, ageGroup: 'under_40', idecoMonthlyYen: 23000 });

  assert.equal(off.idecoComparison.isGuidePreview, true);
  assert.equal(off.idecoComparison.comparedIdecoMonthlyYen, 23000);
  assert.equal(on.idecoComparison.isGuidePreview, false);

  assert.ok(on.incomeTaxYen < off.incomeTaxYen);
  assert.ok(on.residentTaxYen < off.residentTaxYen);
  assert.ok(on.furusatoLimitYen <= off.furusatoLimitYen);
  assert.equal(on.idecoComparison.idecoTaxSavingAnnualYen, (off.incomeTaxYen - on.incomeTaxYen) + (off.residentTaxYen - on.residentTaxYen));
  assert.equal(on.idecoComparison.furusatoLimitDropYen, off.furusatoLimitYen - on.furusatoLimitYen);
  assert.ok(on.idecoComparison.netCombinedBenefitYen > 0);
});

test('edge cases (0 yen, negative clamp, extreme 500M income, spouse tapering, bonus, loan credit, income adjustment)', () => {
  const zero = calculateTakehome({ annualIncomeYen: 0, idecoMonthlyYen: -5000 });
  assert.equal(zero.takeHomeAnnualYen, 0);
  assert.equal(zero.furusatoLimitYen, 0);
  assert.equal(zero.socialInsurance.totalYen, 0);
  assert.equal(zero.idecoMonthlyYen, 0);

  const neg = calculateTakehome({ annualIncomeYen: -1000000 });
  assert.equal(neg.annualIncomeYen, 0);
  assert.equal(neg.takeHomeAnnualYen, 0);

  const huge = calculateTakehome({ annualIncomeYen: 500000000, ageGroup: '40_64', idecoMonthlyYen: 100000 });
  assert.ok(Number.isFinite(huge.takeHomeAnnualYen) && huge.takeHomeAnnualYen > 0);
  assert.equal(huge.idecoMonthlyYen, 75000);
  assert.equal(huge.idecoCapExceeded, true);

  assert.deepEqual(calcTakehomeSpouseDeduction(9000000, true), { incomeTaxYen: 380000, residentTaxYen: 330000 });
  assert.deepEqual(calcTakehomeSpouseDeduction(9500000, true), { incomeTaxYen: 260000, residentTaxYen: 220000 });
  assert.deepEqual(calcTakehomeSpouseDeduction(10000000, true), { incomeTaxYen: 130000, residentTaxYen: 110000 });
  assert.deepEqual(calcTakehomeSpouseDeduction(10000001, true), { incomeTaxYen: 0, residentTaxYen: 0 });

  assert.equal(calcIncomeAdjustmentDeduction(8500000, true), 0);
  assert.equal(calcIncomeAdjustmentDeduction(9500000, true), 100000);
  assert.equal(calcIncomeAdjustmentDeduction(12000000, true), 150000);
  assert.equal(calcIncomeAdjustmentDeduction(12000000, false), 0);

  const withBonus = calculateTakehome({ annualIncomeYen: 8000000, bonusMonths: 4, hasSpouseDeduction: true, depGeneral: 1, housingLoanCreditYen: 200000 });
  assert.ok(withBonus.bonusTakeHomeTotalYen > 0);
  assert.ok(withBonus.appliedHousingLoanItYen > 0);

  const qt = buildTakehomeQuickTable({ ageGroup: '40_64' });
  assert.deepEqual(qt.map((r) => r.incomeMan), QUICK_TABLE_INCOMES_MAN);
  assert.equal(qt.length, 13);
});

test('buildIncomePageData generates consistent data, boundaries, FAQs, and links for all 13 incomes', () => {
  const forbidden = [
    '買ってはいけない',
    '必ず儲かる',
    '絶対に得',
    '必ず得する',
    '悪質な商品',
    '危険な商品',
    '今すぐ売れ',
    '今すぐ買え',
    'おすすめ銘柄',
    'Tool #',
    'ツール#',
  ];

  assert.equal(QUICK_TABLE_INCOMES_MAN.length, 13);

  QUICK_TABLE_INCOMES_MAN.forEach((man, idx) => {
    const data = buildIncomePageData(man);
    assert.equal(data.incomeMan, man);
    assert.equal(data.base.annualIncomeYen, man * 10000);
    assert.equal(
      data.base.takeHomeAnnualYen +
        data.base.socialInsurance.totalYen +
        data.base.incomeTaxYen +
        data.base.residentTaxYen,
      data.base.annualIncomeYen
    );

    // Basic deduction thresholds (2026 Dec reform)
    if (man <= 600) {
      assert.equal(data.base.basicDeductionItYen, 1040000, `expected 104万 basic deduction for ${man}万`);
    } else if (man <= 800) {
      assert.equal(data.base.basicDeductionItYen, 670000, `expected 67万 basic deduction for ${man}万`);
    } else {
      assert.equal(data.base.basicDeductionItYen, 620000, `expected 62万 basic deduction for ${man}万`);
    }
    assert.equal(data.base.basicDeductionRtYen, 430000);

    // 3 comparison patterns
    assert.equal(data.familyComparison.length, 4);
    assert.equal(data.familyComparison[0].id, 'single');
    assert.equal(data.familyComparison[0].diffFromSingleYen, 0);

    assert.ok(data.ageComparison.nursingDiffAnnualYen > 0);
    assert.ok(data.ageComparison.takeHomeDiffAnnualYen < 0);

    assert.equal(data.idecoComparisonRows.rows.length, 2);
    assert.ok(data.idecoComparisonRows.totalTaxSavingYen > 0);
    assert.ok(data.idecoComparisonRows.netCombinedBenefitYen > 0);

    // Band analysis & FAQs
    assert.ok(data.bandAnalysis.points.length >= 4);
    assert.equal(data.faqs.length, 4);
    const qs = data.faqs.map((f) => f.q);
    assert.equal(new Set(qs).size, 4);
    for (const f of data.faqs) {
      assert.ok(f.q.trim().length > 0 && f.a.trim().length > 0);
      assert.ok(f.q.includes(data.amountLabel));
    }

    const joined = JSON.stringify({ bandAnalysis: data.bandAnalysis, faqs: data.faqs });
    for (const bad of forbidden) {
      assert.equal(joined.includes(bad), false, `forbidden phrase "${bad}" found for ${man}万`);
    }

    // Prev / Next linkage
    assert.equal(data.prevIncomeMan, idx === 0 ? null : QUICK_TABLE_INCOMES_MAN[idx - 1]);
    assert.equal(
      data.nextIncomeMan,
      idx === QUICK_TABLE_INCOMES_MAN.length - 1 ? null : QUICK_TABLE_INCOMES_MAN[idx + 1]
    );
  });
});
