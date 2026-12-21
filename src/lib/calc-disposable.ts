import {
  calculateDisposable as calculateCore,
  formatMan,
  formatYen,
  taxRules,
  marketAssumptions,
} from './calc-disposable-core.mjs';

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
  population_latest: number;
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
  basicDeductionIncomeTaxYen: number;
  basicDeductionResidentTaxYen: number;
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

export function calculateDisposable(city: CityData, input: CalcInput): DisposableBreakdown {
  return calculateCore(city, input) as DisposableBreakdown;
}

export { formatMan, formatYen, taxRules, marketAssumptions };
