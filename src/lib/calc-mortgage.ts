import {
  taxRules,
  MORTGAGE_RULES,
  MORTGAGE_DEFAULTS,
  MORTGAGE_PRESETS,
  STRESS_SCENARIOS,
  HOUSING_CATEGORY_LIST,
  calcMonthlyPayment,
  getVariableRateAtMonth,
  getMortgageDeductionPolicy,
  simulateLoanSchedule,
  findBreakevenRateAfter5Years,
  comparePrepayVsNisa,
  evaluateRepaymentBurden,
  simulateMortgageCompare,
  MORTGAGE_LOAN_PAGES_MAN,
  buildMortgageLoanPageData,
  formatMan,
  formatYen,
} from './calc-mortgage-core.mjs';

export type StressScenarioId = 'none' | 'gradual' | 'step' | 'sharp';
export type HousingCategoryId =
  | 'new_long_term'
  | 'new_zeh'
  | 'new_energy'
  | 'used_zeh_long'
  | 'used_energy'
  | 'used_other'
  | 'none';

export interface MortgageYearlyPoint {
  year: number;
  ratePct: number;
  monthlyPaymentYen: number;
  remainingBalanceYen: number;
  cumulativePaymentYen: number;
  cumulativeInterestYen: number;
  cumulativeTaxCreditYen: number;
  cumulativeNetCostYen: number;
}

export interface MortgageScheduleResult {
  principalYen: number;
  years: number;
  totalMonths: number;
  baseRatePct: number;
  policy: {
    id: string;
    label: string;
    limitYen: number;
    years: number;
    rate: number;
    residentTaxCapYen: number;
    note: string;
  };
  initialMonthlyPaymentYen: number;
  minMonthlyPaymentYen: number;
  maxMonthlyPaymentYen: number;
  totalPaymentYen: number;
  totalInterestYen: number;
  totalTaxCreditYen: number;
  netTotalCostYen: number;
  payoffMonths: number;
  actualPrepayTotalYen: number;
  yearly: MortgageYearlyPoint[];
}

export interface MortgageCompareInput {
  principalYen: number;
  years: number;
  variableRatePct: number;
  fixedRatePct: number;
  stressScenario: StressScenarioId;
  housingCategory: HousingCategoryId;
  isChildHousehold: boolean;
  prepayLumpYen: number;
  prepayMonthlyYen: number;
  prepayStartYear: number;
  nisaReturnPct: number;
  annualIncomeYen: number;
}

export {
  taxRules,
  MORTGAGE_RULES,
  MORTGAGE_DEFAULTS,
  MORTGAGE_PRESETS,
  STRESS_SCENARIOS,
  HOUSING_CATEGORY_LIST,
  calcMonthlyPayment,
  getVariableRateAtMonth,
  getMortgageDeductionPolicy,
  simulateLoanSchedule,
  findBreakevenRateAfter5Years,
  comparePrepayVsNisa,
  evaluateRepaymentBurden,
  simulateMortgageCompare,
  MORTGAGE_LOAN_PAGES_MAN,
  buildMortgageLoanPageData,
  formatMan,
  formatYen,
};
