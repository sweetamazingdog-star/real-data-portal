import taxRules from '../../data/tax_rules/current.json' with { type: 'json' };
import marketAssumptions from '../../data/tax_rules/market_assumptions.json' with { type: 'json' };

export { taxRules, marketAssumptions };

/**
 * 給与所得控除（current.json テーブル駆動・ハードコード上限フォールバックなし）
 * @param {number} income
 * @returns {number}
 */
export function calcEmploymentIncomeDeduction(income) {
  const table = taxRules.employment_income_deduction;
  for (const row of table) {
    if (income <= row.max) {
      if (row.type === 'fixed') return row.value;
      if (row.type === 'rate_minus') return Math.max(0, income * row.rate + row.offset);
      return income * row.rate + row.offset;
    }
  }
  const last = table[table.length - 1];
  return last.type === 'fixed' ? last.value : Math.max(0, income * last.rate + last.offset);
}

/**
 * 合計所得段階別の基礎控除取得（所得税・住民税）
 * @param {number} netIncome
 * @param {Array<{max:number, value:number}>} brackets
 * @returns {number}
 */
export function calcBracketDeduction(netIncome, brackets) {
  for (const row of brackets) {
    if (netIncome <= row.max) return row.value;
  }
  return brackets[brackets.length - 1].value;
}

/**
 * 超過累進所得税＋復興特別所得税
 * @param {number} taxable
 * @returns {number}
 */
export function calcIncomeTax(taxable) {
  if (taxable <= 0) return 0;
  for (const b of taxRules.income_tax_brackets) {
    if (taxable <= b.max) {
      const base = Math.max(0, taxable * b.rate - b.deduction);
      return Math.round(base * (1 + taxRules.reconstruction_surtax_rate));
    }
  }
  const last = taxRules.income_tax_brackets[taxRules.income_tax_brackets.length - 1];
  const base = Math.max(0, taxable * last.rate - last.deduction);
  return Math.round(base * (1 + taxRules.reconstruction_surtax_rate));
}

function calcAnnualMortgagePayment(principal, annualRate, years) {
  if (principal <= 0) return 0;
  const r = annualRate / 12;
  const n = years * 12;
  if (r <= 0) return Math.round(principal / n) * 12;
  const monthly = (principal * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
  return Math.round(monthly) * 12;
}

export function calculateDisposable(city, input) {
  const gross = Math.max(1000000, Math.round(input.annualIncomeYen));
  const profile = marketAssumptions.household_profiles[input.household];

  const si = taxRules.social_insurance;
  const healthRate = si.pref_health_employee_rates[city.pref_code] ?? si.health_employee_rate_default;
  const healthYen = Math.min(gross, si.health_insurance_cap_annual) * healthRate;
  const pensionYen = Math.min(gross, si.pension_annual_cap) * si.pension_employee_rate;
  const empInsYen = gross * si.employment_insurance_employee_rate;
  const socialInsuranceYen = Math.round(healthYen + pensionYen + empInsYen);

  const empDed = calcEmploymentIncomeDeduction(gross);
  const netEmployment = Math.max(0, gross - empDed);

  const basicIt = calcBracketDeduction(netEmployment, taxRules.basic_deduction_income_tax_brackets);
  const spouseIt = profile.spouse ? taxRules.spouse_deduction_income_tax : 0;
  const depIt = profile.dependents * taxRules.dependent_deduction_income_tax;
  const taxableIt = Math.max(0, netEmployment - socialInsuranceYen - basicIt - spouseIt - depIt);
  const incomeTaxYen = calcIncomeTax(taxableIt);

  const basicRt = calcBracketDeduction(netEmployment, taxRules.basic_deduction_resident_tax_brackets);
  const spouseRt = profile.spouse ? taxRules.spouse_deduction_resident_tax : 0;
  const depRt = profile.dependents * taxRules.dependent_deduction_resident_tax;
  const taxableRt = Math.max(0, netEmployment - socialInsuranceYen - basicRt - spouseRt - depRt);
  const residentTaxYen = Math.round(Math.max(0, taxableRt * taxRules.resident_tax_rate) + taxRules.resident_tax_flat);

  const nominalTakeHomeYen = Math.max(0, gross - socialInsuranceYen - incomeTaxYen - residentTaxYen);

  const pt = taxRules.property_tax;
  const targetSqm = profile.target_sqm;
  const estimatedHomePriceYen = Math.round(city.price_per_sqm_man * 10000 * targetSqm);

  let annualPropertyTaxYen = 0;
  let annualMaintenanceYen = 0;
  let annualHousingCostYen = 0;

  if (input.housingMode === 'rent') {
    annualHousingCostYen = Math.round(city.rent_yen_per_sqm * targetSqm * 12);
  } else {
    const mortgage = calcAnnualMortgagePayment(
      estimatedHomePriceYen,
      marketAssumptions.mortgage_annual_rate,
      marketAssumptions.mortgage_years
    );
    const assessed = estimatedHomePriceYen * pt.assessment_to_market_ratio;
    const landAssessed = assessed * pt.land_share_ratio;
    const bldgAssessed = assessed * (1 - pt.land_share_ratio);
    const propTax =
      landAssessed * pt.small_land_tax_relief_property * pt.property_tax_rate +
      bldgAssessed * pt.property_tax_rate;
    const cityPlanTax =
      landAssessed * pt.small_land_tax_relief_city_planning * pt.city_planning_tax_rate +
      bldgAssessed * pt.city_planning_tax_rate;
    annualPropertyTaxYen = Math.round(propTax + cityPlanTax);
    annualMaintenanceYen = Math.round(estimatedHomePriceYen * marketAssumptions.annual_maintenance_rate);
    annualHousingCostYen = Math.round(mortgage + annualPropertyTaxYen + annualMaintenanceYen);
  }

  const cpiRatio = city.cpi_regional_index / 100;
  const annualLivingCostYen = Math.round(profile.base_living_monthly_yen * 12 * cpiRatio);

  const realDisposableAnnualYen = nominalTakeHomeYen - annualHousingCostYen - annualLivingCostYen;
  const realDisposableMonthlyYen = Math.round(realDisposableAnnualYen / 12);
  const effectiveBurdenPct = Math.round(((gross - realDisposableAnnualYen) / gross) * 1000) / 10;

  return {
    annualIncomeYen: gross,
    socialInsuranceYen,
    incomeTaxYen,
    residentTaxYen,
    basicDeductionIncomeTaxYen: basicIt,
    basicDeductionResidentTaxYen: basicRt,
    nominalTakeHomeYen,
    annualHousingCostYen,
    annualPropertyTaxYen,
    annualMaintenanceYen,
    estimatedHomePriceYen,
    annualLivingCostYen,
    realDisposableAnnualYen,
    realDisposableMonthlyYen,
    effectiveBurdenPct,
  };
}

export function formatMan(yen, withSign = false) {
  const man = Math.round(yen / 1000) / 10;
  const absStr = Math.abs(man).toLocaleString('ja-JP', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  if (man < 0) return `-${absStr}万円`;
  if (withSign && man > 0) return `+${absStr}万円`;
  return `${absStr}万円`;
}

export function formatYen(yen) {
  return `${Math.round(yen).toLocaleString('ja-JP')}円`;
}
