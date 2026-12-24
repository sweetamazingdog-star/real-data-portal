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

function buildBandAnalysis(incomeMan, base, age40, idecoOn) {
  const amountLabel = incomeMan.toLocaleString('ja-JP');
  const basicItMan = Math.round(base.basicDeductionItYen / 10000);
  const empDedMan = Math.round(base.employmentDeductionYen / 10000);
  const totalIncomeMan = Math.round(base.totalIncomeYen / 10000);
  const marginalPct = Math.round(base.marginalIncomeTaxRate * 100);
  const siRatePct = base.annualIncomeYen > 0 ? ((base.socialInsurance.totalYen / base.annualIncomeYen) * 100).toFixed(1) : '0.0';
  const taxRatePct = base.annualIncomeYen > 0 ? ((base.totalTaxYen / base.annualIncomeYen) * 100).toFixed(1) : '0.0';
  const idecoNetYen = Math.max(0, idecoOn.idecoComparison.netCombinedBenefitYen);
  const idecoSaveYen = idecoOn.idecoComparison.idecoTaxSavingAnnualYen;
  const idecoRatioPct = idecoOn.idecoAnnualYen > 0 ? ((idecoSaveYen / idecoOn.idecoAnnualYen) * 100).toFixed(1) : '0.0';
  const nursingYen = age40.socialInsurance.nursingYen;
  const spouseAtIncome = calcTakehomeSpouseDeduction(base.totalIncomeYen, true);
  const adjAtIncome = calcIncomeAdjustmentDeduction(base.annualIncomeYen, true);

  if (incomeMan <= 400) {
    return {
      zoneLabel: '基礎控除104万円・フル適用ゾーン',
      heading: `年収${amountLabel}万円の税制・家計ポイント（基礎控除104万円フル適用帯）`,
      points: [
        {
          title: `基礎控除${basicItMan}万円（令和8年12月改正）の恩恵帯`,
          detail: `年収${amountLabel}万円の給与所得控除は${formatYen(base.employmentDeductionYen)}（約${empDedMan}万円）、合計所得金額は約${totalIncomeMan}万円です。489万円以下のため所得税基礎控除は特例加算込みの${basicItMan}万円が適用されます（住民税基礎控除は43万円）。`,
          accent: 'primary',
        },
        {
          title: `所得税率${marginalPct}%帯・社会保険料が控除の主軸`,
          detail: `額面に占める社会保険料は約${siRatePct}%（${formatYen(base.socialInsurance.totalYen)}）、税合計は約${taxRatePct}%（${formatYen(base.totalTaxYen)}）です。所得税より社会保険料と住民税（${formatYen(base.residentTaxYen)}）の比重が高いのが特徴です。`,
          accent: 'secondary',
        },
        {
          title: `ふるさと納税・iDeCoの併用シミュレーション目安`,
          detail: `独身基準のふるさと納税上限目安は${formatYen(base.furusatoLimitYen)}（自己負担2,000円）です。iDeCo月23,000円拠出時は年間約${formatYen(idecoSaveYen)}の税軽減（拠出額比${idecoRatioPct}%）、返礼品影響差引後の純効果目安は+${formatYen(idecoNetYen)}となります。`,
          accent: 'primary',
        },
        {
          title: '固定費と40歳以降の介護保険料に備える',
          detail: `月換算手取りは約${formatYen(base.takeHomeMonthlyYen)}です。40〜64歳では介護保険料（年${formatYen(nursingYen)}目安）が加わるため、通信費・住居費などの固定費比率を先に整え、生活防衛資金を確保しながら少額積立を検討するのが一つの目安です。`,
          accent: 'secondary',
        },
      ],
    };
  }

  if (incomeMan <= 600) {
    return {
      zoneLabel: '基礎控除104万円・上限付近ゾーン',
      heading: `年収${amountLabel}万円の税制・家計ポイント（基礎控除104万円対象の上限付近）`,
      points: [
        {
          title: `基礎控除${basicItMan}万円の対象ゾーン（境界は年収665万円前後）`,
          detail: `合計所得金額は約${totalIncomeMan}万円（給与所得控除${formatYen(base.employmentDeductionYen)}）で、489万円以下のため所得税基礎控除${basicItMan}万円が適用されます。昇給等で合計所得が489万円を超えると67万円へ切り替わる境界帯の手前です。`,
          accent: 'primary',
        },
        {
          title: `所得税の限界税率は${marginalPct}%帯`,
          detail: `年間手取りは約${formatYen(base.takeHomeAnnualYen)}（手取り率${base.takeHomeRatePct.toFixed(1)}%）。社会保険料${formatYen(base.socialInsurance.totalYen)}（${siRatePct}%）と税合計${formatYen(base.totalTaxYen)}（${taxRatePct}%）の内訳となり、課税所得帯に応じた控除活用の影響が出やすくなります。`,
          accent: 'secondary',
        },
        {
          title: `iDeCo月23,000円拠出の節税効果は約${idecoRatioPct}%相当`,
          detail: `独身基準でiDeCoを月23,000円（年276,000円）拠出した場合、年間約${formatYen(idecoSaveYen)}の所得税・住民税軽減目安となります。ふるさと納税上限は${formatYen(base.furusatoLimitYen)}から${formatYen(idecoOn.furusatoLimitYen)}へ下がりますが、差引純効果目安は+${formatYen(idecoNetYen)}です。`,
          accent: 'primary',
        },
        {
          title: '40歳介護保険の差額と家計余力の把握',
          detail: `40歳未満と比べて40〜64歳では介護保険料が年${formatYen(nursingYen)}（月約${formatYen(Math.round(nursingYen / 12))}）加算されます。住宅ローンや教育費が増える時期と重なりやすいため、NISA・iDeCoの口座配分と併せて確認しておくと把握しやすくなります。`,
          accent: 'secondary',
        },
      ],
    };
  }

  if (incomeMan <= 800) {
    return {
      zoneLabel: '基礎控除67万円・控除切替ゾーン',
      heading: `年収${amountLabel}万円の税制・家計ポイント（基礎控除67万円・控除上限手前）`,
      points: [
        {
          title: `基礎控除が104万円→${basicItMan}万円へ切り替わるゾーン`,
          detail: `合計所得金額は約${totalIncomeMan}万円で、489万円超〜655万円以下の区分に入るため所得税基礎控除は${basicItMan}万円（本則62万＋特例5万）となります。また、給与所得控除の上限（年収850万円・195万円）も間近の水準です。`,
          accent: 'primary',
        },
        {
          title: `所得税の限界税率は${marginalPct}%帯へ`,
          detail: `年間手取りは約${formatYen(base.takeHomeAnnualYen)}（手取り率${base.takeHomeRatePct.toFixed(1)}%）、税合計は${formatYen(base.totalTaxYen)}（額面比${taxRatePct}%）です。所得税と住民税10%を合わせた限界税率負担が高まるため、所得控除の効果が一段大きくなる帯域です。`,
          accent: 'secondary',
        },
        {
          title: `iDeCo・ふるさと納税の節税効率目安`,
          detail: `ふるさと納税上限目安は独身で${formatYen(base.furusatoLimitYen)}（返礼品3割相当 約${formatYen(Math.round(base.furusatoLimitYen * 0.3))}）。iDeCo月23,000円拠出時は年間約${formatYen(idecoSaveYen)}軽減（拠出額比${idecoRatioPct}%）、差引純効果目安は+${formatYen(idecoNetYen)}です。`,
          accent: 'primary',
        },
        {
          title: '年収850万円超の「所得金額調整控除」を覚えておく',
          detail: `23歳未満の扶養親族がいる世帯は、年収850万円を超えると最大15万円の所得金額調整控除が適用されます。40歳以上の介護保険料は年${formatYen(nursingYen)}目安となり、昇給時の手取り増減は控除・保険料とあわせて確認するのが目安です。`,
          accent: 'secondary',
        },
      ],
    };
  }

  if (incomeMan <= 1000) {
    return {
      zoneLabel: '給与所得控除上限・基礎控除62万円ゾーン',
      heading: `年収${amountLabel}万円の税制・家計ポイント（給与所得控除上限195万円到達）`,
      points: [
        {
          title: `給与所得控除上限195万円＆基礎控除${basicItMan}万円`,
          detail: `年収850万円超のため給与所得控除は上限の${formatYen(base.employmentDeductionYen)}で頭打ちになり、合計所得は約${totalIncomeMan}万円です。655万円超の区分となるため、所得税基礎控除は本則の${basicItMan}万円（住民税43万円）が適用されます。`,
          accent: 'primary',
        },
        {
          title: `23歳未満扶養ありで「所得金額調整控除」が発動`,
          detail: `子育て世帯（23歳未満の扶養親族あり等）の場合、年収${amountLabel}万円では${formatYen(adjAtIncome)}の所得金額調整控除が適用されます（最大15万円）。家族構成比較テーブルでも、独身との手取り差にこの控除が反映されています。`,
          accent: 'secondary',
        },
        {
          title: `限界税率${marginalPct}%帯・厚生年金上限付近の特徴`,
          detail: `厚生年金の標準報酬月額には上限があるため、年収上昇に対する社会保険料の伸びは緩やか（現在${siRatePct}%・${formatYen(base.socialInsurance.totalYen)}）になる一方、税合計は${formatYen(base.totalTaxYen)}（${taxRatePct}%）と比重が高まります。`,
          accent: 'primary',
        },
        {
          title: `ふるさと納税上限${formatYen(base.furusatoLimitYen)}・iDeCo併用効果`,
          detail: `iDeCo月23,000円拠出時は年間約${formatYen(idecoSaveYen)}軽減（拠出額比${idecoRatioPct}%）、ふるさと納税上限は${formatYen(idecoOn.furusatoLimitYen)}へ調整されたうえで差引純効果目安は+${formatYen(idecoNetYen)}となります。住宅ローン控除併用時は控除余力も併せて確認できます。`,
          accent: 'secondary',
        },
      ],
    };
  }

  if (incomeMan <= 1200) {
    const spouseNote =
      spouseAtIncome.incomeTaxYen > 0
        ? `所得税${formatYen(spouseAtIncome.incomeTaxYen)}／住民税${formatYen(spouseAtIncome.residentTaxYen)}へ逓減`
        : '合計所得1,000万円超となり0円（対象外）';
    return {
      zoneLabel: '配偶者控除 逓減・消失ゾーン',
      heading: `年収${amountLabel}万円の税制・家計ポイント（基礎控除62万円・配偶者控除の境界）`,
      points: [
        {
          title: `配偶者控除の逓減・消失ライン（現在：${spouseNote}）`,
          detail: `合計所得金額は約${totalIncomeMan}万円（給与所得控除上限195万円・所得税基礎控除${basicItMan}万円）。納税者の合計所得が900万円を超えると配偶者控除が段階縮小し、1,000万円超（年収約1,195万円超）で適用外となります。`,
          accent: 'primary',
        },
        {
          title: `手取り率${base.takeHomeRatePct.toFixed(1)}%・税負担比率の上昇`,
          detail: `年間手取りは約${formatYen(base.takeHomeAnnualYen)}（月約${formatYen(base.takeHomeMonthlyYen)}）。社会保険料は${formatYen(base.socialInsurance.totalYen)}（${siRatePct}%）と上限に近づく一方、税合計は${formatYen(base.totalTaxYen)}（${taxRatePct}%）で所得税の限界税率は${marginalPct}%帯です。`,
          accent: 'secondary',
        },
        {
          title: `iDeCo月23,000円の節税レバレッジ目安（${idecoRatioPct}%）`,
          detail: `所得税（復興税込み）と住民税の軽減合計は年間約${formatYen(idecoSaveYen)}。ふるさと納税上限は${formatYen(base.furusatoLimitYen)}→${formatYen(idecoOn.furusatoLimitYen)}になりますが、返礼品相当影響差引後の純効果目安は+${formatYen(idecoNetYen)}です。`,
          accent: 'primary',
        },
        {
          title: '23歳未満扶養の調整控除＆長期非課税枠の併用',
          detail: `23歳未満の扶養親族がいる場合、所得金額調整控除は上限の${formatYen(adjAtIncome)}が適用されます。40〜64歳では介護保険料（年${formatYen(nursingYen)}目安）も加わるため、NISAとiDeCoの役割分担・老後出口税制まで見据えた整理が目安になります。`,
          accent: 'secondary',
        },
      ],
    };
  }

  return {
    zoneLabel: '高税率帯・所得控除レバレッジ大ゾーン',
    heading: `年収${amountLabel}万円の税制・家計ポイント（基礎控除62万円・高税率帯）`,
    points: [
      {
        title: `基礎控除${basicItMan}万円・限界税率${marginalPct}%帯（住民税10%別）`,
        detail: `給与所得控除は上限195万円、合計所得金額は約${totalIncomeMan}万円です。配偶者控除は対象外（合計所得1,000万円超）となり、課税所得に対して所得税${marginalPct}%＋復興特別所得税2.1%＋住民税10%が課されます。`,
        accent: 'primary',
      },
      {
        title: `社会保険料の頭打ちと税合計${taxRatePct}%の重み`,
        detail: `年間手取りは約${formatYen(base.takeHomeAnnualYen)}（手取り率${base.takeHomeRatePct.toFixed(1)}%）。社会保険料は${formatYen(base.socialInsurance.totalYen)}（${siRatePct}%）と伸びが緩やかになる一方、税合計は${formatYen(base.totalTaxYen)}（${taxRatePct}%）を占めます。`,
        accent: 'secondary',
      },
      {
        title: `iDeCo・ふるさと納税の併用メリットが大きい帯域`,
        detail: `独身基準のふるさと納税上限目安は${formatYen(base.furusatoLimitYen)}（返礼品3割相当 約${formatYen(Math.round(base.furusatoLimitYen * 0.3))}）。iDeCo月23,000円拠出時は年間約${formatYen(idecoSaveYen)}軽減（拠出額比${idecoRatioPct}%）、差引純効果目安は+${formatYen(idecoNetYen)}となります。`,
        accent: 'primary',
      },
      {
        title: 'NISA非課税枠・住宅ローン・出口設計の総合確認',
        detail: `23歳未満扶養あり世帯は所得金額調整控除（上限${formatYen(adjAtIncome)}）が適用されます。40〜64歳の介護保険料は年${formatYen(nursingYen)}目安です。税負担が大きい帯域ほど、NISA・iDeCo・住居費の総合キャッシュフロー確認が参考になります。`,
        accent: 'secondary',
      },
    ],
  };
}

/**
 * 年収別専用ページ（300万〜1,500万円・13ページ）の静的生成データを厳密算出
 * @param {number} incomeMan
 */
export function buildIncomePageData(incomeMan) {
  const man = Math.round(Number(incomeMan) || 500);
  const amountLabel = man.toLocaleString('ja-JP');
  const idx = QUICK_TABLE_INCOMES_MAN.indexOf(man);
  const prevIncomeMan = idx > 0 ? QUICK_TABLE_INCOMES_MAN[idx - 1] : null;
  const nextIncomeMan = idx >= 0 && idx < QUICK_TABLE_INCOMES_MAN.length - 1 ? QUICK_TABLE_INCOMES_MAN[idx + 1] : null;

  const base = calculateTakehome({
    annualIncomeYen: man * 10000,
    ageGroup: 'under_40',
    hasSpouseDeduction: false,
    idecoMonthlyYen: 0,
  });

  const familyProfiles = Object.values(FAMILY_PRESETS);
  const familyComparison = familyProfiles.map((fam) => {
    const res = calculateTakehomeCore({
      annualIncomeYen: man * 10000,
      ageGroup: 'under_40',
      hasSpouseDeduction: fam.hasSpouseDeduction,
      depGeneral: fam.depGeneral,
      depSpecific: fam.depSpecific,
      hasChildUnder23: fam.hasChildUnder23,
      idecoMonthlyYen: 0,
    });
    return {
      id: fam.id,
      label: fam.label,
      takeHomeAnnualYen: res.takeHomeAnnualYen,
      takeHomeMonthlyYen: res.takeHomeMonthlyYen,
      takeHomeRatePct: res.takeHomeRatePct,
      incomeTaxYen: res.incomeTaxYen,
      residentTaxYen: res.residentTaxYen,
      totalTaxYen: res.totalTaxYen,
      furusatoLimitYen: res.furusatoLimitYen,
      diffFromSingleYen: res.takeHomeAnnualYen - base.takeHomeAnnualYen,
    };
  });

  const age40 = calculateTakehomeCore({
    annualIncomeYen: man * 10000,
    ageGroup: '40_64',
    hasSpouseDeduction: false,
    idecoMonthlyYen: 0,
  });
  const ageComparison = {
    under40: {
      label: '40歳未満（介護保険なし）',
      nursingYen: base.socialInsurance.nursingYen,
      socialInsuranceTotalYen: base.socialInsurance.totalYen,
      totalTaxYen: base.totalTaxYen,
      takeHomeAnnualYen: base.takeHomeAnnualYen,
      takeHomeMonthlyYen: base.takeHomeMonthlyYen,
      furusatoLimitYen: base.furusatoLimitYen,
    },
    age40To64: {
      label: '40〜64歳（介護保険あり）',
      nursingYen: age40.socialInsurance.nursingYen,
      socialInsuranceTotalYen: age40.socialInsurance.totalYen,
      totalTaxYen: age40.totalTaxYen,
      takeHomeAnnualYen: age40.takeHomeAnnualYen,
      takeHomeMonthlyYen: age40.takeHomeMonthlyYen,
      furusatoLimitYen: age40.furusatoLimitYen,
    },
    nursingDiffAnnualYen: age40.socialInsurance.nursingYen,
    takeHomeDiffAnnualYen: age40.takeHomeAnnualYen - base.takeHomeAnnualYen,
    takeHomeDiffMonthlyYen: age40.takeHomeMonthlyYen - base.takeHomeMonthlyYen,
    furusatoDiffYen: age40.furusatoLimitYen - base.furusatoLimitYen,
  };

  const idecoOn = calculateTakehome({
    annualIncomeYen: man * 10000,
    ageGroup: 'under_40',
    hasSpouseDeduction: false,
    idecoMonthlyYen: 23000,
  });
  const idecoComparisonRows = {
    annualContributionYen: idecoOn.idecoAnnualYen,
    incomeTaxSavingYen: idecoOn.idecoComparison.idecoIncomeTaxSavingYen,
    residentTaxSavingYen: idecoOn.idecoComparison.idecoResidentTaxSavingYen,
    totalTaxSavingYen: idecoOn.idecoComparison.idecoTaxSavingAnnualYen,
    furusatoBeforeYen: idecoOn.idecoComparison.furusatoLimitBeforeYen,
    furusatoAfterYen: idecoOn.idecoComparison.furusatoLimitAfterYen,
    furusatoDropYen: idecoOn.idecoComparison.furusatoLimitDropYen,
    furusatoGiftImpactYen: idecoOn.idecoComparison.furusatoGiftImpactYen,
    netCombinedBenefitYen: idecoOn.idecoComparison.netCombinedBenefitYen,
    rows: [
      {
        label: 'iDeCo 0円（未活用）',
        idecoMonthlyYen: 0,
        idecoAnnualYen: 0,
        incomeTaxYen: base.incomeTaxYen,
        residentTaxYen: base.residentTaxYen,
        totalTaxYen: base.totalTaxYen,
        furusatoLimitYen: base.furusatoLimitYen,
        taxSavingAnnualYen: 0,
        netBenefitYen: 0,
      },
      {
        label: 'iDeCo 月23,000円（併用）',
        idecoMonthlyYen: 23000,
        idecoAnnualYen: idecoOn.idecoAnnualYen,
        incomeTaxYen: idecoOn.incomeTaxYen,
        residentTaxYen: idecoOn.residentTaxYen,
        totalTaxYen: idecoOn.totalTaxYen,
        furusatoLimitYen: idecoOn.furusatoLimitYen,
        taxSavingAnnualYen: idecoOn.idecoComparison.idecoTaxSavingAnnualYen,
        netBenefitYen: idecoOn.idecoComparison.netCombinedBenefitYen,
      },
    ],
  };

  const bandAnalysis = buildBandAnalysis(man, base, age40, idecoOn);

  const spouseRow = familyComparison.find((r) => r.id === 'spouse');
  const spouseChildRow = familyComparison.find((r) => r.id === 'spouse_child');
  const basicItMan = Math.round(base.basicDeductionItYen / 10000);
  const basicRtMan = Math.round(base.basicDeductionRtYen / 10000);
  const spouseFurusatoText =
    man >= 1200
      ? `合計所得1,000万円超で配偶者控除が適用外となるため、配偶者のみでも独身と同じ${formatYen(spouseRow.furusatoLimitYen)}、配偶者＋子（扶養あり）で${formatYen(spouseChildRow.furusatoLimitYen)}が目安です。`
      : `配偶者控除ありで${formatYen(spouseRow.furusatoLimitYen)}、配偶者＋子（扶養あり）で${formatYen(spouseChildRow.furusatoLimitYen)}が目安です。`;

  const faqs = [
    {
      q: `年収${amountLabel}万円の手取りは年間・月間いくらですか？`,
      a: `独身・40歳未満・iDeCo 0円・賞与0ヶ月（年俸12分割）・令和8年（2026年）12月1日施行の税制改正基準では、年間手取りは約${formatYen(base.takeHomeAnnualYen)}（月換算 約${formatYen(base.takeHomeMonthlyYen)}、手取り率${base.takeHomeRatePct.toFixed(1)}%）です。内訳は社会保険料${formatYen(base.socialInsurance.totalYen)}・所得税${formatYen(base.incomeTaxYen)}・住民税${formatYen(base.residentTaxYen)}で、基礎控除は所得税${basicItMan}万円・住民税${basicRtMan}万円が適用されます。`,
    },
    {
      q: `年収${amountLabel}万円のふるさと納税上限はいくらですか？（独身・既婚別）`,
      a: `自己負担2,000円で寄附できる上限目安（iDeCo 0円・1,000円未満切捨て）は、独身・共働きで${formatYen(base.furusatoLimitYen)}です。${spouseFurusatoText}住宅ローン控除や医療費控除を併用する場合は変動するため、本ページの試算フォームでご確認いただけます。`,
    },
    {
      q: `年収${amountLabel}万円で40歳になると手取りはいくら変わりますか？`,
      a: `満40〜64歳は協会けんぽ（東京都目安・約0.80%）の介護保険料として年${formatYen(ageComparison.nursingDiffAnnualYen)}が給与から天引きされます。社会保険料の増加で所得税・住民税がわずかに下がるため、最終的な年間手取りの差は${formatYen(Math.abs(ageComparison.takeHomeDiffAnnualYen))}減少（月あたり約${formatYen(Math.abs(ageComparison.takeHomeDiffMonthlyYen))}減）が目安です。`,
    },
    {
      q: `年収${amountLabel}万円でiDeCoを月23,000円積み立てると税金はいくら軽減されますか？`,
      a: `独身・40歳未満で月23,000円（年276,000円）拠出した場合、所得税軽減${formatYen(idecoComparisonRows.incomeTaxSavingYen)}＋住民税軽減${formatYen(idecoComparisonRows.residentTaxSavingYen)}の計${formatYen(idecoComparisonRows.totalTaxSavingYen)}が年間で軽減される試算です。ふるさと納税上限は${formatYen(idecoComparisonRows.furusatoBeforeYen)}から${formatYen(idecoComparisonRows.furusatoAfterYen)}へ下がりますが、返礼品3割換算の減少分（-${formatYen(idecoComparisonRows.furusatoGiftImpactYen)}）を差し引いた年間純効果目安は+${formatYen(idecoComparisonRows.netCombinedBenefitYen)}となります。`,
    },
  ];

  return {
    incomeMan: man,
    amountLabel,
    prevIncomeMan,
    nextIncomeMan,
    base,
    familyComparison,
    ageComparison,
    idecoComparisonRows,
    bandAnalysis,
    faqs,
  };
}
