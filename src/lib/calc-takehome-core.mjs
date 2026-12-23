import {
  taxRules,
  calcIncomeTax,
  formatMan,
  formatYen,
} from './calc-disposable-core.mjs';

export { taxRules, formatMan, formatYen };

export const TAKEHOME_RULES = taxRules.takehome_2026;
export const IDECO_CHIPS_YEN = TAKEHOME_RULES.ideco_chips_yen;
export const QUICK_TABLE_INCOMES_MAN = [
  300, 400, 500, 600, 700, 800, 900, 1000, 1100, 1200, 1300, 1400, 1500,
];

export const AGE_GROUPS = [
  { id: 'under_40', label: '40歳未満', hasNursing: false },
  { id: '40_64', label: '40〜64歳（介護保険あり）', hasNursing: true },
  { id: '65_plus', label: '65歳以上', hasNursing: false },
];

export const FAMILY_PRESETS = {
  single: {
    id: 'single',
    label: '独身',
    hasSpouseDeduction: false,
    depGeneral: 0,
    depSpecific: 0,
    hasChildUnder23: false,
  },
  dual_income: {
    id: 'dual_income',
    label: '共働き（配偶者控除なし）',
    hasSpouseDeduction: false,
    depGeneral: 0,
    depSpecific: 0,
    hasChildUnder23: false,
  },
  spouse: {
    id: 'spouse',
    label: '配偶者控除あり',
    hasSpouseDeduction: true,
    depGeneral: 0,
    depSpecific: 0,
    hasChildUnder23: false,
  },
  spouse_child: {
    id: 'spouse_child',
    label: '配偶者＋子（扶養あり）',
    hasSpouseDeduction: true,
    depGeneral: 1,
    depSpecific: 0,
    hasChildUnder23: true,
  },
};

export const TAKEHOME_DEFAULTS = {
  annualIncomeMan: 500,
  ageGroup: 'under_40',
  familyPreset: 'single',
  idecoMonthlyYen: 0,
  bonusMonths: 0,
  lifeInsuranceDeductionYen: 0,
  housingLoanCreditYen: 0,
  depGeneral: 0,
  depSpecific: 0,
  specificRelativeSpecialItYen: 0,
};

const MAX_IDECO_MONTHLY_2027 = taxRules.ideco.monthly_caps_2027.category1.monthly_yen;

function clamp(v, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function getSpecificRelativeRtDeduction(itYen) {
  const val = Math.max(0, Math.round(Number(itYen) || 0));
  if (val <= 0) return 0;
  // 所得税の特定親族特別控除（令和8年創設）に対応する住民税目安
  if (val >= 630000) return 450000;
  if (val >= 450000) return 380000;
  if (val >= 260000) return 260000;
  if (val >= 110000) return 110000;
  return Math.min(450000, Math.round(val * 0.72));
}

/**
 * 令和8年（2026年）12月1日施行 給与所得控除
 * @param {number} grossYen
 * @returns {number}
 */
export function calcTakehomeEmploymentDeduction(grossYen) {
  const gross = Math.max(0, Math.round(Number(grossYen) || 0));
  if (gross <= 0) return 0;
  const table = TAKEHOME_RULES.employment_income_deduction;
  for (const row of table) {
    if (gross <= row.max) {
      if (row.type === 'fixed_capped') return Math.min(gross, row.value);
      if (row.type === 'rate_plus_min') {
        return Math.min(gross, Math.max(row.min, Math.round(gross * row.rate + row.offset)));
      }
      if (row.type === 'rate_plus') return Math.round(gross * row.rate + row.offset);
      return row.value;
    }
  }
  return table[table.length - 1].value;
}

/**
 * 合計所得金額別の基礎控除（所得税7段階・住民税4段階を厳密分離）
 * @param {number} totalIncomeYen
 */
export function calcTakehomeBasicDeduction(totalIncomeYen) {
  const income = Math.max(0, Math.round(Number(totalIncomeYen) || 0));
  let incomeTaxYen = 0;
  for (const b of TAKEHOME_RULES.basic_deduction_income_tax) {
    if (income <= b.max) {
      incomeTaxYen = b.value;
      break;
    }
  }
  let residentTaxYen = 0;
  for (const b of TAKEHOME_RULES.basic_deduction_resident_tax) {
    if (income <= b.max) {
      residentTaxYen = b.value;
      break;
    }
  }
  return { incomeTaxYen, residentTaxYen };
}

/**
 * 配偶者控除（納税者合計所得900万/950万/1,000万円超の逓減反映）
 * @param {number} totalIncomeYen
 * @param {boolean} hasSpouseDeduction
 */
export function calcTakehomeSpouseDeduction(totalIncomeYen, hasSpouseDeduction) {
  if (!hasSpouseDeduction) return { incomeTaxYen: 0, residentTaxYen: 0 };
  const income = Math.max(0, Math.round(Number(totalIncomeYen) || 0));
  for (const b of TAKEHOME_RULES.spouse_deduction_brackets) {
    if (income <= b.max) {
      return { incomeTaxYen: b.it, residentTaxYen: b.rt };
    }
  }
  return { incomeTaxYen: 0, residentTaxYen: 0 };
}

/**
 * 所得金額調整控除（給与収入850万円超かつ23歳未満扶養親族あり等）
 * @param {number} grossYen
 * @param {boolean} eligible
 */
export function calcIncomeAdjustmentDeduction(grossYen, eligible) {
  const adj = TAKEHOME_RULES.income_adjustment_deduction;
  const gross = Math.max(0, Math.round(Number(grossYen) || 0));
  if (!eligible || gross <= adj.threshold_yen) return 0;
  const excess = Math.min(gross - adj.threshold_yen, adj.max_excess_yen);
  return Math.min(adj.max_yen, Math.round(excess * adj.rate));
}

/**
 * 社会保険料（会社員・協会けんぽ東京都目安・賞与上限・介護保険年齢判定）
 * @param {{ annualIncomeYen?: number, ageGroup?: string, bonusMonths?: number }} params
 */
export function calcSocialInsurance2026(params = {}) {
  const gross = Math.max(0, Math.round(Number(params.annualIncomeYen ?? 0) || 0));
  if (gross <= 0) {
    return {
      healthYen: 0,
      nursingYen: 0,
      pensionYen: 0,
      employmentYen: 0,
      totalYen: 0,
    };
  }
  const si = TAKEHOME_RULES.social_insurance_tokyo_2026;
  const ageGroup = params.ageGroup === '40_64' || params.ageGroup === '65_plus' ? params.ageGroup : 'under_40';
  const bonusMonths = clamp(Number(params.bonusMonths ?? 0) || 0, 0, 8);
  const hasNursing = ageGroup === '40_64';

  const monthlySalary = gross / (12 + bonusMonths);
  const annualBonus = monthlySalary * bonusMonths;

  const healthMonthlyBase = Math.min(monthlySalary, si.health_monthly_cap_yen);
  const healthBonusBase = Math.min(annualBonus, si.health_bonus_annual_cap_yen);
  const healthBaseAnnual = healthMonthlyBase * 12 + healthBonusBase;
  const healthYen = Math.round(healthBaseAnnual * si.health_rate);
  const nursingYen = hasNursing ? Math.round(healthBaseAnnual * si.nursing_rate) : 0;

  const pensionMonthlyBase = Math.min(monthlySalary, si.pension_monthly_cap_yen);
  const bonusPayouts = bonusMonths > 0 ? si.pension_bonus_payouts_per_year : 0;
  const pensionBonusBase =
    bonusPayouts > 0
      ? Math.min(annualBonus / bonusPayouts, si.pension_bonus_per_payout_cap_yen) * bonusPayouts
      : 0;
  const pensionBaseAnnual = pensionMonthlyBase * 12 + pensionBonusBase;
  const pensionYen = Math.round(pensionBaseAnnual * si.pension_rate);

  const employmentYen = Math.round(gross * si.employment_rate);
  const totalYen = healthYen + nursingYen + pensionYen + employmentYen;

  return {
    healthYen,
    nursingYen,
    pensionYen,
    employmentYen,
    totalYen,
  };
}

/**
 * 所得税の限界税率（復興特別所得税抜き・速算表）
 * @param {number} taxableItYen
 * @returns {number}
 */
export function getMarginalIncomeTaxRate(taxableItYen) {
  const taxable = Math.max(0, Math.round(Number(taxableItYen) || 0));
  if (taxable <= 0) return 0;
  for (const b of taxRules.income_tax_brackets) {
    if (taxable <= b.max) return b.rate;
  }
  return taxRules.income_tax_brackets[taxRules.income_tax_brackets.length - 1].rate;
}

/**
 * 令和8年12月施行基準：手取り・社会保険・税・ふるさと納税上限のコア計算
 */
export function calculateTakehomeCore(input = {}) {
  const gross = Math.max(0, Math.round(Number(input.annualIncomeYen ?? 0) || 0));
  const ageGroup = input.ageGroup === '40_64' || input.ageGroup === '65_plus' ? input.ageGroup : 'under_40';
  const bonusMonths = clamp(Number(input.bonusMonths ?? 0) || 0, 0, 8);
  const hasSpouseDeduction = Boolean(input.hasSpouseDeduction);
  const depGeneral = Math.max(0, Math.round(Number(input.depGeneral ?? 0) || 0));
  const depSpecific = Math.max(0, Math.round(Number(input.depSpecific ?? 0) || 0));
  const hasChildUnder23 = Boolean(input.hasChildUnder23) || depGeneral > 0 || depSpecific > 0;
  const specificRelativeItYen = clamp(
    Math.round(Number(input.specificRelativeSpecialItYen ?? 0) || 0),
    0,
    TAKEHOME_RULES.dependent_deduction.specific_relative_special_2026.max_it
  );
  const specificRelativeRtYen = getSpecificRelativeRtDeduction(specificRelativeItYen);
  const lifeInsItYen = clamp(Math.round(Number(input.lifeInsuranceDeductionYen ?? 0) || 0), 0, 120000);
  const lifeInsRtYen = Math.min(70000, Math.round(lifeInsItYen * 0.7));
  const housingLoanCreditYen = Math.max(0, Math.round(Number(input.housingLoanCreditYen ?? 0) || 0));

  const idecoRequestedYen = Math.max(0, Math.round(Number(input.idecoMonthlyYen ?? 0) || 0));
  const idecoMonthlyYen = Math.min(idecoRequestedYen, MAX_IDECO_MONTHLY_2027);
  const idecoAnnualYen = idecoMonthlyYen * 12;

  const socialInsurance = calcSocialInsurance2026({ annualIncomeYen: gross, ageGroup, bonusMonths });

  const employmentDeductionYen = calcTakehomeEmploymentDeduction(gross);
  const incomeAdjustmentDeductionYen = calcIncomeAdjustmentDeduction(gross, hasChildUnder23);
  const totalIncomeYen = Math.max(0, gross - employmentDeductionYen - incomeAdjustmentDeductionYen);

  const basic = calcTakehomeBasicDeduction(totalIncomeYen);
  const spouse = calcTakehomeSpouseDeduction(totalIncomeYen, hasSpouseDeduction);
  const depItYen =
    depGeneral * TAKEHOME_RULES.dependent_deduction.general.it +
    depSpecific * TAKEHOME_RULES.dependent_deduction.specific_19_22.it +
    specificRelativeItYen;
  const depRtYen =
    depGeneral * TAKEHOME_RULES.dependent_deduction.general.rt +
    depSpecific * TAKEHOME_RULES.dependent_deduction.specific_19_22.rt +
    specificRelativeRtYen;

  // 課税所得（1,000円未満切捨て）
  const rawTaxableIt =
    totalIncomeYen -
    socialInsurance.totalYen -
    idecoAnnualYen -
    lifeInsItYen -
    basic.incomeTaxYen -
    spouse.incomeTaxYen -
    depItYen;
  const taxableIncomeItYen = Math.max(0, Math.floor(rawTaxableIt / 1000) * 1000);

  const rawTaxableRt =
    totalIncomeYen -
    socialInsurance.totalYen -
    idecoAnnualYen -
    lifeInsRtYen -
    basic.residentTaxYen -
    spouse.residentTaxYen -
    depRtYen;
  const taxableIncomeRtYen = Math.max(0, Math.floor(rawTaxableRt / 1000) * 1000);

  // 所得税（復興特別所得税2.1%込み − 住宅ローン控除）
  const incomeTaxBeforeCreditYen = calcIncomeTax(taxableIncomeItYen);
  const appliedHousingLoanItYen = Math.min(incomeTaxBeforeCreditYen, housingLoanCreditYen);
  const incomeTaxYen = Math.max(0, incomeTaxBeforeCreditYen - appliedHousingLoanItYen);

  // 住民税（所得割10% − 調整控除簡易 − 住宅ローン控除の住民税繰越上限97,500円 ＋ 均等割5,000円）
  const rtRules = TAKEHOME_RULES.resident_tax;
  const isRtNonTaxable = totalIncomeYen <= rtRules.non_taxable_income_floor_yen || gross === 0;
  let residentTaxIncomeLevyBeforeCredit = 0;
  let residentTaxIncomeLevyYen = 0;
  let residentTaxFlatYen = 0;
  let appliedHousingLoanRtYen = 0;
  let adjustmentCreditYen = 0;

  if (!isRtNonTaxable && taxableIncomeRtYen > 0) {
    residentTaxIncomeLevyBeforeCredit = Math.floor(taxableIncomeRtYen * rtRules.rate);
    // 調整控除（簡易反映：所得税と住民税の人的控除差ベース）
    const personDiff =
      rtRules.adjustment_basic_diff_yen +
      (hasSpouseDeduction ? 50000 : 0) +
      depGeneral * 50000 +
      depSpecific * 180000;
    adjustmentCreditYen =
      taxableIncomeRtYen <= 2000000
        ? Math.round(Math.min(personDiff, taxableIncomeRtYen) * rtRules.adjustment_credit_rate)
        : Math.round(Math.max(50000, personDiff - (taxableIncomeRtYen - 2000000)) * rtRules.adjustment_credit_rate);
    adjustmentCreditYen = Math.min(adjustmentCreditYen, residentTaxIncomeLevyBeforeCredit);

    const remainingLoanCredit = Math.max(0, housingLoanCreditYen - appliedHousingLoanItYen);
    const rtLoanCap = Math.min(
      rtRules.housing_loan_rt_cap_yen,
      Math.round(taxableIncomeItYen * rtRules.housing_loan_rt_rate)
    );
    appliedHousingLoanRtYen = Math.min(remainingLoanCredit, Math.max(0, rtLoanCap));

    residentTaxIncomeLevyYen = Math.max(
      0,
      residentTaxIncomeLevyBeforeCredit - adjustmentCreditYen - appliedHousingLoanRtYen
    );
    residentTaxFlatYen = rtRules.flat_yen;
  }

  const residentTaxYen = residentTaxIncomeLevyYen + residentTaxFlatYen;
  const totalTaxYen = incomeTaxYen + residentTaxYen;
  const totalDeductionYen = socialInsurance.totalYen + totalTaxYen;
  const takeHomeAnnualYen = Math.max(0, gross - totalDeductionYen);
  const takeHomeMonthlyYen = Math.round(takeHomeAnnualYen / 12);
  const monthlySalaryExBonusYen = Math.round(takeHomeAnnualYen / (12 + bonusMonths));
  const bonusTakeHomeTotalYen = Math.max(0, takeHomeAnnualYen - monthlySalaryExBonusYen * 12);
  const takeHomeRatePct = gross > 0 ? Math.round((takeHomeAnnualYen / gross) * 1000) / 10 : 0;

  // ふるさと納税 自己負担2,000円上限目安（1,000円未満切捨て）
  const fRule = TAKEHOME_RULES.furusato;
  const marginalItRate = getMarginalIncomeTaxRate(taxableIncomeItYen);
  let furusatoLimitYen = 0;
  if (residentTaxIncomeLevyYen > 0) {
    const denom = fRule.special_base_ratio - marginalItRate * (1 + taxRules.reconstruction_surtax_rate);
    if (denom > 0) {
      const rawLimit = (residentTaxIncomeLevyYen * fRule.resident_tax_ratio) / denom + fRule.self_burden_yen;
      furusatoLimitYen = Math.max(0, Math.floor(rawLimit / fRule.rounding_unit_yen) * fRule.rounding_unit_yen);
    }
  }

  return {
    annualIncomeYen: gross,
    ageGroup,
    bonusMonths,
    idecoMonthlyYen,
    idecoRequestedYen,
    idecoCapExceeded: idecoRequestedYen > MAX_IDECO_MONTHLY_2027,
    idecoAnnualYen,
    employmentDeductionYen,
    incomeAdjustmentDeductionYen,
    totalIncomeYen,
    basicDeductionItYen: basic.incomeTaxYen,
    basicDeductionRtYen: basic.residentTaxYen,
    spouseDeductionItYen: spouse.incomeTaxYen,
    spouseDeductionRtYen: spouse.residentTaxYen,
    dependentDeductionItYen: depItYen,
    dependentDeductionRtYen: depRtYen,
    taxableIncomeItYen,
    taxableIncomeRtYen,
    marginalIncomeTaxRate: marginalItRate,
    socialInsurance,
    incomeTaxYen,
    residentTaxIncomeLevyYen,
    residentTaxFlatYen,
    adjustmentCreditYen,
    residentTaxYen,
    appliedHousingLoanItYen,
    appliedHousingLoanRtYen,
    totalTaxYen,
    totalDeductionYen,
    takeHomeAnnualYen,
    takeHomeMonthlyYen,
    monthlySalaryExBonusYen,
    bonusTakeHomeTotalYen,
    takeHomeRatePct,
    furusatoLimitYen,
  };
}

/**
 * 完全計算（iDeCo × ふるさと納税 同時最適化の比較結果を含む）
 */
export function calculateTakehome(input = {}) {
  const current = calculateTakehomeCore(input);
  const isGuidePreview = current.idecoMonthlyYen === 0;
  const comparedMonthlyYen = isGuidePreview ? 23000 : current.idecoMonthlyYen;

  const baseNoIdeco = isGuidePreview
    ? current
    : calculateTakehomeCore({ ...input, idecoMonthlyYen: 0 });
  const withIdeco = isGuidePreview
    ? calculateTakehomeCore({ ...input, idecoMonthlyYen: comparedMonthlyYen })
    : current;

  const idecoIncomeTaxSavingYen = Math.max(0, baseNoIdeco.incomeTaxYen - withIdeco.incomeTaxYen);
  const idecoResidentTaxSavingYen = Math.max(0, baseNoIdeco.residentTaxYen - withIdeco.residentTaxYen);
  const idecoTaxSavingAnnualYen = idecoIncomeTaxSavingYen + idecoResidentTaxSavingYen;

  const furusatoLimitBeforeYen = baseNoIdeco.furusatoLimitYen;
  const furusatoLimitAfterYen = withIdeco.furusatoLimitYen;
  const furusatoLimitDropYen = Math.max(0, furusatoLimitBeforeYen - furusatoLimitAfterYen);
  const furusatoGiftImpactYen = Math.round(furusatoLimitDropYen * TAKEHOME_RULES.furusato.gift_return_rate);
  const netCombinedBenefitYen = idecoTaxSavingAnnualYen - furusatoGiftImpactYen;

  return {
    ...current,
    idecoComparison: {
      isGuidePreview,
      comparedIdecoMonthlyYen: comparedMonthlyYen,
      comparedIdecoAnnualYen: comparedMonthlyYen * 12,
      idecoIncomeTaxSavingYen,
      idecoResidentTaxSavingYen,
      idecoTaxSavingAnnualYen,
      furusatoLimitBeforeYen,
      furusatoLimitAfterYen,
      furusatoLimitDropYen,
      furusatoGiftImpactYen,
      netCombinedBenefitYen,
    },
  };
}

/**
 * 年収300万〜1,500万円（100万円刻み）の手取り＆ふるさと納税早見表データを生成
 */
export function buildTakehomeQuickTable(baseInput = {}) {
  return QUICK_TABLE_INCOMES_MAN.map((incomeMan) => {
    const res = calculateTakehomeCore({
      ...baseInput,
      annualIncomeYen: incomeMan * 10000,
    });
    return {
      incomeMan,
      incomeYen: res.annualIncomeYen,
      takeHomeAnnualYen: res.takeHomeAnnualYen,
      takeHomeMonthlyYen: res.takeHomeMonthlyYen,
      takeHomeRatePct: res.takeHomeRatePct,
      socialInsuranceYen: res.socialInsurance.totalYen,
      totalTaxYen: res.totalTaxYen,
      furusatoLimitYen: res.furusatoLimitYen,
    };
  });
}
