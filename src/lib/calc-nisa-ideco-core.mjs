import {
  taxRules,
  calcEmploymentIncomeDeduction,
  calcBracketDeduction,
  calcIncomeTax,
  formatMan,
  formatYen,
} from './calc-disposable-core.mjs';

export { taxRules, formatMan, formatYen };

export const NISA_IDECO_DEFAULTS = {
  currentAge: 42,
  receiveAge: 65,
  annualIncomeYen: 7000000,
  nisaCurrentYen: 3000000,
  nisaMonthlyYen: 50000,
  idecoCurrentYen: 1500000,
  idecoMonthlyYen: 23000,
  idecoCurrentYears: 5,
  idecoPastMonths: 60,
  nisaPastMonths: 0,
  corpRetirementYen: 15000000,
  corpReceiveAge: 60,
  corpServiceYears: 30,
  annualPublicPensionYen: 1800000,
  publicPensionStartAge: 65,
  expectedReturnPct: 5.0,
  trustFeePct: 0.1,
  inflationPct: 2.0,
  annuityYears: taxRules.ideco.default_annuity_years,
  nisaWithdrawalMode: 'rate',
  nisaWithdrawalRatePct: taxRules.nisa.default_safe_withdrawal_rate * 100,
  nisaWithdrawalMonthlyYen: 100000,
  postRetirementReturnPct: 3.0,
  endAge: 95,
  rebalanceMonthlyBudgetYen: 73000,
  rebalanceCategories: [
    { name: '全世界株式（インデックス）', currentYen: 3600000, targetPct: 70 },
    { name: '国内債券・個人向け国債', currentYen: 500000, targetPct: 15 },
    { name: '先進国債券（為替ヘッジ）', currentYen: 200000, targetPct: 5 },
    { name: '現金・生活防衛予備費', currentYen: 200000, targetPct: 10 },
  ],
};

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function evalBracketTable(amount, table) {
  for (const row of table) {
    if (amount <= row.max) {
      if (row.type === 'fixed') return row.value;
      return Math.max(0, amount * row.rate + row.offset);
    }
  }
  const last = table[table.length - 1];
  return last.type === 'fixed' ? last.value : Math.max(0, amount * last.rate + last.offset);
}

/**
 * 退職所得控除（最低保証あり・1年未満の端数切上げ）
 * @param {number} years
 * @returns {number}
 */
export function calcRetirementDeduction(years) {
  if (!Number.isFinite(years) || years <= 0) return 0;
  const rt = taxRules.retirement_income_tax;
  const y = Math.ceil(years);
  if (y <= rt.threshold_years) {
    return Math.max(rt.min_deduction_yen, y * rt.per_year_up_to_20_yen);
  }
  return rt.base_over_20_yen + (y - rt.threshold_years) * rt.per_year_over_20_yen;
}

/**
 * 重複調整で差し引く基礎控除相当額（下限保証なし）
 * @param {number} years
 * @returns {number}
 */
export function calcOverlapDeduction(years) {
  if (!Number.isFinite(years) || years <= 0) return 0;
  const rt = taxRules.retirement_income_tax;
  const y = Math.ceil(years);
  if (y <= rt.threshold_years) {
    return y * rt.per_year_up_to_20_yen;
  }
  return rt.base_over_20_yen + (y - rt.threshold_years) * rt.per_year_over_20_yen;
}

/**
 * 先行退職金が控除額未満だった場合のみなし使用年数
 * @param {number} amountYen
 * @param {number} maxYears
 * @returns {number}
 */
export function calcUsedYearsFromAmount(amountYen, maxYears) {
  if (!Number.isFinite(amountYen) || amountYen <= 0 || !Number.isFinite(maxYears) || maxYears <= 0) {
    return 0;
  }
  const rt = taxRules.retirement_income_tax;
  let used;
  if (amountYen <= rt.base_over_20_yen) {
    used = Math.floor(amountYen / rt.per_year_up_to_20_yen);
  } else {
    used = rt.threshold_years + Math.floor((amountYen - rt.base_over_20_yen) / rt.per_year_over_20_yen);
  }
  return Math.max(0, Math.min(Math.ceil(maxYears), used));
}

/**
 * 退職所得の分離課税（所得税＋復興特別所得税＋住民税10%・均等割加算なし）
 * @param {number} grossYen
 * @param {number} deductionYen
 * @param {{ isShortService?: boolean }} [options]
 */
export function calcRetirementTax(grossYen, deductionYen, options = {}) {
  const gross = Math.max(0, Math.round(grossYen || 0));
  const deduction = Math.max(0, Math.round(deductionYen || 0));
  const rt = taxRules.retirement_income_tax;
  const excess = Math.max(0, gross - deduction);
  const isShortService = Boolean(options.isShortService);

  let taxableRaw;
  if (isShortService && excess > rt.short_service_half_cap_yen) {
    taxableRaw =
      rt.short_service_half_cap_yen * rt.half_taxation_multiplier +
      (excess - rt.short_service_half_cap_yen);
  } else {
    taxableRaw = excess * rt.half_taxation_multiplier;
  }

  const unit = rt.taxable_rounding_unit_yen;
  const taxableYen = Math.floor(taxableRaw / unit) * unit;
  const incomeTaxYen = calcIncomeTax(taxableYen);
  const residentTaxYen = Math.floor(taxableYen * taxRules.resident_tax_rate);
  const totalTaxYen = incomeTaxYen + residentTaxYen;

  return {
    grossYen: gross,
    deductionYen: deduction,
    taxableYen,
    incomeTaxYen,
    residentTaxYen,
    totalTaxYen,
    netYen: gross - totalTaxYen,
  };
}

/**
 * 公的年金等控除額（current.json テーブル駆動）
 * @param {number} annualPensionRevenueYen
 * @param {number} age
 * @returns {number}
 */
export function calcPublicPensionDeduction(annualPensionRevenueYen, age) {
  const rev = Math.max(0, annualPensionRevenueYen || 0);
  if (rev <= 0) return 0;
  const pp = taxRules.public_pension_deduction;
  const table = age >= pp.age_threshold ? pp.age_65_plus : pp.under_65;
  return Math.min(rev, Math.round(evalBracketTable(rev, table)));
}

/**
 * 公的年金＋iDeCo年金合算の年税額概算（基礎控除のみ反映した標準単身モデル）
 * @param {number} annualPensionRevenueYen
 * @param {number} age
 */
export function calcAnnualPensionTax(annualPensionRevenueYen, age) {
  const rev = Math.max(0, Math.round(annualPensionRevenueYen || 0));
  if (rev <= 0) {
    return {
      incomeTaxYen: 0,
      residentTaxYen: 0,
      totalTaxYen: 0,
      pensionDeductionYen: 0,
      pensionIncomeYen: 0,
    };
  }
  const pensionDeductionYen = calcPublicPensionDeduction(rev, age);
  const pensionIncomeYen = Math.max(0, rev - pensionDeductionYen);

  const basicIt = calcBracketDeduction(pensionIncomeYen, taxRules.basic_deduction_income_tax_brackets);
  const taxableIt = Math.max(0, pensionIncomeYen - basicIt);
  const incomeTaxYen = calcIncomeTax(taxableIt);

  const basicRt = calcBracketDeduction(pensionIncomeYen, taxRules.basic_deduction_resident_tax_brackets);
  const taxableRt = Math.max(0, pensionIncomeYen - basicRt);
  const residentTaxYen =
    taxableRt > 0
      ? Math.round(taxableRt * taxRules.resident_tax_rate + taxRules.resident_tax_flat)
      : 0;

  return {
    incomeTaxYen,
    residentTaxYen,
    totalTaxYen: incomeTaxYen + residentTaxYen,
    pensionDeductionYen,
    pensionIncomeYen,
  };
}

/**
 * iDeCo掛金による年間の所得控除節税額（所得税＋住民税）
 * @param {number} annualIncomeYen
 * @param {number} idecoAnnualYen
 */
export function calcIdecoAnnualTaxSaving(annualIncomeYen, idecoAnnualYen) {
  const gross = Math.max(0, Math.round(annualIncomeYen || 0));
  const contrib = Math.max(0, Math.round(idecoAnnualYen || 0));
  if (gross <= 0 || contrib <= 0) {
    return {
      annualSavingYen: 0,
      incomeTaxSavingYen: 0,
      residentTaxSavingYen: 0,
      effectiveSavingRatePct: 0,
    };
  }

  const si = taxRules.social_insurance;
  const healthYen = Math.min(gross, si.health_insurance_cap_annual) * si.health_employee_rate_default;
  const pensionYen = Math.min(gross, si.pension_annual_cap) * si.pension_employee_rate;
  const empInsYen = gross * si.employment_insurance_employee_rate;
  const socialInsuranceYen = Math.round(healthYen + pensionYen + empInsYen);

  const empDed = calcEmploymentIncomeDeduction(gross);
  const netEmployment = Math.max(0, gross - empDed);
  const basicIt = calcBracketDeduction(netEmployment, taxRules.basic_deduction_income_tax_brackets);
  const basicRt = calcBracketDeduction(netEmployment, taxRules.basic_deduction_resident_tax_brackets);

  const baseTaxableIt = Math.max(0, netEmployment - socialInsuranceYen - basicIt);
  const reducedTaxableIt = Math.max(0, baseTaxableIt - contrib);
  const incomeTaxSavingYen = Math.max(0, calcIncomeTax(baseTaxableIt) - calcIncomeTax(reducedTaxableIt));

  const baseTaxableRt = Math.max(0, netEmployment - socialInsuranceYen - basicRt);
  const reducedTaxableRt = Math.max(0, baseTaxableRt - contrib);
  const residentTaxSavingYen = Math.max(
    0,
    Math.round((baseTaxableRt - reducedTaxableRt) * taxRules.resident_tax_rate)
  );

  const annualSavingYen = incomeTaxSavingYen + residentTaxSavingYen;
  const effectiveSavingRatePct = Math.round((annualSavingYen / contrib) * 1000) / 10;

  return {
    annualSavingYen,
    incomeTaxSavingYen,
    residentTaxSavingYen,
    effectiveSavingRatePct,
  };
}

/**
 * 課税所得（給与所得控除・各種所得控除後）ベースのiDeCo掛金年間節税額（所得税＋住民税）
 * @param {number} taxableIncomeYen
 * @param {number} idecoAnnualYen
 */
export function calcIdecoAnnualTaxSavingFromTaxableIncome(taxableIncomeYen, idecoAnnualYen) {
  const base = Math.max(0, Math.round(Number(taxableIncomeYen) || 0));
  const contrib = Math.max(0, Math.round(Number(idecoAnnualYen) || 0));
  if (base <= 0 || contrib <= 0) {
    return {
      annualSavingYen: 0,
      incomeTaxSavingYen: 0,
      residentTaxSavingYen: 0,
      effectiveSavingRatePct: 0,
    };
  }
  const reduced = Math.max(0, base - contrib);
  const incomeTaxSavingYen = Math.max(0, calcIncomeTax(base) - calcIncomeTax(reduced));
  const residentTaxSavingYen = Math.max(
    0,
    Math.round((base - reduced) * taxRules.resident_tax_rate)
  );
  const annualSavingYen = incomeTaxSavingYen + residentTaxSavingYen;
  const effectiveSavingRatePct = Math.round((annualSavingYen / contrib) * 1000) / 10;

  return {
    annualSavingYen,
    incomeTaxSavingYen,
    residentTaxSavingYen,
    effectiveSavingRatePct,
  };
}

function resolveIdecoAnnualTaxSaving({ annualIncomeYen, taxableIncomeYen, idecoAnnualYen }) {
  if (
    taxableIncomeYen !== undefined &&
    taxableIncomeYen !== null &&
    Number.isFinite(Number(taxableIncomeYen))
  ) {
    return calcIdecoAnnualTaxSavingFromTaxableIncome(Number(taxableIncomeYen), idecoAnnualYen);
  }
  return calcIdecoAnnualTaxSaving(annualIncomeYen, idecoAnnualYen);
}

/**
 * 2027年1月改正 iDeCo拠出限度額（被保険者区分別）
 */
export const IDECO_CAPS_2027 = taxRules.ideco.monthly_caps_2027;

/**
 * 2027年1月改正 iDeCo月額拠出上限を取得
 * @param {string|number} category
 */
export function getIdecoMonthlyCap2027(category) {
  const raw = String(category ?? '').trim().toLowerCase();
  let key = 'category2';
  if (raw === 'category1' || raw === 'cat1' || raw === '1' || raw === 'self_employed') {
    key = 'category1';
  } else if (raw === 'category3' || raw === 'cat3' || raw === '3' || raw === 'dependent') {
    key = 'category3';
  } else if (raw === 'category2' || raw === 'cat2' || raw === '2' || raw === 'employee') {
    key = 'category2';
  }
  const entry = IDECO_CAPS_2027[key];
  return {
    id: entry.id,
    label: entry.label,
    monthlyYen: entry.monthly_yen,
    annualYen: entry.annual_yen,
    note: entry.note,
    effectiveFrom: taxRules.ideco.cap_reform_effective_from,
  };
}

/**
 * 2027年1月改正 iDeCo月額拠出上限の超過チェック・安全クランプ
 * @param {number} monthlyYen
 */
export function validateIdecoMonthlyCap2027(monthlyYen) {
  const requestedYen = Math.max(0, Math.round(Number(monthlyYen ?? 0) || 0));
  const cap1 = IDECO_CAPS_2027.category1.monthly_yen;
  const cap2 = IDECO_CAPS_2027.category2.monthly_yen;
  const cap3 = IDECO_CAPS_2027.category3.monthly_yen;
  const exceedsMaxCap = requestedYen > cap1;
  const exceedsCat2Cap = requestedYen > cap2;
  const exceedsCat3Cap = requestedYen > cap3;
  const effectiveMonthlyYen = Math.min(requestedYen, cap1);

  let notice = '';
  if (exceedsMaxCap) {
    notice = `※2027年1月改正の最大上限（第1号 ${formatYen(cap1)}）を超過しているため、試算上は月額 ${formatYen(cap1)} 上限で計算しています。`;
  } else if (exceedsCat2Cap) {
    notice = `※第2号（会社員・公務員等）上限 ${formatYen(cap2)} を超えています（第1号上限 ${formatYen(cap1)} の範囲内）。`;
  } else if (exceedsCat3Cap) {
    notice = `※第3号（専業主婦・主夫等）上限 ${formatYen(cap3)} を超えています（第2号 ${formatYen(cap2)}・第1号 ${formatYen(cap1)} の範囲内）。`;
  }

  return {
    requestedYen,
    effectiveMonthlyYen,
    maxCapYen: cap1,
    cat2CapYen: cap2,
    cat3CapYen: cap3,
    exceedsMaxCap,
    exceedsCat2Cap,
    exceedsCat3Cap,
    notice,
  };
}

/**
 * 毎年のiDeCo節税額をNISA枠（枠超過分は課税口座20.315%）へ再投資した場合の複利運用額を試算
 */
export function simulateTaxSavingReinvestment(params = {}) {
  const enabled = Boolean(params.enabled);
  const annualTaxSavingYen = Math.max(0, Math.round(Number(params.annualTaxSavingYen ?? 0) || 0));
  const idecoRule = taxRules.ideco;
  const nisaRule = taxRules.nisa;
  const currentAge = clamp(Math.round(Number(params.currentAge ?? NISA_IDECO_DEFAULTS.currentAge)), 18, 74);
  const minRecAge = Math.max(idecoRule.min_receive_age, currentAge + 1);
  const receiveAge = clamp(
    Math.round(Number(params.receiveAge ?? NISA_IDECO_DEFAULTS.receiveAge)),
    minRecAge,
    idecoRule.max_receive_age
  );
  const yearsToReceive = receiveAge - currentAge;

  if (!enabled || annualTaxSavingYen <= 0 || yearsToReceive <= 0) {
    return {
      enabled,
      principalYen: 0,
      nisaPrincipalYen: 0,
      taxablePrincipalYen: 0,
      nisaEndYen: 0,
      taxableEndGrossYen: 0,
      taxableEndNetYen: 0,
      totalEndNetYen: 0,
      upliftYen: 0,
      overflowToTaxableYen: 0,
    };
  }

  const expectedReturnPct = Number(params.expectedReturnPct ?? NISA_IDECO_DEFAULTS.expectedReturnPct);
  const trustFeePct = Math.max(0, Number(params.trustFeePct ?? NISA_IDECO_DEFAULTS.trustFeePct));
  const netAnnualReturn = Math.max(-0.99, (expectedReturnPct - trustFeePct) / 100);
  const monthlyRate = Math.pow(1 + netAnnualReturn, 1 / 12) - 1;
  const totalMonths = yearsToReceive * 12;
  const contribStopAge = Math.min(receiveAge, idecoRule.contribution_max_age);
  const nisaMonthlyCap = nisaRule.annual_limit_yen / 12;
  const nisaMonthlyInput = Math.max(0, Number(params.nisaMonthlyYen ?? 0));

  let nisaBookUsed = clamp(Number(params.nisaStartBookUsedYen ?? 0), 0, nisaRule.lifetime_limit_yen);
  let yearNisaContrib = 0;
  let reinvestNisaBal = 0;
  let reinvestTaxableBal = 0;
  let nisaPrincipal = 0;
  let taxablePrincipal = 0;

  for (let m = 1; m <= totalMonths; m++) {
    const yearStartAge = currentAge + Math.floor((m - 1) / 12);
    if ((m - 1) % 12 === 0) {
      yearNisaContrib = 0;
    }

    const remLifeReg = Math.max(0, nisaRule.lifetime_limit_yen - nisaBookUsed);
    const regNisa = Math.min(nisaMonthlyInput, nisaMonthlyCap, remLifeReg);
    if (regNisa > 0) {
      nisaBookUsed += regNisa;
      yearNisaContrib += regNisa;
    }

    reinvestNisaBal *= 1 + monthlyRate;
    reinvestTaxableBal *= 1 + monthlyRate;

    if (m % 12 === 0 && yearStartAge < contribStopAge) {
      const remAnnual = Math.max(0, nisaRule.annual_limit_yen - yearNisaContrib);
      const remLife = Math.max(0, nisaRule.lifetime_limit_yen - nisaBookUsed);
      const toNisa = Math.min(annualTaxSavingYen, remAnnual, remLife);
      const toTaxable = Math.max(0, annualTaxSavingYen - toNisa);

      if (toNisa > 0) {
        reinvestNisaBal += toNisa;
        nisaBookUsed += toNisa;
        yearNisaContrib += toNisa;
        nisaPrincipal += toNisa;
      }
      if (toTaxable > 0) {
        reinvestTaxableBal += toTaxable;
        taxablePrincipal += toTaxable;
      }
    }
  }

  const taxableGain = Math.max(0, reinvestTaxableBal - taxablePrincipal);
  const taxableEndGrossYen = Math.round(reinvestTaxableBal);
  const taxableEndNetYen = Math.round(reinvestTaxableBal - taxableGain * nisaRule.capital_gains_tax_rate);
  const nisaEndYen = Math.round(reinvestNisaBal);
  const totalEndNetYen = nisaEndYen + taxableEndNetYen;
  const principalYen = Math.round(nisaPrincipal + taxablePrincipal);
  const upliftYen = Math.max(0, totalEndNetYen - principalYen);

  return {
    enabled: true,
    principalYen,
    nisaPrincipalYen: Math.round(nisaPrincipal),
    taxablePrincipalYen: Math.round(taxablePrincipal),
    nisaEndYen,
    taxableEndGrossYen,
    taxableEndNetYen,
    totalEndNetYen,
    upliftYen,
    overflowToTaxableYen: Math.round(taxablePrincipal),
  };
}

/**
 * NISA 積立早見表（年率5%・非課税目安・生涯枠1,800万円上限反映）
 */
export function buildNisaQuickTable({
  ratePct = 5.0,
  monthlyAmountsYen = [10000, 30000, 50000, 100000],
  yearsList = [10, 15, 20, 30],
} = {}) {
  const nisaLimit = taxRules.nisa.lifetime_limit_yen;
  const monthlyRate = Math.pow(1 + ratePct / 100, 1 / 12) - 1;
  const monthlyCap = taxRules.nisa.annual_limit_yen / 12;

  const rows = monthlyAmountsYen.map((monthlyYen) => {
    const cells = yearsList.map((years) => {
      const totalMonths = Math.max(0, Math.round(years * 12));
      let bal = 0;
      let principal = 0;
      let capReached = false;
      for (let m = 1; m <= totalMonths; m++) {
        bal *= 1 + monthlyRate;
        const rem = Math.max(0, nisaLimit - principal);
        const contrib = Math.min(monthlyYen, monthlyCap, rem);
        if (contrib > 0) {
          bal += contrib;
          principal += contrib;
        }
        if (principal >= nisaLimit - 1) capReached = true;
      }
      const finalYen = Math.round(bal);
      const principalYen = Math.round(principal);
      return {
        monthlyYen,
        years,
        principalYen,
        finalYen,
        gainYen: Math.max(0, finalYen - principalYen),
        capReached,
      };
    });
    return { monthlyYen, cells };
  });

  return { ratePct, yearsList, rows };
}

/**
 * 月数を「X年Yヶ月」へ変換
 * @param {number} months
 */
export function formatMonthsAsYearsMonths(months) {
  const totalMonths = Math.max(0, Math.round(Number(months) || 0));
  const years = Math.floor(totalMonths / 12);
  const remMonths = totalMonths % 12;
  return {
    totalMonths,
    years,
    remMonths,
    label: `${years}年${remMonths}ヶ月`,
  };
}

/**
 * 積立期間（残り年数/月数・通算年数/月数・退職所得控除の法定計算年数）を算出
 * @param {{ currentAge?: number, receiveAge?: number, pastMonths?: number }} params
 */
export function calcIdecoContributionDuration(params = {}) {
  const idecoRule = taxRules.ideco;
  const currentAge = clamp(
    Math.round(Number(params.currentAge ?? NISA_IDECO_DEFAULTS.currentAge) || NISA_IDECO_DEFAULTS.currentAge),
    18,
    74
  );
  const minRecAge = Math.max(idecoRule.min_receive_age, currentAge + 1);
  const receiveAge = clamp(
    Math.round(Number(params.receiveAge ?? NISA_IDECO_DEFAULTS.receiveAge) || NISA_IDECO_DEFAULTS.receiveAge),
    minRecAge,
    idecoRule.max_receive_age
  );
  const stopAge = Math.min(receiveAge, idecoRule.contribution_max_age);
  const futureYears = Math.max(0, stopAge - currentAge);
  const futureMonths = futureYears * 12;
  const pastMonths = Math.max(0, Math.round(Number(params.pastMonths ?? 0) || 0));
  const totalMonths = pastMonths + futureMonths;
  const totalWholeYears = Math.floor(totalMonths / 12);
  const totalRemMonths = totalMonths % 12;
  const deductionYears = totalMonths > 0 ? Math.ceil(totalMonths / 12) : 0;
  const nisaFutureYears = Math.max(0, receiveAge - currentAge);
  const nisaFutureMonths = nisaFutureYears * 12;

  return {
    currentAge,
    receiveAge,
    stopAge,
    pastMonths,
    futureYears,
    futureMonths,
    totalMonths,
    totalWholeYears,
    totalRemMonths,
    deductionYears,
    nisaFutureYears,
    nisaFutureMonths,
  };
}

/**
 * 積立・運用フェーズ（名目＋インフレ・コスト調整後実質価値＋NISA生涯枠上限）
 * @param {object} input
 */
export function simulateAccumulation(input) {
  const idecoRule = taxRules.ideco;
  const nisaRule = taxRules.nisa;

  const currentAge = clamp(Math.round(Number(input.currentAge ?? NISA_IDECO_DEFAULTS.currentAge)), 18, 74);
  const minRecAge = Math.max(idecoRule.min_receive_age, currentAge + 1);
  const receiveAge = clamp(
    Math.round(Number(input.receiveAge ?? NISA_IDECO_DEFAULTS.receiveAge)),
    minRecAge,
    idecoRule.max_receive_age
  );
  const annualIncomeYen = Math.max(0, Math.round(Number(input.annualIncomeYen ?? NISA_IDECO_DEFAULTS.annualIncomeYen)));

  let nisaBalance = Math.max(0, Number(input.nisaCurrentYen ?? 0));
  const initialBook =
    input.nisaUsedBookYen !== undefined
      ? Number(input.nisaUsedBookYen)
      : Math.min(nisaBalance, nisaRule.lifetime_limit_yen);
  let nisaBookUsed = clamp(initialBook, 0, nisaRule.lifetime_limit_yen);
  const nisaMonthlyCap = nisaRule.annual_limit_yen / 12;
  const nisaMonthlyInput = Math.max(0, Number(input.nisaMonthlyYen ?? 0));

  let idecoBalance = Math.max(0, Number(input.idecoCurrentYen ?? 0));
  const idecoCapStatus = validateIdecoMonthlyCap2027(input.idecoMonthlyYen ?? 0);
  const idecoMonthlyInput = idecoCapStatus.effectiveMonthlyYen;
  const idecoPastMonths =
    input.idecoPastMonths !== undefined
      ? Math.max(0, Math.round(Number(input.idecoPastMonths) || 0))
      : Math.max(0, Math.round(Number(input.idecoCurrentYears ?? 0) * 12));

  const expectedReturnPct = Number(input.expectedReturnPct ?? NISA_IDECO_DEFAULTS.expectedReturnPct);
  const trustFeePct = Math.max(0, Number(input.trustFeePct ?? NISA_IDECO_DEFAULTS.trustFeePct));
  const inflationPct = Number(input.inflationPct ?? NISA_IDECO_DEFAULTS.inflationPct);

  const netAnnualReturn = Math.max(-0.99, (expectedReturnPct - trustFeePct) / 100);
  const monthlyRate = Math.pow(1 + netAnnualReturn, 1 / 12) - 1;

  const yearsToReceive = receiveAge - currentAge;
  const totalMonths = yearsToReceive * 12;
  const contribStopAge = Math.min(receiveAge, idecoRule.contribution_max_age);

  let nisaCapReachedAge = nisaBookUsed >= nisaRule.lifetime_limit_yen ? currentAge : null;
  let nisaOverflowBudgetYen = 0;
  let nisaContributedYen = 0;
  let idecoContributedYen = 0;
  let idecoContribMonths = 0;

  const annualSavingInfo = resolveIdecoAnnualTaxSaving({
    annualIncomeYen,
    taxableIncomeYen: input.taxableIncomeYen,
    idecoAnnualYen: idecoMonthlyInput * 12,
  });
  let totalIdecoTaxSavingYen = 0;

  const yearlySnapshots = [
    {
      age: currentAge,
      nisaBalanceYen: Math.round(nisaBalance),
      idecoBalanceYen: Math.round(idecoBalance),
      totalNominalYen: Math.round(nisaBalance + idecoBalance),
      totalRealYen: Math.round(nisaBalance + idecoBalance),
    },
  ];

  for (let m = 1; m <= totalMonths; m++) {
    const ageAtStart = currentAge + (m - 1) / 12;

    // 既存残高の運用
    nisaBalance *= 1 + monthlyRate;
    idecoBalance *= 1 + monthlyRate;

    // NISA積立（生涯1,800万円・年360万円換算月30万円上限）
    const remainingLifetime = Math.max(0, nisaRule.lifetime_limit_yen - nisaBookUsed);
    const nisaContrib = Math.min(nisaMonthlyInput, nisaMonthlyCap, remainingLifetime);
    if (nisaContrib > 0) {
      nisaBalance += nisaContrib;
      nisaBookUsed += nisaContrib;
      nisaContributedYen += nisaContrib;
    }
    if (nisaMonthlyInput > nisaContrib) {
      nisaOverflowBudgetYen += nisaMonthlyInput - nisaContrib;
    }
    if (nisaCapReachedAge === null && nisaBookUsed >= nisaRule.lifetime_limit_yen - 1) {
      nisaCapReachedAge = Math.round((currentAge + m / 12) * 10) / 10;
    }

    // iDeCo積立（原則65歳未満かつ受取開始前まで）
    if (ageAtStart < contribStopAge && idecoMonthlyInput > 0) {
      idecoBalance += idecoMonthlyInput;
      idecoContributedYen += idecoMonthlyInput;
      idecoContribMonths += 1;
      totalIdecoTaxSavingYen += annualSavingInfo.annualSavingYen / 12;
    }

    if (m % 12 === 0) {
      const yr = m / 12;
      const inflFactor = Math.pow(1 + inflationPct / 100, yr);
      const totalNom = nisaBalance + idecoBalance;
      yearlySnapshots.push({
        age: currentAge + yr,
        nisaBalanceYen: Math.round(nisaBalance),
        idecoBalanceYen: Math.round(idecoBalance),
        totalNominalYen: Math.round(totalNom),
        totalRealYen: Math.round(totalNom / inflFactor),
      });
    }
  }

  const deflator = Math.pow(1 + inflationPct / 100, yearsToReceive);
  const nisaNominalYen = Math.round(nisaBalance);
  const idecoNominalYen = Math.round(idecoBalance);
  const totalNominalYen = nisaNominalYen + idecoNominalYen;

  const nisaRealYen = Math.round(nisaNominalYen / deflator);
  const idecoRealYen = Math.round(idecoNominalYen / deflator);
  const totalRealYen = Math.round(totalNominalYen / deflator);

  const idecoTotalMonths = idecoPastMonths + idecoContribMonths;
  const idecoTotalWholeYears = Math.floor(idecoTotalMonths / 12);
  const idecoTotalRemMonths = idecoTotalMonths % 12;
  const idecoDeductionYears = idecoTotalMonths > 0 ? Math.ceil(idecoTotalMonths / 12) : 0;
  const idecoTotalYears = idecoTotalMonths / 12;
  const reinvestment = simulateTaxSavingReinvestment({
    enabled: Boolean(input.reinvestTaxSaving),
    annualTaxSavingYen: annualSavingInfo.annualSavingYen,
    currentAge,
    receiveAge,
    nisaStartBookUsedYen: initialBook,
    nisaMonthlyYen: nisaMonthlyInput,
    expectedReturnPct,
    trustFeePct,
    inflationPct,
  });
  const totalNominalWithReinvestYen = totalNominalYen + reinvestment.totalEndNetYen;
  const totalRealWithReinvestYen = Math.round(totalNominalWithReinvestYen / deflator);

  return {
    currentAge,
    receiveAge,
    yearsToReceive,
    netAnnualReturnPct: Math.round(netAnnualReturn * 10000) / 100,
    nisaNominalYen,
    nisaRealYen,
    nisaBookUsedEndYen: Math.round(Math.min(nisaRule.lifetime_limit_yen, nisaBookUsed)),
    nisaContributedYen: Math.round(nisaContributedYen),
    nisaCapReachedAge,
    nisaOverflowBudgetYen: Math.round(nisaOverflowBudgetYen),
    idecoNominalYen,
    idecoRealYen,
    idecoContributedYen: Math.round(idecoContributedYen),
    idecoPastMonths,
    idecoTotalMonths,
    idecoTotalWholeYears,
    idecoTotalRemMonths,
    idecoDeductionYears,
    idecoTotalYears: Math.round(idecoTotalYears * 10) / 10,
    idecoContribMonths,
    idecoCapStatus,
    totalNominalYen,
    totalRealYen,
    reinvestment,
    totalNominalWithReinvestYen,
    totalRealWithReinvestYen,
    annualIdecoTaxSavingYen: annualSavingInfo.annualSavingYen,
    totalIdecoTaxSavingYen: Math.round(totalIdecoTaxSavingYen),
    effectiveTaxSavingRatePct: annualSavingInfo.effectiveSavingRatePct,
    deflator: Math.round(deflator * 1000) / 1000,
    yearlySnapshots,
  };
}

/**
 * ノーセル・リバランス計算（売却ゼロ・毎月の積立配分のみで目標比率へ近づける）
 * @param {Array<{ name: string, currentYen: number, targetPct: number }>} categories
 * @param {number} monthlyBudgetYen
 */
export function calculateNoSellRebalance(categories, monthlyBudgetYen) {
  const list = (Array.isArray(categories) ? categories : []).slice(0, 4).map((c) => ({
    name: String(c?.name ?? '').trim() || '未設定資産',
    currentYen: Math.max(0, Number(c?.currentYen ?? 0) || 0),
    targetPct: Math.max(0, Number(c?.targetPct ?? 0) || 0),
  }));
  const budget = Math.max(0, Math.round(Number(monthlyBudgetYen ?? 0) || 0));

  const totalCurrentYen = list.reduce((s, c) => s + c.currentYen, 0);
  const rawPctSum = Math.round(list.reduce((s, c) => s + c.targetPct, 0) * 10) / 10;
  const hasPositiveTarget = rawPctSum > 0;
  const isNormalized = hasPositiveTarget && Math.abs(rawPctSum - 100) > 0.05;

  const weights = list.map((c) => {
    if (!hasPositiveTarget) return list.length > 0 ? 1 / list.length : 0;
    return c.targetPct / rawPctSum;
  });

  const totalAfterYen = totalCurrentYen + budget;
  const deficits = list.map((c, i) => Math.max(0, totalAfterYen * weights[i] - c.currentYen));
  const sumDeficit = deficits.reduce((s, d) => s + d, 0);

  const unit = budget >= 10000 ? 100 : 1;
  const allocated = list.map(() => 0);

  if (budget > 0 && list.length > 0) {
    if (sumDeficit > 0) {
      let maxIdx = 0;
      for (let i = 0; i < list.length; i++) {
        if (deficits[i] > deficits[maxIdx]) maxIdx = i;
        if (deficits[i] > 0) {
          allocated[i] = Math.floor((budget * (deficits[i] / sumDeficit)) / unit) * unit;
        }
      }
      const assigned = allocated.reduce((s, v) => s + v, 0);
      allocated[maxIdx] += budget - assigned;
    } else {
      // 全資産が完全一致状態の場合は目標比率どおり配分
      let maxIdx = 0;
      for (let i = 0; i < list.length; i++) {
        if (weights[i] > weights[maxIdx]) maxIdx = i;
        allocated[i] = Math.floor((budget * weights[i]) / unit) * unit;
      }
      const assigned = allocated.reduce((s, v) => s + v, 0);
      allocated[maxIdx] += budget - assigned;
    }
  }

  let requiredTotalForExactMatch = totalCurrentYen;
  for (let i = 0; i < list.length; i++) {
    if (weights[i] > 0) {
      const needed = list[i].currentYen / weights[i];
      if (needed > requiredTotalForExactMatch) {
        requiredTotalForExactMatch = needed;
      }
    }
  }
  const shortfallToConverge = Math.max(0, requiredTotalForExactMatch - totalCurrentYen);
  const monthsToConverge =
    budget > 0 ? Math.ceil(shortfallToConverge / budget) : null;

  const items = list.map((c, i) => {
    const targetNormalizedPct = Math.round(weights[i] * 1000) / 10;
    const currentPct =
      totalCurrentYen > 0 ? Math.round((c.currentYen / totalCurrentYen) * 1000) / 10 : 0;
    const recommendedMonthlyYen = allocated[i];
    const afterYen = c.currentYen + recommendedMonthlyYen;
    const afterPct =
      totalAfterYen > 0 ? Math.round((afterYen / totalAfterYen) * 1000) / 10 : 0;
    const gapBeforePt = Math.round((currentPct - targetNormalizedPct) * 10) / 10;
    const gapAfterPt = Math.round((afterPct - targetNormalizedPct) * 10) / 10;
    const isOverweight = sumDeficit > 0 && deficits[i] <= 0 && c.currentYen > 0;

    return {
      name: c.name,
      currentYen: Math.round(c.currentYen),
      targetInputPct: c.targetPct,
      targetNormalizedPct,
      currentPct,
      recommendedMonthlyYen,
      afterYen: Math.round(afterYen),
      afterPct,
      gapBeforePt,
      gapAfterPt,
      isOverweight,
    };
  });

  return {
    monthlyBudgetYen: budget,
    allocatedSumYen: allocated.reduce((s, v) => s + v, 0),
    totalCurrentYen: Math.round(totalCurrentYen),
    totalAfterYen: Math.round(totalAfterYen),
    targetPctSum: rawPctSum,
    isNormalized,
    hasPositiveTarget,
    monthsToConverge,
    items,
  };
}

/**
 * iDeCo 出口受取3パターン比較（一時金・年金・併用最適化）＋令和7年度10年ルール/20年ルール対応
 * @param {object} input
 */
export function compareIdecoExitStrategies(input) {
  const rt = taxRules.retirement_income_tax;
  const idecoRule = taxRules.ideco;

  const idecoBalanceYen = Math.max(0, Math.round(Number(input.idecoBalanceYen ?? 0)));
  const idecoYears = Math.max(0, Number(input.idecoYears ?? 0));
  const receiveAge = clamp(
    Math.round(Number(input.receiveAge ?? NISA_IDECO_DEFAULTS.receiveAge)),
    idecoRule.min_receive_age,
    idecoRule.max_receive_age
  );
  const annuityYears = clamp(
    Math.round(Number(input.annuityYears ?? idecoRule.default_annuity_years)),
    5,
    20
  );
  const corpRetirementYen = Math.max(0, Math.round(Number(input.corpRetirementYen ?? 0)));
  const corpReceiveAge = clamp(
    Math.round(Number(input.corpReceiveAge ?? NISA_IDECO_DEFAULTS.corpReceiveAge)),
    50,
    80
  );
  const corpServiceYears = Math.max(0, Number(input.corpServiceYears ?? 0));
  const annualPublicPensionYen = Math.max(0, Math.round(Number(input.annualPublicPensionYen ?? 0)));
  const publicPensionStartAge = clamp(
    Math.round(Number(input.publicPensionStartAge ?? NISA_IDECO_DEFAULTS.publicPensionStartAge)),
    60,
    75
  );

  const isCorpShort = corpServiceYears > 0 && corpServiceYears <= rt.short_service_years_max;
  const corpFullDed = calcRetirementDeduction(corpServiceYears);
  const corpStandalone = calcRetirementTax(corpRetirementYen, corpFullDed, {
    isShortService: isCorpShort,
  });
  const corpStandaloneTaxYen = corpRetirementYen > 0 ? corpStandalone.totalTaxYen : 0;
  const idecoFullDed = calcRetirementDeduction(idecoYears);

  // 重複判定メタ情報
  let overlapType = 'no_corp';
  let overlapLabel = '企業退職金なし（iDeCo単独控除）';
  let overlapDetail = `iDeCo加入年数に基づく退職所得控除 ${formatMan(idecoFullDed)} を単独適用できます。`;
  let gapYears = null;

  if (corpRetirementYen > 0 && corpServiceYears > 0) {
    if (receiveAge === corpReceiveAge) {
      overlapType = 'same_year';
      gapYears = 0;
      const combYears = Math.max(corpServiceYears, idecoYears);
      overlapLabel = '同年受取（合算調整）';
      overlapDetail = `企業退職金とiDeCo一時金を同年齢（${receiveAge}歳）で受け取る場合、合算額に対し長い方の勤続/加入年数（${Math.ceil(combYears)}年）の控除 ${formatMan(calcRetirementDeduction(combYears))} が適用されます。`;
    } else if (corpReceiveAge < receiveAge) {
      gapYears = receiveAge - corpReceiveAge;
      if (gapYears >= rt.ideco_after_corporate_reset_years) {
        overlapType = 'reset_20y';
        overlapLabel = `20年ルール・リセット成立（間隔 ${gapYears}年）`;
        overlapDetail = `企業退職金（${corpReceiveAge}歳）から ${gapYears}年 空けてiDeCo（${receiveAge}歳）を受け取るため、重複調整は不要でiDeCo単独控除 ${formatMan(idecoFullDed)} が満額使えます。`;
      } else {
        overlapType = 'overlap_20y';
        const used = calcUsedYearsFromAmount(corpRetirementYen, corpServiceYears);
        const overlapY = Math.min(used, Math.ceil(corpServiceYears), Math.ceil(idecoYears));
        const adjDed = Math.max(0, idecoFullDed - calcOverlapDeduction(overlapY));
        overlapLabel = `20年ルール重複調整（間隔 ${gapYears}年 < 20年）`;
        overlapDetail = `企業退職金（${corpReceiveAge}歳）の後にiDeCo一時金（${receiveAge}歳）を受け取る間隔が ${gapYears}年 のため、重複 ${overlapY}年相当を差し引いたiDeCo控除は ${formatMan(adjDed)} になります。`;
      }
    } else {
      gapYears = corpReceiveAge - receiveAge;
      if (gapYears >= rt.corporate_after_ideco_reset_years) {
        overlapType = 'reset_10y';
        overlapLabel = `令和7年度改正 10年ルール・リセット成立（間隔 ${gapYears}年）`;
        overlapDetail = `iDeCo一時金（${receiveAge}歳）から ${gapYears}年 空けて企業退職金（${corpReceiveAge}歳）を受け取るため、10年ルールを満たし重複調整なしで双方の控除をフル活用できます。`;
      } else {
        overlapType = 'overlap_10y';
        overlapLabel = `令和7年度改正 10年ルール重複調整（間隔 ${gapYears}年 < 10年）`;
        overlapDetail = `iDeCo一時金（${receiveAge}歳）の後に企業退職金（${corpReceiveAge}歳）を受け取る間隔が ${gapYears}年 のため、企業退職金側の退職所得控除が減額調整されます。受取時期を10年以上空けるか併用受取の比較が有効です。`;
      }
    }
  }

  function evalLumpAndAnnuity(lumpInputYen) {
    const lumpYen = clamp(Math.round(lumpInputYen), 0, idecoBalanceYen);
    const annuityYen = idecoBalanceYen - lumpYen;

    let lumpIncrementalTaxYen = 0;
    let appliedIdecoDeductionYen = idecoFullDed;
    let corpAdjustedTaxYen = corpStandaloneTaxYen;

    if (lumpYen > 0) {
      if (overlapType === 'no_corp' || overlapType === 'reset_10y' || overlapType === 'reset_20y') {
        const t = calcRetirementTax(lumpYen, idecoFullDed);
        lumpIncrementalTaxYen = t.totalTaxYen;
      } else if (overlapType === 'same_year') {
        const combYears = Math.max(corpServiceYears, idecoYears);
        const combDed = calcRetirementDeduction(combYears);
        const combShort = isCorpShort && idecoYears <= rt.short_service_years_max;
        const combTax = calcRetirementTax(corpRetirementYen + lumpYen, combDed, {
          isShortService: combShort,
        });
        appliedIdecoDeductionYen = Math.max(0, combDed - corpRetirementYen);
        lumpIncrementalTaxYen = Math.max(0, combTax.totalTaxYen - corpStandaloneTaxYen);
      } else if (overlapType === 'overlap_20y') {
        const used = calcUsedYearsFromAmount(corpRetirementYen, corpServiceYears);
        const overlapY = Math.min(used, Math.ceil(corpServiceYears), Math.ceil(idecoYears));
        const adjDed = Math.max(0, idecoFullDed - calcOverlapDeduction(overlapY));
        appliedIdecoDeductionYen = adjDed;
        const t = calcRetirementTax(lumpYen, adjDed);
        lumpIncrementalTaxYen = t.totalTaxYen;
      } else if (overlapType === 'overlap_10y') {
        const idecoTax = calcRetirementTax(lumpYen, idecoFullDed);
        const used = calcUsedYearsFromAmount(lumpYen, idecoYears);
        const overlapY = Math.min(used, Math.ceil(idecoYears), Math.ceil(corpServiceYears));
        const corpAdjDed = Math.max(0, corpFullDed - calcOverlapDeduction(overlapY));
        const corpAdj = calcRetirementTax(corpRetirementYen, corpAdjDed, {
          isShortService: isCorpShort,
        });
        corpAdjustedTaxYen = corpAdj.totalTaxYen;
        lumpIncrementalTaxYen =
          idecoTax.totalTaxYen + Math.max(0, corpAdjustedTaxYen - corpStandaloneTaxYen);
      }
    }

    let annuityIncrementalTaxYen = 0;
    const annualAnnuityGrossYen = annuityYen > 0 ? annuityYen / annuityYears : 0;
    if (annuityYen > 0) {
      for (let k = 0; k < annuityYears; k++) {
        const age = receiveAge + k;
        const pub = age >= publicPensionStartAge ? annualPublicPensionYen : 0;
        const withAnnuity = calcAnnualPensionTax(pub + annualAnnuityGrossYen, age).totalTaxYen;
        const withoutAnnuity = calcAnnualPensionTax(pub, age).totalTaxYen;
        annuityIncrementalTaxYen += Math.max(0, withAnnuity - withoutAnnuity);
      }
    }

    const totalTaxYen = Math.round(lumpIncrementalTaxYen + annuityIncrementalTaxYen);
    const idecoNetYen = idecoBalanceYen - totalTaxYen;
    const lumpSumNetYen = Math.max(0, lumpYen - Math.round(lumpIncrementalTaxYen));
    const annuityTotalNetYen = Math.max(0, annuityYen - Math.round(annuityIncrementalTaxYen));
    const annuityAnnualNetYen = annuityYen > 0 ? Math.round(annuityTotalNetYen / annuityYears) : 0;

    const fee = idecoRule.payout_fee_per_transfer_yen;
    const transferCount = (lumpYen > 0 ? 1 : 0) + (annuityYen > 0 ? annuityYears : 0);
    const estimatedPayoutFeeYen = transferCount * fee;

    return {
      lumpYen,
      annuityYen,
      lumpRatioPct: idecoBalanceYen > 0 ? Math.round((lumpYen / idecoBalanceYen) * 1000) / 10 : 0,
      appliedIdecoDeductionYen: Math.round(appliedIdecoDeductionYen),
      lumpIncrementalTaxYen: Math.round(lumpIncrementalTaxYen),
      annuityIncrementalTaxYen: Math.round(annuityIncrementalTaxYen),
      corpAdjustedTaxYen: Math.round(corpAdjustedTaxYen),
      idecoIncrementalTaxYen: totalTaxYen,
      idecoNetYen: Math.round(idecoNetYen),
      lumpSumNetYen,
      annuityTotalNetYen,
      annuityAnnualNetYen,
      estimatedPayoutFeeYen,
      hasNhiImpactNote: annuityYen > 0,
    };
  }

  const lumpSumEval = evalLumpAndAnnuity(idecoBalanceYen);
  const annuityEval = evalLumpAndAnnuity(0);

  // 最適併用探索（0%, 100%, 控除枠ぴったり, 1%刻み）
  const candidates = new Set([0, idecoBalanceYen]);
  const maxFreeLump =
    overlapType === 'same_year'
      ? Math.max(0, calcRetirementDeduction(Math.max(corpServiceYears, idecoYears)) - corpRetirementYen)
      : overlapType === 'overlap_20y'
        ? lumpSumEval.appliedIdecoDeductionYen
        : idecoFullDed;
  candidates.add(clamp(Math.round(maxFreeLump), 0, idecoBalanceYen));
  if (overlapType === 'overlap_10y' && corpRetirementYen < corpFullDed) {
    candidates.add(clamp(Math.round(corpFullDed - corpRetirementYen), 0, idecoBalanceYen));
  }
  for (let p = 1; p < 100; p++) {
    candidates.add(Math.round((idecoBalanceYen * p) / 100));
  }

  let bestHybrid = lumpSumEval;
  for (const cand of candidates) {
    const res = evalLumpAndAnnuity(cand);
    if (
      res.idecoIncrementalTaxYen < bestHybrid.idecoIncrementalTaxYen ||
      (res.idecoIncrementalTaxYen === bestHybrid.idecoIncrementalTaxYen && res.lumpYen > bestHybrid.lumpYen)
    ) {
      bestHybrid = res;
    }
  }

  const strategies = [
    {
      id: 'lump_sum',
      title: 'パターン1：全額一時金受取',
      subtitle: '退職所得控除を活用・国保保険料に影響なし',
      ...lumpSumEval,
    },
    {
      id: 'annuity',
      title: `パターン2：全額年金受取（${annuityYears}年）`,
      subtitle: '公的年金等控除を毎年適用・国保等の負担増に注意',
      ...annuityEval,
    },
    {
      id: 'hybrid',
      title: 'パターン3：一時金＋年金 併用（最適配分）',
      subtitle: `一時金 ${bestHybrid.lumpRatioPct}% / 年金 ${Math.round((100 - bestHybrid.lumpRatioPct) * 10) / 10}% の手取り最大化モデル`,
      ...bestHybrid,
    },
  ];

  const maxNet = Math.max(...strategies.map((s) => s.idecoNetYen));
  const minNet = Math.min(...strategies.map((s) => s.idecoNetYen));
  let bestStrategyId = strategies[0].id;
  for (const s of strategies) {
    if (s.idecoNetYen === maxNet) {
      bestStrategyId = s.id;
      break;
    }
  }
  // 同率なら併用（最適モデル）を優先ではなく一時金優先（国保影響回避）→ hybrid は上で同率時 lump 優先済み
  const annotated = strategies.map((s) => ({
    ...s,
    diffFromBestYen: s.idecoNetYen - maxNet,
    isBest: s.id === bestStrategyId,
  }));

  return {
    idecoBalanceYen,
    receiveAge,
    annuityYears,
    corpRetirementYen,
    corpReceiveAge,
    corpServiceYears,
    corpStandaloneTaxYen,
    idecoFullDeductionYen: Math.round(idecoFullDed),
    overlapInfo: {
      type: overlapType,
      gapYears,
      label: overlapLabel,
      detail: overlapDetail,
      ruleNote: rt.overlap_rule_note,
    },
    strategies: annotated,
    bestStrategyId,
    maxSavingsVsWorstYen: Math.max(0, maxNet - minNet),
  };
}

/**
 * 老後の月次キャッシュフロー推移（公的年金＋iDeCo年金税引後＋NISA取り崩し非課税）
 * @param {object} input
 */
export function simulateRetirementCashflow(input) {
  const receiveAge = Math.round(Number(input.receiveAge ?? NISA_IDECO_DEFAULTS.receiveAge));
  const endAge = clamp(Math.round(Number(input.endAge ?? NISA_IDECO_DEFAULTS.endAge)), receiveAge + 5, 105);
  const nisaStart = Math.max(0, Number(input.nisaBalanceYen ?? 0));
  const mode = input.nisaWithdrawalMode === 'fixed' ? 'fixed' : 'rate';
  const ratePct = Math.max(0, Number(input.nisaWithdrawalRatePct ?? taxRules.nisa.default_safe_withdrawal_rate * 100));
  const fixedMonthly = Math.max(0, Number(input.nisaWithdrawalMonthlyYen ?? 0));
  const postReturnPct = Number(input.postRetirementReturnPct ?? NISA_IDECO_DEFAULTS.postRetirementReturnPct);
  const postRate = Math.max(-0.5, postReturnPct / 100);
  const annuityYears = Math.max(1, Math.round(Number(input.annuityYears ?? taxRules.ideco.default_annuity_years)));
  const annualPublicPensionYen = Math.max(0, Number(input.annualPublicPensionYen ?? 0));
  const publicPensionStartAge = Math.round(Number(input.publicPensionStartAge ?? NISA_IDECO_DEFAULTS.publicPensionStartAge));
  const strategy = input.idecoStrategy;

  const lumpSumNetYen = Math.round(strategy?.lumpSumNetYen ?? 0);
  const annuityAnnualNetYen = Math.round(strategy?.annuityAnnualNetYen ?? 0);

  let nisaBal = nisaStart;
  let nisaDepletionAge = null;
  const points = [];

  for (let age = receiveAge; age <= endAge; age++) {
    const startBal = nisaBal;
    let annualNisaDraw = 0;

    if (startBal > 0) {
      if (mode === 'rate') {
        annualNisaDraw = startBal * (ratePct / 100);
      } else {
        annualNisaDraw = Math.min(startBal, fixedMonthly * 12);
      }
      nisaBal = Math.max(0, (startBal - annualNisaDraw) * (1 + postRate));
      if (mode === 'fixed' && nisaBal <= 1 && nisaDepletionAge === null) {
        nisaDepletionAge = age;
      }
    } else if (mode === 'fixed' && nisaStart > 0 && nisaDepletionAge === null) {
      nisaDepletionAge = age;
    }

    const monthlyPublicPensionYen = age >= publicPensionStartAge ? Math.round(annualPublicPensionYen / 12) : 0;
    const monthlyIdecoAnnuityYen =
      age >= receiveAge && age < receiveAge + annuityYears ? Math.round(annuityAnnualNetYen / 12) : 0;
    const monthlyNisaYen = Math.round(annualNisaDraw / 12);
    const totalMonthlyYen = monthlyPublicPensionYen + monthlyIdecoAnnuityYen + monthlyNisaYen;

    points.push({
      age,
      monthlyPublicPensionYen,
      monthlyIdecoAnnuityYen,
      monthlyNisaYen,
      totalMonthlyYen,
      nisaEndBalanceYen: Math.round(nisaBal),
    });
  }

  const targetPoints = points.filter((p) => p.age >= 65 && p.age <= 84);
  const avgMonthlyCashflowAge65to84Yen =
    targetPoints.length > 0
      ? Math.round(targetPoints.reduce((s, p) => s + p.totalMonthlyYen, 0) / targetPoints.length)
      : 0;

  return {
    points,
    nisaDepletionAge,
    finalNisaBalanceYen: Math.round(nisaBal),
    avgMonthlyCashflowAge65to84Yen,
    lumpSumNetYen,
    lumpSumMonthly25yRefYen: Math.round(lumpSumNetYen / 300),
  };
}

export const ASSET_EXPECTED_RETURNS_PCT = {
  equity: 6.0,
  reit: 4.5,
  bond: 2.0,
  cash: 0.2,
};

export const LIFECYCLE_ALLOCATION_PRESETS = {
  age20_30: {
    id: 'age20_30',
    label: '20〜30代（成長重視）',
    shortLabel: '20〜30代',
    equity: 70,
    bond: 15,
    reit: 10,
    cash: 5,
  },
  age40: {
    id: 'age40',
    label: '40代（バランス標準）',
    shortLabel: '40代（現金5%込）',
    equity: 55,
    bond: 27.5,
    reit: 12.5,
    cash: 5,
  },
  age50: {
    id: 'age50',
    label: '50代（守り強化）',
    shortLabel: '50代',
    equity: 45,
    bond: 37.5,
    reit: 12.5,
    cash: 5,
  },
  age60: {
    id: 'age60',
    label: '60代〜（取り崩し期）',
    shortLabel: '60代〜',
    equity: 35,
    bond: 40,
    reit: 15,
    cash: 10,
  },
};

export const GEOPOLITICAL_STRESS_SCENARIOS = {
  mild: {
    id: 'mild',
    label: '警戒水準（VIX 20〜30相当）',
    description: '一時的な地政学緊張・リスクオフ局面を想定',
    shocks: { equity: -0.15, reit: -0.10, bond: 0.01, cash: 0.0 },
  },
  severe: {
    id: 'severe',
    label: '大規模ショック（VIX 30超相当）',
    description: '世界的リスク回避・株式急落と安全資産への逃避を想定',
    shocks: { equity: -0.35, reit: -0.25, bond: 0.02, cash: 0.0 },
  },
  stagflation: {
    id: 'stagflation',
    label: '資源高・インフレ同時ショック',
    description: 'エネルギー高・金利上昇に伴う株・債券の同時下落を想定',
    shocks: { equity: -0.25, reit: -0.20, bond: -0.10, cash: 0.0 },
  },
};

/**
 * 4資産配分（%）を合計100%へ正規化
 * @param {{ equity?: number, bond?: number, reit?: number, cash?: number }} allocation
 */
export function normalizeAllocation(allocation) {
  const eq = Math.max(0, Number(allocation?.equity ?? 0) || 0);
  const bd = Math.max(0, Number(allocation?.bond ?? 0) || 0);
  const rt = Math.max(0, Number(allocation?.reit ?? 0) || 0);
  const cs = Math.max(0, Number(allocation?.cash ?? 0) || 0);
  const rawSum = eq + bd + rt + cs;

  if (rawSum <= 0) {
    const def = LIFECYCLE_ALLOCATION_PRESETS.age40;
    return {
      equity: def.equity,
      bond: def.bond,
      reit: def.reit,
      cash: def.cash,
      rawSumPct: 0,
      isNormalized: true,
    };
  }

  const isNormalized = Math.abs(rawSum - 100) > 0.05;
  const equity = Math.round((eq / rawSum) * 1000) / 10;
  const bond = Math.round((bd / rawSum) * 1000) / 10;
  const reit = Math.round((rt / rawSum) * 1000) / 10;
  const cash = Math.round((100 - equity - bond - reit) * 10) / 10;

  return {
    equity,
    bond,
    reit,
    cash: Math.max(0, cash),
    rawSumPct: Math.round(rawSum * 10) / 10,
    isNormalized,
  };
}

/**
 * 投資口座内3資産比率（株式・債券・REIT＝100%）と口座外の手元現金積立（円）から
 * 家計全体（4資産）の実効比率を算出する
 * @param {{ equity?: number, bond?: number, reit?: number, investMonthlyYen?: number, cashMonthlyYen?: number }} params
 */
export function combineInvestAndCashAllocation(params = {}) {
  const eqRaw = Math.max(0, Number(params.equity ?? 0) || 0);
  const bdRaw = Math.max(0, Number(params.bond ?? 0) || 0);
  const rtRaw = Math.max(0, Number(params.reit ?? 0) || 0);
  const rawSum = eqRaw + bdRaw + rtRaw;

  let invEq;
  let invBd;
  let invRt;
  let isNormalized;
  if (rawSum <= 0) {
    invEq = 58;
    invBd = 29;
    invRt = 13;
    isNormalized = true;
  } else {
    isNormalized = Math.abs(rawSum - 100) > 0.05;
    invEq = Math.round((eqRaw / rawSum) * 1000) / 10;
    invBd = Math.round((bdRaw / rawSum) * 1000) / 10;
    invRt = Math.max(0, Math.round((100 - invEq - invBd) * 10) / 10);
  }

  const investMonthlyYen = Math.max(0, Math.round(Number(params.investMonthlyYen ?? 0) || 0));
  const cashMonthlyYen = Math.max(0, Math.round(Number(params.cashMonthlyYen ?? 0) || 0));
  const totalMonthlyYen = investMonthlyYen + cashMonthlyYen;

  let household;
  if (totalMonthlyYen <= 0 || cashMonthlyYen <= 0) {
    household = { equity: invEq, bond: invBd, reit: invRt, cash: 0 };
  } else if (investMonthlyYen <= 0) {
    household = { equity: 0, bond: 0, reit: 0, cash: 100 };
  } else {
    const cashPct = Math.round((cashMonthlyYen / totalMonthlyYen) * 1000) / 10;
    const investShare = Math.max(0, Math.round((100 - cashPct) * 10) / 10);
    const eq = Math.round((investShare * (invEq / 100)) * 10) / 10;
    const bd = Math.round((investShare * (invBd / 100)) * 10) / 10;
    const rt = Math.max(0, Math.round((investShare - eq - bd) * 10) / 10);
    household = { equity: eq, bond: bd, reit: rt, cash: cashPct };
  }

  return {
    invest: {
      equity: invEq,
      bond: invBd,
      reit: invRt,
      rawSumPct: Math.round(rawSum * 10) / 10,
      isNormalized,
    },
    household,
    investMonthlyYen,
    cashMonthlyYen,
    totalMonthlyYen,
  };
}

/**
 * 4資産配分に応じた長期一般的な想定年率リターン（目安・名目%）を算出
 * @param {{ equity?: number, bond?: number, reit?: number, cash?: number }} allocation
 * @returns {number}
 */
export function estimatePortfolioExpectedReturn(allocation) {
  const norm = normalizeAllocation(allocation);
  const weighted =
    (norm.equity * ASSET_EXPECTED_RETURNS_PCT.equity +
      norm.bond * ASSET_EXPECTED_RETURNS_PCT.bond +
      norm.reit * ASSET_EXPECTED_RETURNS_PCT.reit +
      norm.cash * ASSET_EXPECTED_RETURNS_PCT.cash) /
    100;
  return Math.round(weighted * 100) / 100;
}

/**
 * 口座別の毎月積立振り分けプラン（NISA＝株式優先 / iDeCo＝債券・REIT調整 / 手元現金＝預金確保）
 * @param {{ nisaMonthlyYen?: number, idecoMonthlyYen?: number, cashMonthlyYen?: number, allocation?: { equity?: number, bond?: number, reit?: number, cash?: number } }} params
 */
export function buildMonthlyAllocationPlan(params) {
  const nisaCap = Math.max(0, Math.round(Number(params?.nisaMonthlyYen ?? 0) || 0));
  const idecoCap = Math.max(0, Math.round(Number(params?.idecoMonthlyYen ?? 0) || 0));
  const cashCap = Math.max(0, Math.round(Number(params?.cashMonthlyYen ?? 0) || 0));
  const totalMonthlyYen = nisaCap + idecoCap + cashCap;
  const norm = normalizeAllocation(params?.allocation);

  const recommendedCashMonthlyYen = Math.round((totalMonthlyYen * norm.cash) / 100);
  const cashGapYen = cashCap - recommendedCashMonthlyYen;

  // 投資口座（NISA + iDeCo）の資金を株式・債券・REITへ按分（現金は手元預金で確保）
  const investCap = nisaCap + idecoCap;
  const investPctSum = norm.equity + norm.bond + norm.reit;
  const targetInvest = { equity: 0, bond: 0, reit: 0 };

  if (investCap > 0) {
    if (investPctSum > 0) {
      targetInvest.equity = Math.round((investCap * norm.equity) / investPctSum);
      targetInvest.bond = Math.round((investCap * norm.bond) / investPctSum);
      targetInvest.reit = Math.max(0, investCap - targetInvest.equity - targetInvest.bond);
      // 丸め誤差で合計がずれた場合は最大ウェイトへ調整
      const diff = investCap - (targetInvest.equity + targetInvest.bond + targetInvest.reit);
      if (diff !== 0) {
        if (norm.equity >= norm.bond && norm.equity >= norm.reit) targetInvest.equity += diff;
        else if (norm.bond >= norm.reit) targetInvest.bond += diff;
        else targetInvest.reit += diff;
      }
    } else {
      targetInvest.equity = investCap;
    }
  }

  // NISA: 成長期待の高い株式を優先 -> REIT -> 債券の順で充填
  const nisa = { equity: 0, bond: 0, reit: 0, cash: 0, total: nisaCap };
  let nisaRem = nisaCap;
  const takeNisa = (key) => {
    const amt = Math.min(nisaRem, targetInvest[key]);
    nisa[key] = amt;
    targetInvest[key] -= amt;
    nisaRem -= amt;
  };
  takeNisa('equity');
  takeNisa('reit');
  takeNisa('bond');

  // iDeCo: 残余の債券 -> REIT -> 株式の順で充填（非課税スイッチング調整枠）
  const ideco = {
    equity: targetInvest.equity,
    bond: targetInvest.bond,
    reit: targetInvest.reit,
    cash: 0,
    total: idecoCap,
  };

  // 手元現金口座: 全額を現金枠で確保
  const cash = { equity: 0, bond: 0, reit: 0, cash: cashCap, total: cashCap };

  return {
    totalMonthlyYen,
    normalizedAllocation: norm,
    recommendedCashMonthlyYen,
    cashGapYen,
    accounts: { nisa, ideco, cash },
    totalsByAsset: {
      equity: nisa.equity + ideco.equity,
      bond: nisa.bond + ideco.bond,
      reit: nisa.reit + ideco.reit,
      cash: cashCap,
    },
  };
}

/**
 * 地政学ショック・ストレステスト（3シナリオ下落試算＋株式100%比較＋比率ズレ）
 * @param {{ baseAssetsYen?: number, allocation?: { equity?: number, bond?: number, reit?: number, cash?: number }, scenario?: string }} params
 */
export function simulateGeopoliticalStress(params) {
  const baseAssetsYen = Math.max(0, Math.round(Number(params?.baseAssetsYen ?? 0) || 0));
  const norm = normalizeAllocation(params?.allocation);
  const scenarioKey =
    params?.scenario && Object.prototype.hasOwnProperty.call(GEOPOLITICAL_STRESS_SCENARIOS, params.scenario)
      ? params.scenario
      : 'severe';
  const sc = GEOPOLITICAL_STRESS_SCENARIOS[scenarioKey];

  const startYen = {
    equity: (baseAssetsYen * norm.equity) / 100,
    bond: (baseAssetsYen * norm.bond) / 100,
    reit: (baseAssetsYen * norm.reit) / 100,
    cash: (baseAssetsYen * norm.cash) / 100,
  };
  const endYen = {
    equity: startYen.equity * (1 + sc.shocks.equity),
    bond: startYen.bond * (1 + sc.shocks.bond),
    reit: startYen.reit * (1 + sc.shocks.reit),
    cash: startYen.cash * (1 + sc.shocks.cash),
  };

  const portfolioAfterYen = Math.round(endYen.equity + endYen.bond + endYen.reit + endYen.cash);
  const portfolioLossYen = Math.max(0, baseAssetsYen - portfolioAfterYen);
  const weightedChange =
    (norm.equity * sc.shocks.equity +
      norm.bond * sc.shocks.bond +
      norm.reit * sc.shocks.reit +
      norm.cash * sc.shocks.cash) /
    100;
  const portfolioDrawdownPct = Math.round(weightedChange * 1000) / 10;

  const equity100AfterYen = Math.round(baseAssetsYen * (1 + sc.shocks.equity));
  const equity100LossYen = Math.max(0, baseAssetsYen - equity100AfterYen);
  const equity100DrawdownPct = Math.round(sc.shocks.equity * 1000) / 10;

  const cushionDefenseYen = Math.max(0, equity100LossYen - portfolioLossYen);

  let postAllocationPct = { equity: norm.equity, bond: norm.bond, reit: norm.reit, cash: norm.cash };
  if (portfolioAfterYen > 0) {
    const eqP = Math.round((endYen.equity / portfolioAfterYen) * 1000) / 10;
    const bdP = Math.round((endYen.bond / portfolioAfterYen) * 1000) / 10;
    const rtP = Math.round((endYen.reit / portfolioAfterYen) * 1000) / 10;
    const csP = Math.max(0, Math.round((100 - eqP - bdP - rtP) * 10) / 10);
    postAllocationPct = { equity: eqP, bond: bdP, reit: rtP, cash: csP };
  }

  const allocationDriftPt = {
    equity: Math.round((postAllocationPct.equity - norm.equity) * 10) / 10,
    bond: Math.round((postAllocationPct.bond - norm.bond) * 10) / 10,
    reit: Math.round((postAllocationPct.reit - norm.reit) * 10) / 10,
    cash: Math.round((postAllocationPct.cash - norm.cash) * 10) / 10,
  };

  return {
    scenarioId: sc.id,
    scenarioLabel: sc.label,
    scenarioDescription: sc.description,
    baseAssetsYen,
    portfolioDrawdownPct,
    portfolioLossYen,
    portfolioAfterYen,
    equity100DrawdownPct,
    equity100LossYen,
    equity100AfterYen,
    cushionDefenseYen,
    postAllocationPct,
    allocationDriftPt,
  };
}

/**
 * VIX指数（恐怖指数）の水準自動判定
 * @param {number|null|undefined} vix
 * @returns {{ status: 'unknown'|'normal'|'caution'|'shock', label: string }}
 */
export function classifyVixStatus(vix) {
  if (vix === null || vix === undefined || !Number.isFinite(vix)) {
    return { status: 'unknown', label: '取得中' };
  }
  if (vix < 20) return { status: 'normal', label: '平常水準' };
  if (vix < 30) return { status: 'caution', label: '警戒水準' };
  return { status: 'shock', label: 'ショック水準' };
}

export const IDECO_CONTRIBUTION_TIERS = [5000, 12000, 20000, 23000, 62000, 75000];
export const DEFAULT_IDECO_ANNUAL_FEE_YEN = 2052;

/**
 * iDeCo 掛金別 節税メリット比較（2027年1月改正上限対応6水準＋現在選択掛金の実質負担サマリー）
 * @param {{ annualIncomeMan?: number, taxableIncomeMan?: number, currentAge?: number, endAge?: number, currentMonthlyYen?: number }} params
 */
export function compareIdecoContributionTiers(params) {
  const annualIncomeMan = Math.max(0, Number(params?.annualIncomeMan ?? NISA_IDECO_DEFAULTS.annualIncomeYen / 10000) || 0);
  const annualIncomeYen = Math.round(annualIncomeMan * 10000);
  const hasTaxableOverride =
    params?.taxableIncomeMan !== undefined &&
    params?.taxableIncomeMan !== null &&
    Number.isFinite(Number(params.taxableIncomeMan));
  const taxableIncomeYen = hasTaxableOverride
    ? Math.max(0, Math.round(Number(params.taxableIncomeMan) * 10000))
    : undefined;
  const currentAge = clamp(Math.round(Number(params?.currentAge ?? NISA_IDECO_DEFAULTS.currentAge) || NISA_IDECO_DEFAULTS.currentAge), 18, 74);
  const targetEndAge = clamp(Math.round(Number(params?.endAge ?? NISA_IDECO_DEFAULTS.receiveAge) || NISA_IDECO_DEFAULTS.receiveAge), currentAge, taxRules.ideco.max_receive_age);
  const contribStopAge = Math.min(targetEndAge, taxRules.ideco.contribution_max_age);
  const contribYears = Math.max(0, contribStopAge - currentAge);
  const capStatus = validateIdecoMonthlyCap2027(params?.currentMonthlyYen ?? 0);
  const currentMonthlyYen = capStatus.effectiveMonthlyYen;

  let closestTier = IDECO_CONTRIBUTION_TIERS[0];
  let minDiff = Math.abs(currentMonthlyYen - closestTier);
  for (const t of IDECO_CONTRIBUTION_TIERS) {
    const diff = Math.abs(currentMonthlyYen - t);
    if (diff < minDiff) {
      minDiff = diff;
      closestTier = t;
    }
  }

  const buildRow = (monthlyYen) => {
    const annualYen = monthlyYen * 12;
    const saving = resolveIdecoAnnualTaxSaving({
      annualIncomeYen,
      taxableIncomeYen,
      idecoAnnualYen: annualYen,
    });
    const monthlyTaxSavingYen = Math.round(saving.annualSavingYen / 12);
    const effectiveMonthlyBurdenYen = Math.max(0, monthlyYen - monthlyTaxSavingYen);
    const effectiveDiscountPct =
      annualYen > 0 ? Math.round((saving.annualSavingYen / annualYen) * 1000) / 10 : 0;
    const cumulativeTaxSavingYen = Math.round(saving.annualSavingYen * contribYears);

    return {
      monthlyYen,
      annualYen,
      incomeTaxSavingAnnualYen: saving.incomeTaxSavingYen,
      residentTaxSavingAnnualYen: saving.residentTaxSavingYen,
      totalTaxSavingAnnualYen: saving.annualSavingYen,
      monthlyTaxSavingYen,
      effectiveMonthlyBurdenYen,
      effectiveDiscountPct,
      cumulativeTaxSavingYen,
      isCurrent: monthlyYen === currentMonthlyYen,
      isClosest: monthlyYen === closestTier,
    };
  };

  const tiers = IDECO_CONTRIBUTION_TIERS.map(buildRow);
  const currentSummary = buildRow(currentMonthlyYen);
  const maxAnnualSavingYen = Math.max(0, ...tiers.map((t) => t.totalTaxSavingAnnualYen));

  return {
    annualIncomeMan,
    currentAge,
    contribStopAge,
    contribYears,
    currentMonthlyYen,
    capStatus,
    maxAnnualSavingYen,
    currentSummary,
    tiers,
  };
}

/**
 * iDeCo 正味トータル節税収支（入口＋運用中 − 出口課税 − 口座管理手数料）
 * @param {{ entryTaxSavingYen?: number, idecoGainYen?: number, optimalExitTaxYen?: number, contributeYears?: number, annualAccountFeeYen?: number }} params
 */
export function calculateIdecoNetTaxBenefit(params) {
  const entryTaxSavingYen = Math.max(0, Math.round(Number(params?.entryTaxSavingYen ?? 0) || 0));
  const idecoGainYen = Math.max(0, Math.round(Number(params?.idecoGainYen ?? 0) || 0));
  const capitalGainsTaxRate = taxRules.nisa.capital_gains_tax_rate;
  const growthTaxSavingYen = Math.round(idecoGainYen * capitalGainsTaxRate);
  const exitTaxYen = Math.max(0, Math.round(Number(params?.optimalExitTaxYen ?? 0) || 0));
  const contributeYears = Math.max(0, Number(params?.contributeYears ?? 0) || 0);
  const annualAccountFeeYen = Math.max(
    0,
    Math.round(Number(params?.annualAccountFeeYen ?? DEFAULT_IDECO_ANNUAL_FEE_YEN) || 0)
  );
  const accountFeeTotalYen = Math.round(annualAccountFeeYen * contributeYears);
  const totalPlusYen = entryTaxSavingYen + growthTaxSavingYen;
  const totalMinusYen = exitTaxYen + accountFeeTotalYen;
  const netTaxBenefitYen = totalPlusYen - totalMinusYen;

  return {
    entryTaxSavingYen,
    idecoGainYen,
    capitalGainsTaxRate,
    growthTaxSavingYen,
    exitTaxYen,
    contributeYears: Math.round(contributeYears * 10) / 10,
    annualAccountFeeYen,
    accountFeeTotalYen,
    totalPlusYen,
    totalMinusYen,
    netTaxBenefitYen,
  };
}

/**
 * これまでの実績（過去分の運用損益・過去iDeCo所得控除節税・過去運用益非課税メリット概算）
 * @param {{
 *   accountMode?: 'nisa' | 'ideco' | 'both',
 *   nisaCurrentMan?: number,
 *   nisaMonthlyMan?: number,
 *   nisaPastMonths?: number,
 *   nisaPastPrincipalMan?: number,
 *   idecoCurrentMan?: number,
 *   idecoMonthlyYen?: number,
 *   idecoPastMonths?: number,
 *   idecoPastPrincipalMan?: number,
 *   annualIdecoTaxSavingYen?: number,
 * }} params
 */
export function estimatePastBenefit(params = {}) {
  const accountMode =
    params.accountMode === 'nisa' || params.accountMode === 'ideco' ? params.accountMode : 'both';
  const useNisa = accountMode !== 'ideco';
  const useIdeco = accountMode !== 'nisa';

  const nPastMo = useNisa ? Math.max(0, Math.round(Number(params.nisaPastMonths ?? 0) || 0)) : 0;
  const iPastMo = useIdeco ? Math.max(0, Math.round(Number(params.idecoPastMonths ?? 0) || 0)) : 0;

  const hasNisaPrincipalOverride =
    useNisa &&
    params.nisaPastPrincipalMan !== undefined &&
    params.nisaPastPrincipalMan !== null &&
    Number.isFinite(Number(params.nisaPastPrincipalMan));
  const hasIdecoPrincipalOverride =
    useIdeco &&
    params.idecoPastPrincipalMan !== undefined &&
    params.idecoPastPrincipalMan !== null &&
    Number.isFinite(Number(params.idecoPastPrincipalMan));

  const nisaBalYen = useNisa ? Math.max(0, Math.round((Number(params.nisaCurrentMan ?? 0) || 0) * 10000)) : 0;
  const idecoBalYen = useIdeco ? Math.max(0, Math.round((Number(params.idecoCurrentMan ?? 0) || 0) * 10000)) : 0;

  const nisaPrincipalYen = hasNisaPrincipalOverride
    ? Math.max(0, Math.round(Number(params.nisaPastPrincipalMan) * 10000))
    : nPastMo > 0
      ? Math.max(0, Math.round((Number(params.nisaMonthlyMan ?? 0) || 0) * 10000 * nPastMo))
      : 0;
  const idecoPrincipalYen = hasIdecoPrincipalOverride
    ? Math.max(0, Math.round(Number(params.idecoPastPrincipalMan) * 10000))
    : iPastMo > 0
      ? Math.max(0, Math.round((Number(params.idecoMonthlyYen ?? 0) || 0) * iPastMo))
      : 0;

  const nisaGainYen = useNisa && (nPastMo > 0 || hasNisaPrincipalOverride) ? nisaBalYen - nisaPrincipalYen : 0;
  const idecoGainYen = useIdeco && (iPastMo > 0 || hasIdecoPrincipalOverride) ? idecoBalYen - idecoPrincipalYen : 0;

  const taxRate = taxRules.nisa.capital_gains_tax_rate;
  const pastGrowthTaxSavedYen =
    Math.round(Math.max(0, nisaGainYen) * taxRate) + Math.round(Math.max(0, idecoGainYen) * taxRate);
  const pastIdecoTaxSavingYen =
    iPastMo > 0
      ? Math.round(Math.max(0, Number(params.annualIdecoTaxSavingYen ?? 0) || 0) * (iPastMo / 12))
      : 0;

  const totalPrincipalYen = nisaPrincipalYen + idecoPrincipalYen;
  const totalGainYen = nisaGainYen + idecoGainYen;
  const pastTotalTaxBenefitYen = pastIdecoTaxSavingYen + pastGrowthTaxSavedYen;
  const hasPastRecord = nPastMo > 0 || iPastMo > 0;

  return {
    hasPastRecord,
    nisaPastMonths: nPastMo,
    idecoPastMonths: iPastMo,
    nisaPrincipalYen,
    idecoPrincipalYen,
    totalPrincipalYen,
    nisaGainYen,
    idecoGainYen,
    totalGainYen,
    pastGrowthTaxSavedYen,
    pastIdecoTaxSavingYen,
    pastTotalTaxBenefitYen,
  };
}

/**
 * 試算結果の4軸客観的まとめ＋優先確認ポイント（特定商品推奨・売買指示なし）
 * @param {{
 *   accountMode?: 'nisa' | 'ideco' | 'both',
 *   costRatePct?: number,
 *   pdfSummary?: { averageCostPct?: number | null, highCostCount?: number, compoundImpact20y?: { diffPct?: number | null } | null, impact20yDragPct?: number | null } | null,
 *   nisaGainYen?: number,
 *   cashflow?: { nisaDepletionAge?: number | null, finalNisaBalanceYen?: number, avgMonthlyCashflowAge65to84Yen?: number } | null,
 *   totalNominalYen?: number,
 *   totalRealYen?: number,
 *   inflationPct?: number,
 *   receiveAge?: number,
 *   baseAssetsForCostYen?: number,
 *   cashMonthlyYen?: number,
 *   pastBenefit?: ReturnType<typeof estimatePastBenefit> | null,
 *   idecoMonthlyYen?: number,
 *   annualIncomeMan?: number,
 *   netTaxBenefit?: { netTaxBenefitYen?: number } | null,
 *   currentTierSummary?: { effectiveMonthlyBurdenYen?: number, effectiveDiscountPct?: number } | null,
 *   allocation?: { equity?: number, bond?: number, reit?: number, cash?: number } | null,
 *   stressSevere?: { portfolioLossYen?: number, portfolioDrawdownPct?: number, cushionDefenseYen?: number } | null,
 *   exitComparison?: { bestStrategyId?: string, maxSavingsVsWorstYen?: number, strategies?: Array<{ id: string, title: string, idecoNetYen: number }>, overlapInfo?: { type?: string, label?: string } } | null,
 * }} params
 */
export function buildObjectiveSummary(params = {}) {
  const accountMode =
    params.accountMode === 'nisa' || params.accountMode === 'ideco' ? params.accountMode : 'both';
  const pdfSummary = params.pdfSummary ?? null;
  const hasPdfCost = pdfSummary !== null && Number.isFinite(pdfSummary?.averageCostPct);
  const effectiveCostPct = hasPdfCost
    ? Math.max(0, Number(pdfSummary.averageCostPct))
    : Math.max(0, Number(params.costRatePct ?? 0) || 0);
  const costSourceLabel = hasPdfCost ? 'PDF読取平均' : '設定コスト';

  const base20 = Math.pow(1 + 0.05 - 0.001, 20);
  const curr20 = Math.pow(1 + 0.05 - effectiveCostPct / 100, 20);
  const computedDragPct = Math.round(((base20 - curr20) / base20) * 1000) / 10;
  const dragPct = Number.isFinite(pdfSummary?.compoundImpact20y?.diffPct)
    ? Math.round(Number(pdfSummary.compoundImpact20y.diffPct) * 10) / 10
    : Number.isFinite(pdfSummary?.impact20yDragPct)
      ? Math.round(Number(pdfSummary.impact20yDragPct) * 10) / 10
      : computedDragPct;
  const dragLabel =
    dragPct > 0
      ? `年0.10%水準比で20年複利の理論差 -${dragPct.toFixed(1)}%`
      : dragPct < 0
        ? `年0.10%水準比で20年複利の理論差 +${Math.abs(dragPct).toFixed(1)}%`
        : '年0.10%水準と同等（20年理論差 0.0%）';

  const pdfHighCount = Number(pdfSummary?.highCostCount ?? 0) || 0;
  let costAxis;
  if (effectiveCostPct < 0.5) {
    costAxis = {
      axis: 'cost',
      title: 'コスト水準',
      status: 'good',
      badge: '低コスト帯',
      headline: `${costSourceLabel} ${effectiveCostPct.toFixed(3)}%（低コスト水準）`,
      detail: `${dragLabel}。長期複利の負荷が低く抑えられた条件です。${pdfHighCount > 0 ? `（読取PDF内に年1.0%以上が ${pdfHighCount}本 含まれます）` : ''}`,
      checkSummary: '',
    };
  } else if (effectiveCostPct < 1.0) {
    costAxis = {
      axis: 'cost',
      title: 'コスト水準',
      status: 'check',
      badge: '確認ポイント',
      headline: `${costSourceLabel} ${effectiveCostPct.toFixed(3)}%（中コスト帯）`,
      detail: `${dragLabel}。長期保有では年率0.10%水準とのコスト差が複利で積み上がるため、運用方針と費用の釣り合い確認が目安となります。`,
      checkSummary: `コスト水準（${effectiveCostPct.toFixed(3)}%・20年差${dragPct > 0 ? `-${dragPct.toFixed(1)}%` : `${dragPct.toFixed(1)}%`}）`,
    };
  } else {
    costAxis = {
      axis: 'cost',
      title: 'コスト水準',
      status: 'check',
      badge: '高コスト帯',
      headline: `${costSourceLabel} ${effectiveCostPct.toFixed(3)}%（高コスト帯）`,
      detail: `${dragLabel}。年1.0%以上のコスト帯であり長期複利への影響が大きい水準です。アクティブ運用方針等との整合性確認が目安となります。`,
      checkSummary: `高コスト帯（${effectiveCostPct.toFixed(3)}%・長期複利への影響確認）`,
    };
  }

  // 2. 税制メリット（NISAのみ時は運用益非課税メリット / iDeCo・両方はiDeCo節税・枠活用）
  let taxAxis;
  if (accountMode === 'nisa') {
    const nisaGainYen = Math.max(0, Math.round(Number(params.nisaGainYen ?? 0) || 0));
    const nisaTaxSavedYen = Math.round(nisaGainYen * taxRules.nisa.capital_gains_tax_rate);
    if (nisaTaxSavedYen > 0) {
      taxAxis = {
        axis: 'tax',
        title: 'NISA 非課税メリット',
        status: 'good',
        badge: '非課税メリット',
        headline: `運用益の非課税メリット +${formatMan(nisaTaxSavedYen)}`,
        detail: `想定運用益 ${formatMan(nisaGainYen)} に対する課税口座比（${(taxRules.nisa.capital_gains_tax_rate * 100).toFixed(3)}%）の軽減目安です。売却益・分配金を非課税で活用できる設計です。`,
        checkSummary: '',
      };
    } else {
      taxAxis = {
        axis: 'tax',
        title: 'NISA 非課税メリット',
        status: 'info',
        badge: '積立設定を確認',
        headline: '運用益の試算額 0.0万円',
        detail: '現在の入力条件では運用益が発生していない試算です。残高・積立額・運用期間・想定リターンの条件をご確認ください。',
        checkSummary: '',
      };
    }
  } else {
    const idecoMonthlyYen = Math.max(0, Math.round(Number(params.idecoMonthlyYen ?? 0) || 0));
    const annualIncomeMan = Math.max(0, Number(params.annualIncomeMan ?? 0) || 0);
    const netBenefitYen = Math.round(Number(params.netTaxBenefit?.netTaxBenefitYen ?? 0) || 0);
    const burdenYen = Math.max(
      0,
      Math.round(Number(params.currentTierSummary?.effectiveMonthlyBurdenYen ?? idecoMonthlyYen) || 0)
    );
    const discountPct = Number(params.currentTierSummary?.effectiveDiscountPct ?? 0) || 0;

    const hasTaxableIncome =
      params.taxableIncomeMan !== undefined && params.taxableIncomeMan !== null
        ? Number(params.taxableIncomeMan) > 0
        : annualIncomeMan >= 300;
    const incomeBasisLabel =
      params.taxableIncomeMan !== undefined && params.taxableIncomeMan !== null
        ? `課税所得 ${Math.round(Number(params.taxableIncomeMan))}万円水準`
        : `年収 ${Math.round(annualIncomeMan)}万円水準`;

    if (idecoMonthlyYen > 0 && netBenefitYen > 0) {
      taxAxis = {
        axis: 'tax',
        title: 'iDeCo 節税・枠活用',
        status: 'good',
        badge: '節税メリットあり',
        headline: `正味トータル税制メリット +${formatMan(netBenefitYen)}`,
        detail: `月 ${formatYen(idecoMonthlyYen)} 拠出時の実質月額負担は ${formatYen(burdenYen)}（約${discountPct.toFixed(1)}%オフ目安）。入口・運用中・出口・手数料の通算でプラス試算です。`,
        checkSummary: '',
      };
    } else if (idecoMonthlyYen === 0 && hasTaxableIncome) {
      taxAxis = {
        axis: 'tax',
        title: 'iDeCo 節税・枠活用',
        status: 'check',
        badge: '活用余地あり',
        headline: `掛金0円（${incomeBasisLabel}）`,
        detail: '現在の所得水準は課税所得が生じる前提のため、iDeCoの掛金所得控除による税負担軽減を試算比較する余地があります。',
        checkSummary: 'iDeCo所得控除の活用余地（掛金0円→試算比較）',
      };
    } else {
      taxAxis = {
        axis: 'tax',
        title: 'iDeCo 節税・枠活用',
        status: 'info',
        badge: 'NISA優先検討',
        headline:
          idecoMonthlyYen > 0
            ? `正味メリット ${netBenefitYen === 0 ? '±0.0万円' : `-${formatMan(Math.abs(netBenefitYen))}`}`
            : '所得控除メリットが限定的な水準',
        detail: '入口の所得控除メリットが限定的な条件です。資金の引き出し自由度が高いNISAとのバランス比較が検討材料になります。',
        checkSummary: '',
      };
    }
  }

  // 3. 暴落耐性・配分バランス
  const norm = normalizeAllocation(params.allocation);
  const severe =
    params.stressSevere ??
    simulateGeopoliticalStress({ baseAssetsYen: 0, allocation: norm, scenario: 'severe' });
  const cushionRatioPct = Math.round((norm.bond + norm.cash) * 10) / 10;
  const lossYen = Math.max(0, Math.round(Number(severe.portfolioLossYen ?? 0) || 0));
  const defenseYen = Math.max(0, Math.round(Number(severe.cushionDefenseYen ?? 0) || 0));
  const hasCushion = cushionRatioPct >= 20 && norm.cash >= 5;

  const resilienceAxis = hasCushion
    ? {
        axis: 'resilience',
        title: '暴落耐性・配分バランス',
        status: 'good',
        badge: 'クッション機能',
        headline: `大規模ショック時 -${formatMan(lossYen)}（株式100%比 ${formatMan(defenseYen)}抑制）`,
        detail: `債券＋現金比率 ${cushionRatioPct.toFixed(1)}%（うち現金 ${norm.cash.toFixed(1)}%）。過去の急落水準を当てはめた試算で変動幅を和らげる構造です。`,
        checkSummary: '',
      }
    : {
        axis: 'resilience',
        title: '暴落耐性・配分バランス',
        status: 'check',
        badge: '変動幅に注意',
        headline: `大規模ショック時 -${formatMan(lossYen)}（株式100%比 ${formatMan(defenseYen)}抑制）`,
        detail: `債券＋現金比率 ${cushionRatioPct.toFixed(1)}%（現金 ${norm.cash.toFixed(1)}%）。株式への偏りまたは現金0%のため、現金5%〜や債券を加えた耐性比較が目安となります。`,
        checkSummary: `配分の変動幅（現金${norm.cash.toFixed(1)}%・債券+現金${cushionRatioPct.toFixed(1)}%）`,
      };

  // 4. 出口（NISAのみ時は取り崩し持続性 / iDeCo・両方はiDeCo受取方法比較）
  let exitAxis;
  if (accountMode === 'nisa') {
    const cf = params.cashflow ?? null;
    const depletionAge = Number.isFinite(cf?.nisaDepletionAge) ? Number(cf.nisaDepletionAge) : null;
    const finalBalYen = Math.max(0, Math.round(Number(cf?.finalNisaBalanceYen ?? 0) || 0));
    const avgMonthlyYen = Math.max(0, Math.round(Number(cf?.avgMonthlyCashflowAge65to84Yen ?? 0) || 0));

    if (depletionAge !== null) {
      exitAxis = {
        axis: 'exit',
        title: '取り崩し持続性（老後キャッシュフロー）',
        status: 'check',
        badge: '枯渇年齢に注意',
        headline: `${depletionAge}歳時点でNISA残高が枯渇見込`,
        detail: `65〜84歳の平均月次キャッシュフローは ${formatMan(avgMonthlyYen)}。取り崩し月額・定率設定・老後運用利回りの比較確認が目安となります。`,
        checkSummary: `NISA取り崩し持続性（${depletionAge}歳枯渇見込）`,
      };
    } else {
      exitAxis = {
        axis: 'exit',
        title: '取り崩し持続性（老後キャッシュフロー）',
        status: 'good',
        badge: '95歳まで維持',
        headline: `95歳時点のNISA残高 ${formatMan(finalBalYen)} 維持`,
        detail: `65〜84歳の平均月次キャッシュフローは ${formatMan(avgMonthlyYen)}（公的年金＋NISA非課税取り崩し）。想定期間を通じて残高を維持する試算です。`,
        checkSummary: '',
      };
    }
  } else {
    const exitComp = params.exitComparison ?? null;
    const strategies = Array.isArray(exitComp?.strategies) ? exitComp.strategies : [];
    const bestStrategy =
      strategies.find((s) => s.id === exitComp?.bestStrategyId) ?? strategies[0] ?? null;
    const bestNetYen = Math.round(Number(bestStrategy?.idecoNetYen ?? 0) || 0);
    const bestTitle = bestStrategy?.title ?? '算出中';
    const savingsYen = Math.max(0, Math.round(Number(exitComp?.maxSavingsVsWorstYen ?? 0) || 0));
    const overlapType = String(exitComp?.overlapInfo?.type ?? 'no_corp');
    const hasOverlapImpact =
      overlapType === 'overlap_10y' || overlapType === 'overlap_20y' || overlapType === 'same_year';
    const exitNeedsCheck = hasOverlapImpact || savingsYen >= 300000;

    exitAxis = {
      axis: 'exit',
      title: '出口（受取方法）の試算結果',
      status: exitNeedsCheck ? 'check' : 'good',
      badge: exitNeedsCheck ? '受取設計が重要' : '最適パターン算出済',
      headline: `${bestTitle}：手取り ${formatMan(bestNetYen)}`,
      detail: `最不利パターン比で +${formatMan(savingsYen)} の差。${hasOverlapImpact ? `${exitComp?.overlapInfo?.label ?? '重複調整'}の影響が生じる条件です。受取年齢や併用割合の比較確認が有用です。` : '企業退職金との重複調整による大きな減額は見込まれない試算です。'}`,
      checkSummary: exitNeedsCheck
        ? `出口の受取設計（最不利比 +${formatMan(savingsYen)}${hasOverlapImpact ? '・重複調整あり' : ''}）`
        : '',
    };
  }

  const axes = [costAxis, taxAxis, resilienceAxis, exitAxis];
  const checkItems = axes.filter((a) => a.status === 'check').map((a) => a.checkSummary).filter(Boolean);
  const balancedText =
    accountMode === 'nisa'
      ? 'コスト・非課税メリット・配分耐性・取り崩し持続性の4軸すべてでバランスの取れた試算条件です。'
      : 'コスト・節税・配分耐性・出口設計の4軸すべてでバランスの取れた試算条件です。';
  const priorityAction =
    checkItems.length > 0
      ? {
          hasChecks: true,
          count: checkItems.length,
          items: checkItems.slice(0, 2),
          text: `優先確認ポイント：${checkItems.slice(0, 2).join(' ／ ')}${checkItems.length > 2 ? `（ほか${checkItems.length - 2}件）` : ''}`,
        }
      : {
          hasChecks: false,
          count: 0,
          items: [],
          text: balancedText,
        };

  // 3つの核心（①どれだけ得か／②どんなリスクがあるか／③何を見直すか）
  const nisaGainVal = Math.max(0, Math.round(Number(params.nisaGainYen ?? 0) || 0));
  const nisaTaxSavedVal = Math.round(nisaGainVal * taxRules.nisa.capital_gains_tax_rate);
  const idecoNetBenefitVal = Math.round(Number(params.netTaxBenefit?.netTaxBenefitYen ?? 0) || 0);
  const reinvestEnabled = Boolean(params.reinvestEnabled) && accountMode !== 'nisa';
  const reinvestUpliftYen = reinvestEnabled
    ? Math.max(0, Math.round(Number(params.reinvestUpliftYen ?? 0) || 0))
    : 0;
  const reinvestTotalNetEndYen = reinvestEnabled
    ? Math.max(0, Math.round(Number(params.reinvestTotalNetEndYen ?? 0) || 0))
    : 0;
  const reinvestOverflowYen = reinvestEnabled
    ? Math.max(0, Math.round(Number(params.reinvestOverflowToTaxableYen ?? 0) || 0))
    : 0;
  const totalTaxBenefitYen =
    (accountMode === 'nisa'
      ? nisaTaxSavedVal
      : accountMode === 'ideco'
        ? idecoNetBenefitVal
        : nisaTaxSavedVal + idecoNetBenefitVal) + reinvestUpliftYen;
  const reinvestLine =
    reinvestEnabled && reinvestUpliftYen > 0
      ? `節税額再投資による上乗せ効果：+${formatMan(reinvestUpliftYen)}（再投資運用後手取り ${formatMan(reinvestTotalNetEndYen)}${reinvestOverflowYen > 0 ? '・NISA枠超過分は課税口座試算' : ''}）`
      : '';

  const totalNomYen = Math.max(0, Math.round(Number(params.totalNominalYen ?? 0) || 0));
  const totalRealYenVal = Math.max(0, Math.round(Number(params.totalRealYen ?? totalNomYen) || 0));
  const infPctVal = Number(params.inflationPct ?? NISA_IDECO_DEFAULTS.inflationPct) || 0;
  const recAgeVal = Math.round(Number(params.receiveAge ?? NISA_IDECO_DEFAULTS.receiveAge) || NISA_IDECO_DEFAULTS.receiveAge);
  const idecoMonthlyVal = Math.max(0, Math.round(Number(params.idecoMonthlyYen ?? 0) || 0));
  const annualIncomeManVal = Math.max(0, Number(params.annualIncomeMan ?? 0) || 0);
  const tierBurdenYen = Math.max(
    0,
    Math.round(Number(params.currentTierSummary?.effectiveMonthlyBurdenYen ?? idecoMonthlyVal) || 0)
  );
  const tierDiscountPct = Number(params.currentTierSummary?.effectiveDiscountPct ?? 0) || 0;

  const benefitSign = totalTaxBenefitYen >= 0 ? '+' : '-';
  const gainSubtitle =
    accountMode === 'nisa'
      ? '課税口座（20.315%）比のNISA非課税メリット合計'
      : accountMode === 'ideco'
        ? '課税口座比のiDeCo正味トータル税制メリット（入口＋運用中−出口−手数料）'
        : '課税口座（20.315%）比のNISA＋iDeCoトータル税制メリット合計';
  const gainBurdenLine =
    accountMode === 'nisa'
      ? 'NISAは売却益・分配金が非課税でいつでも引き出し可能です'
      : idecoMonthlyVal > 0
        ? `iDeCo実質月額負担：${formatYen(tierBurdenYen)}（約${tierDiscountPct.toFixed(1)}%オフ目安）`
        : 'iDeCo掛金は現在0円です（掛金を設定すると実質月額負担を試算します）';

  const pastRef = params.pastBenefit ?? null;
  const pastPillar =
    pastRef && pastRef.hasPastRecord
      ? {
          hasPastRecord: true,
          totalPrincipalYen: Math.round(Number(pastRef.totalPrincipalYen ?? 0) || 0),
          totalGainYen: Math.round(Number(pastRef.totalGainYen ?? 0) || 0),
          totalGainLabel: `${(Number(pastRef.totalGainYen ?? 0) || 0) >= 0 ? '+' : '-'}${formatMan(Math.abs(Math.round(Number(pastRef.totalGainYen ?? 0) || 0)))}`,
          pastIdecoTaxSavingYen: Math.round(Number(pastRef.pastIdecoTaxSavingYen ?? 0) || 0),
          pastGrowthTaxSavedYen: Math.round(Number(pastRef.pastGrowthTaxSavedYen ?? 0) || 0),
          pastTotalTaxBenefitYen: Math.round(Number(pastRef.pastTotalTaxBenefitYen ?? 0) || 0),
          pastTaxBenefitLabel: `+${formatMan(Math.max(0, Math.round(Number(pastRef.pastTotalTaxBenefitYen ?? 0) || 0)))}`,
          detailLine: `概算拠出元本 ${formatMan(Math.round(Number(pastRef.totalPrincipalYen ?? 0) || 0))}（過去iDeCo節税 ${formatMan(Math.round(Number(pastRef.pastIdecoTaxSavingYen ?? 0) || 0))} ＋ 過去非課税効果 ${formatMan(Math.round(Number(pastRef.pastGrowthTaxSavedYen ?? 0) || 0))}）`,
        }
      : {
          hasPastRecord: false,
          totalPrincipalYen: 0,
          totalGainYen: 0,
          totalGainLabel: 'これからスタート',
          pastIdecoTaxSavingYen: 0,
          pastGrowthTaxSavedYen: 0,
          pastTotalTaxBenefitYen: 0,
          pastTaxBenefitLabel: '—',
          detailLine: 'これまでの積立月数が0ヶ月（新規スタート）の設定です。',
        };

  const gainPillar = {
    title: '1. どれだけ得なのか？',
    past: pastPillar,
    totalTaxBenefitYen,
    nisaTaxSavedYen: nisaTaxSavedVal,
    idecoNetBenefitYen: idecoNetBenefitVal,
    reinvestUpliftYen,
    reinvestLine,
    headlineValue: `${benefitSign}${formatMan(Math.abs(totalTaxBenefitYen))}`,
    subtitle: gainSubtitle,
    balanceLine: `受取開始時（${recAgeVal}歳）の想定残高：名目 ${formatMan(totalNomYen)} ／ 実質購買力 ${formatMan(totalRealYenVal)}`,
    burdenLine: gainBurdenLine,
  };

  // ② どのようなリスクがあるのか？（暴落・インフレ・制度の3大リスク）
  const drawdownPctVal = Number(severe.portfolioDrawdownPct ?? 0) || 0;
  const inflationErosionYen = Math.max(0, totalNomYen - totalRealYenVal);
  const exitCompRef = params.exitComparison ?? null;
  const overlapTypeRef = String(exitCompRef?.overlapInfo?.type ?? 'no_corp');
  const hasOverlapRef =
    overlapTypeRef === 'overlap_10y' ||
    overlapTypeRef === 'overlap_20y' ||
    overlapTypeRef === 'same_year';
  const exitSavingsRef = Math.max(0, Math.round(Number(exitCompRef?.maxSavingsVsWorstYen ?? 0) || 0));

  const systemRiskText =
    accountMode === 'nisa'
      ? '元本割れリスクと、取り崩し期の相場下落（順序リスク）により資産寿命が変動する場合があります。'
      : hasOverlapRef
        ? '原則60歳まで引き出し不可です。加えて、企業退職金との10年／20年ルール重複により退職所得控除が縮小する可能性があります。'
        : '原則60歳まで引き出し不可の資金拘束があります（住宅費や教育費などの手元予備費との切り分けが前提です）。';

  let crashRiskText;
  if (drawdownPctVal < 0) {
    crashRiskText = `大規模ショック（VIX 30超相当）時は想定 -${formatMan(lossYen)}（${drawdownPctVal.toFixed(1)}%）の下落目安です。`;
  } else if (norm.bond >= 50) {
    const stag = simulateGeopoliticalStress({
      baseAssetsYen: severe.baseAssetsYen ?? 0,
      allocation: norm,
      scenario: 'stagflation',
    });
    crashRiskText = `大規模ショック（VIX 30超相当）時は +${drawdownPctVal.toFixed(1)}% と下落を抑えられる試算ですが、金利上昇・インフレ同時ショック時は想定 -${formatMan(stag.portfolioLossYen)}（${stag.portfolioDrawdownPct.toFixed(1)}%）の下落リスクがあります。`;
  } else {
    crashRiskText =
      '大規模ショック時の元本下落はほぼありませんが、資産が増えにくくインフレによる実質価値の目減りリスクが高まります。';
  }

  const risksPillar = {
    title: '2. どのようなリスクがあるのか？',
    items: [
      {
        key: 'crash',
        label: '暴落リスク',
        text: crashRiskText,
      },
      {
        key: 'inflation',
        label: 'インフレ目減りリスク',
        text: `想定インフレ率（年${infPctVal.toFixed(1)}%）により、名目残高と実質購買力の差は約${formatMan(inflationErosionYen)}ぶん価値が目減りする試算です。`,
      },
      {
        key: 'system',
        label: '制度・税制リスク',
        text: systemRiskText,
      },
    ],
  };

  // ③ 何を見直すのか？（優先チェックリスト 1〜3件）
  const actionCandidates = [];
  if (effectiveCostPct >= 0.5) {
    const costBaseYen = Math.max(
      0,
      Number(params.baseAssetsForCostYen ?? severe.baseAssetsYen ?? 0) || 1000000
    );
    const diffYen20 = Number.isFinite(pdfSummary?.compoundImpact20y?.diffYen)
      ? Math.max(0, Math.round(Number(pdfSummary.compoundImpact20y.diffYen)))
      : Math.max(0, Math.round(costBaseYen * (base20 - curr20)));
    actionCandidates.push(
      `信託報酬・総経費率（年${effectiveCostPct.toFixed(2)}%）を確認：年0.10%水準との20年複利差は試算上 約${formatMan(diffYen20)}`
    );
  }
  if (accountMode !== 'nisa' && (hasOverlapRef || exitSavingsRef >= 300000)) {
    actionCandidates.push(
      `一時金・年金の併用比率や受取時期のずらしを確認（最不利比 ＋${formatMan(exitSavingsRef)}の差）`
    );
  }
  const isTaxableForIdecoCheck =
    params.taxableIncomeMan !== undefined && params.taxableIncomeMan !== null
      ? Number(params.taxableIncomeMan) > 0
      : annualIncomeManVal >= 300;
  if (accountMode !== 'nisa' && idecoMonthlyVal === 0 && isTaxableForIdecoCheck) {
    actionCandidates.push('iDeCo の所得控除枠の活用余地を確認（掛金0円→少額拠出で比較）');
  }
  const hasExplicitCash = params.cashMonthlyYen !== undefined && params.cashMonthlyYen !== null;
  const cashMoVal = hasExplicitCash ? Math.max(0, Math.round(Number(params.cashMonthlyYen) || 0)) : 0;
  const isCashHeavy =
    norm.cash >= 50 && !(norm.equity <= 10 && norm.bond >= 80) && (!hasExplicitCash || cashMoVal > 0);

  if (isCashHeavy) {
    const cashDetail = hasExplicitCash && cashMoVal > 0 ? `・月 ${formatYen(cashMoVal)}` : '';
    actionCandidates.push(
      `毎月の積立のうち手元現金の比率が高め（全体の ${norm.cash.toFixed(1)}%${cashDetail}）です。生活防衛資金が確保済みなら、インフレ対策として運用枠との配分バランスも確認`
    );
  } else if (norm.equity <= 10 && cushionRatioPct >= 80) {
    actionCandidates.push(
      `債券・現金に偏った配分（株式 ${norm.equity.toFixed(1)}%）のため、長期のインフレ目減りを抑える成長資産（株式等）の比率を確認`
    );
  } else if (cushionRatioPct < 20) {
    actionCandidates.push(
      `債券・現金クッションが少なめ（計 ${cushionRatioPct.toFixed(1)}%）のため、暴落時の下落幅に耐えられる配分か確認（株式100%比との差を比較）`
    );
  } else if (norm.cash === 0 || (hasExplicitCash && cashMoVal === 0)) {
    actionCandidates.push(
      `債券クッション（${norm.bond.toFixed(1)}%）は確保されていますが、手元現金（5%〜）を口座外で別管理できているか確認`
    );
  }
  if (accountMode === 'nisa' && Number.isFinite(params.cashflow?.nisaDepletionAge)) {
    actionCandidates.push(
      `NISAの取り崩し月額・定率設定を確認（${Number(params.cashflow.nisaDepletionAge)}歳時点で残高が枯渇見込）`
    );
  }

  const isActionsBalanced = actionCandidates.length === 0;
  const actionsPillar = {
    title: '3. 何を見直すのか？',
    isBalanced: isActionsBalanced,
    count: actionCandidates.length,
    items: isActionsBalanced
      ? ['コスト・配分耐性・税制設計のいずれもバランス良好な試算条件です。年1回のリバランスと税制改正の確認だけで十分です。']
      : actionCandidates.slice(0, 3),
  };

  return {
    accountMode,
    axes,
    byAxis: {
      cost: costAxis,
      tax: taxAxis,
      resilience: resilienceAxis,
      exit: exitAxis,
    },
    priorityAction,
    decisionPillars: {
      gain: gainPillar,
      risks: risksPillar,
      actions: actionsPillar,
    },
  };
}

/**
 * 課税口座（運用益20.315%課税）vs NISA・iDeCo（非課税＋iDeCo所得控除節税累計込み）の年次比較系列
 * @param {{
 *   accountMode?: 'nisa' | 'ideco' | 'both',
 *   currentAge?: number,
 *   receiveAge?: number,
 *   annualIncomeYen?: number,
 *   nisaCurrentYen?: number,
 *   nisaMonthlyYen?: number,
 *   idecoCurrentYen?: number,
 *   idecoMonthlyYen?: number,
 *   expectedReturnPct?: number,
 *   trustFeePct?: number,
 * }} input
 */
export function buildTaxAdvantageSeries(input = {}) {
  const accountMode =
    input.accountMode === 'nisa' || input.accountMode === 'ideco' ? input.accountMode : 'both';
  const idecoRule = taxRules.ideco;
  const nisaRule = taxRules.nisa;
  const taxRate = nisaRule.capital_gains_tax_rate;

  const currentAge = clamp(Math.round(Number(input.currentAge ?? NISA_IDECO_DEFAULTS.currentAge)), 18, 74);
  const minRecAge = Math.max(idecoRule.min_receive_age, currentAge + 1);
  const receiveAge = clamp(
    Math.round(Number(input.receiveAge ?? NISA_IDECO_DEFAULTS.receiveAge)),
    minRecAge,
    idecoRule.max_receive_age
  );
  const annualIncomeYen = Math.max(0, Math.round(Number(input.annualIncomeYen ?? NISA_IDECO_DEFAULTS.annualIncomeYen)));

  let nisaBalance = accountMode === 'ideco' ? 0 : Math.max(0, Number(input.nisaCurrentYen ?? 0));
  let idecoBalance = accountMode === 'nisa' ? 0 : Math.max(0, Number(input.idecoCurrentYen ?? 0));
  const nisaMonthlyInput = accountMode === 'ideco' ? 0 : Math.max(0, Number(input.nisaMonthlyYen ?? 0));
  const idecoCapStatus = validateIdecoMonthlyCap2027(accountMode === 'nisa' ? 0 : (input.idecoMonthlyYen ?? 0));
  const idecoMonthlyInput = accountMode === 'nisa' ? 0 : idecoCapStatus.effectiveMonthlyYen;

  let nisaBookUsed = clamp(Math.min(nisaBalance, nisaRule.lifetime_limit_yen), 0, nisaRule.lifetime_limit_yen);
  const nisaMonthlyCap = nisaRule.annual_limit_yen / 12;
  let principalYen = nisaBalance + idecoBalance;

  const expectedReturnPct = Number(input.expectedReturnPct ?? NISA_IDECO_DEFAULTS.expectedReturnPct);
  const trustFeePct = Math.max(0, Number(input.trustFeePct ?? NISA_IDECO_DEFAULTS.trustFeePct));
  const netAnnualReturn = Math.max(-0.99, (expectedReturnPct - trustFeePct) / 100);
  const monthlyRate = Math.pow(1 + netAnnualReturn, 1 / 12) - 1;

  const yearsToReceive = receiveAge - currentAge;
  const totalMonths = yearsToReceive * 12;
  const contribStopAge = Math.min(receiveAge, idecoRule.contribution_max_age);
  const annualSavingInfo = resolveIdecoAnnualTaxSaving({
    annualIncomeYen,
    taxableIncomeYen: input.taxableIncomeYen,
    idecoAnnualYen: idecoMonthlyInput * 12,
  });
  const useReinvest = Boolean(input.reinvestTaxSaving) && accountMode !== 'nisa' && idecoMonthlyInput > 0;
  let cumIdecoTaxSavingYen = 0;
  let yearNisaContrib = 0;
  let reinvestNisaBal = 0;
  let reinvestTaxableBal = 0;
  let reinvestNisaPrin = 0;
  let reinvestTaxablePrin = 0;

  const getReinvestNetSoFar = () => {
    const tGain = Math.max(0, reinvestTaxableBal - reinvestTaxablePrin);
    return Math.round(reinvestNisaBal + (reinvestTaxableBal - tGain * taxRate));
  };

  const makePoint = (age) => {
    const gross = Math.max(0, Math.round(nisaBalance + idecoBalance));
    const prin = Math.max(0, Math.round(principalYen));
    const gain = Math.max(0, gross - prin);
    const taxableAccountYen = Math.max(0, Math.round(prin + gain * (1 - taxRate)));
    const cumSaving = Math.max(0, Math.round(cumIdecoTaxSavingYen));
    const reinvestNet = useReinvest ? getReinvestNetSoFar() : 0;
    const advantagedTotalYen = useReinvest ? gross + reinvestNet : gross + cumSaving;
    const advantageDiffYen = advantagedTotalYen - taxableAccountYen;
    return {
      age,
      principalYen: prin,
      grossPortfolioYen: gross,
      taxableAccountYen,
      cumIdecoTaxSavingYen: cumSaving,
      reinvestNetYen: reinvestNet,
      advantagedTotalYen,
      advantageDiffYen,
    };
  };

  const points = [makePoint(currentAge)];

  for (let m = 1; m <= totalMonths; m++) {
    const ageAtStart = currentAge + (m - 1) / 12;
    const yearStartAge = currentAge + Math.floor((m - 1) / 12);
    if ((m - 1) % 12 === 0) yearNisaContrib = 0;

    nisaBalance *= 1 + monthlyRate;
    idecoBalance *= 1 + monthlyRate;
    reinvestNisaBal *= 1 + monthlyRate;
    reinvestTaxableBal *= 1 + monthlyRate;

    const remainingLifetime = Math.max(0, nisaRule.lifetime_limit_yen - nisaBookUsed);
    const nisaContrib = Math.min(nisaMonthlyInput, nisaMonthlyCap, remainingLifetime);
    if (nisaContrib > 0) {
      nisaBalance += nisaContrib;
      nisaBookUsed += nisaContrib;
      yearNisaContrib += nisaContrib;
      principalYen += nisaContrib;
    }

    if (ageAtStart < contribStopAge && idecoMonthlyInput > 0) {
      idecoBalance += idecoMonthlyInput;
      principalYen += idecoMonthlyInput;
      cumIdecoTaxSavingYen += annualSavingInfo.annualSavingYen / 12;
    }

    if (m % 12 === 0) {
      if (useReinvest && yearStartAge < contribStopAge && annualSavingInfo.annualSavingYen > 0) {
        const remAnn = Math.max(0, nisaRule.annual_limit_yen - yearNisaContrib);
        const remLife = Math.max(0, nisaRule.lifetime_limit_yen - nisaBookUsed);
        const toNisa = Math.min(annualSavingInfo.annualSavingYen, remAnn, remLife);
        const toTaxable = Math.max(0, annualSavingInfo.annualSavingYen - toNisa);
        if (toNisa > 0) {
          reinvestNisaBal += toNisa;
          nisaBookUsed += toNisa;
          yearNisaContrib += toNisa;
          reinvestNisaPrin += toNisa;
        }
        if (toTaxable > 0) {
          reinvestTaxableBal += toTaxable;
          reinvestTaxablePrin += toTaxable;
        }
      }
      points.push(makePoint(currentAge + m / 12));
    }
  }

  const finalPoint = points[points.length - 1];
  const finalReinvestPrin = Math.round(reinvestNisaPrin + reinvestTaxablePrin);
  const reinvestUpliftYen = useReinvest ? Math.max(0, finalPoint.reinvestNetYen - finalReinvestPrin) : 0;
  const advantagedLabel =
    accountMode === 'nisa'
      ? 'NISA（運用益非課税）'
      : accountMode === 'ideco'
        ? `iDeCo（非課税＋所得控除節税${useReinvest ? '＋節税再投資' : ''}）`
        : `NISA・iDeCo（非課税＋節税込み${useReinvest ? '＋節税再投資' : ''}）`;

  return {
    accountMode,
    advantagedLabel,
    currentAge,
    receiveAge,
    yearsToReceive,
    points,
    finalPoint,
    reinvestUpliftYen,
    finalAdvantageYen: finalPoint.advantageDiffYen,
  };
}
