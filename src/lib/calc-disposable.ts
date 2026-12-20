import taxRules from '../../data/tax_rules/jp_tax_2026.json' with { type: 'json' };

export type HouseholdType = 'single' | 'couple' | 'family1' | 'family2';
export type HousingMode = 'rent' | 'own';

export interface CityData {
  code: string;
  pref_code: string;
  pref: string;
  name: string;
  full_name: string;
  region: string;
  slug: string;
  group: string;
  population_2025: number;
  population_series: number[];
  population_change_5y_pct: number;
  net_migration_annual: number;
  working_age_pct: number;
  elderly_pct: number;
  vacancy_rate_pct: number;
  vacancy_change_5y_pt: number;
  cpi_regional_index: number;
  price_per_sqm_series_man: number[];
  price_per_sqm_man: number;
  price_change_5y_pct: number;
  rent_yen_per_sqm: number;
  maintenance_risk_score: number;
  maintenance_risk_rank: string;
  maintenance_risk_label: string;
  structure_tags: string[];
  compare_peers: string[];
  live_sources?: string[];
}

export interface CalcInput {
  annualIncomeYen: number;
  household: HouseholdType;
  housingMode: HousingMode;
}

export interface DisposableBreakdown {
  annualIncomeYen: number;
  socialInsuranceYen: number;
  incomeTaxYen: number;
  residentTaxYen: number;
  nominalTakeHomeYen: number;
  annualHousingCostYen: number;
  annualPropertyTaxYen: number;
  annualMaintenanceYen: number;
  estimatedHomePriceYen: number;
  annualLivingCostYen: number;
  realDisposableAnnualYen: number;
  realDisposableMonthlyYen: number;
  effectiveBurdenPct: number;
}

function calcEmploymentIncomeDeduction(income: number): number {
  for (const row of taxRules.employment_income_deduction) {
    if (income <= row.max) {
      if (row.type === 'fixed') return row.value ?? 0;
      if (row.type === 'rate_minus') return Math.max(0, income * (row.rate ?? 0) + (row.offset ?? 0));
      return income * (row.rate ?? 0) + (row.offset ?? 0);
    }
  }
  return 1950000;
}

function calcIncomeTax(taxable: number): number {
  if (taxable <= 0) return 0;
  for (const b of taxRules.income_tax_brackets) {
    if (taxable <= b.max) {
      const base = Math.max(0, taxable * b.rate - b.deduction);
      return Math.round(base * (1 + taxRules.reconstruction_surtax_rate));
    }
  }
  return 0;
}

function calcAnnualMortgagePayment(principal: number, annualRate: number, years: number): number {
  if (principal <= 0) return 0;
  const r = annualRate / 12;
  const n = years * 12;
  if (r <= 0) return Math.round(principal / n) * 12;
  const monthly = (principal * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
  return Math.round(monthly) * 12;
}

export function calculateDisposable(city: CityData, input: CalcInput): DisposableBreakdown {
  const gross = Math.max(1000000, Math.round(input.annualIncomeYen));
  const profile = taxRules.housing.household_profiles[input.household];

  const si = taxRules.social_insurance;
  const prefRates = si.pref_health_employee_rates as Record<string, number>;
  const healthRate = prefRates[city.pref_code] ?? si.health_employee_rate_default;
  const healthYen = Math.min(gross, si.health_insurance_cap_annual) * healthRate;
  const pensionYen = Math.min(gross, si.pension_annual_cap) * si.pension_employee_rate;
  const empInsYen = gross * si.employment_insurance_employee_rate;
  const socialInsuranceYen = Math.round(healthYen + pensionYen + empInsYen);

  const empDed = calcEmploymentIncomeDeduction(gross);
  const netEmployment = Math.max(0, gross - empDed);

  const spouseIt = profile.spouse ? taxRules.spouse_deduction_income_tax : 0;
  const depIt = profile.dependents * taxRules.dependent_deduction_income_tax;
  const taxableIt = Math.max(0, netEmployment - socialInsuranceYen - taxRules.basic_deduction_income_tax - spouseIt - depIt);
  const incomeTaxYen = calcIncomeTax(taxableIt);

  const spouseRt = profile.spouse ? taxRules.spouse_deduction_resident_tax : 0;
  const depRt = profile.dependents * taxRules.dependent_deduction_resident_tax;
  const taxableRt = Math.max(0, netEmployment - socialInsuranceYen - taxRules.basic_deduction_resident_tax - spouseRt - depRt);
  const residentTaxYen = Math.round(Math.max(0, taxableRt * taxRules.resident_tax_rate) + taxRules.resident_tax_flat);

  const nominalTakeHomeYen = Math.max(0, gross - socialInsuranceYen - incomeTaxYen - residentTaxYen);

  const h = taxRules.housing;
  const targetSqm = profile.target_sqm;
  const estimatedHomePriceYen = Math.round(city.price_per_sqm_man * 10000 * targetSqm);

  let annualPropertyTaxYen = 0;
  let annualMaintenanceYen = 0;
  let annualHousingCostYen = 0;

  if (input.housingMode === 'rent') {
    annualHousingCostYen = Math.round(city.rent_yen_per_sqm * targetSqm * 12);
  } else {
    const mortgage = calcAnnualMortgagePayment(estimatedHomePriceYen, h.mortgage_annual_rate, h.mortgage_years);
    const assessed = estimatedHomePriceYen * h.assessment_to_market_ratio;
    const landAssessed = assessed * h.land_share_ratio;
    const bldgAssessed = assessed * (1 - h.land_share_ratio);
    const propTax = landAssessed * h.small_land_tax_relief_property * h.property_tax_rate + bldgAssessed * h.property_tax_rate;
    const cityPlanTax = landAssessed * h.small_land_tax_relief_city_planning * h.city_planning_tax_rate + bldgAssessed * h.city_planning_tax_rate;
    annualPropertyTaxYen = Math.round(propTax + cityPlanTax);
    annualMaintenanceYen = Math.round(estimatedHomePriceYen * h.annual_maintenance_rate);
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

export function formatMan(yen: number, withSign = false): string {
  const man = Math.round(yen / 1000) / 10;
  const absStr = Math.abs(man).toLocaleString('ja-JP', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  if (man < 0) return `-${absStr}万円`;
  if (withSign && man > 0) return `+${absStr}万円`;
  return `${absStr}万円`;
}

export function formatYen(yen: number): string {
  return `${Math.round(yen).toLocaleString('ja-JP')}円`;
}
