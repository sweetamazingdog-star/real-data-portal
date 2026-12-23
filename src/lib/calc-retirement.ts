import {
  RETIREMENT_RULES,
  RETIREMENT_DEFAULTS,
  RETIREMENT_PRESETS,
  CLAIM_AGE_CHIPS,
  calcPensionAdjustmentFactor,
  calcPublicPensionDeduction2026,
  calcSeniorSocialInsurance,
  calcPensionNetIncome,
  simulateFixedDrawdownSeries,
  calcSafeMonthlyBudget,
  comparePensionClaimAges,
  simulateRetirementDrawdown,
  taxRules,
  formatMan,
  formatYen,
} from './calc-retirement-core.mjs';

export type DrawdownAccountType = 'nisa' | 'taxable';

export interface RetirementInput {
  initialAssetsYen: number;
  monthlyLivingCostYen: number;
  baseMonthlyPension65Yen: number;
  pensionStartAge?: number;
  expectedReturnPct?: number;
  inflationPct?: number;
  swrPct?: number;
  accountType?: DrawdownAccountType;
  hasSpouse?: boolean;
}

export interface PensionNetResult {
  grossAnnualYen: number;
  grossMonthlyYen: number;
  adjustmentFactor: number;
  pensionDeductionYen: number;
  pensionIncomeYen: number;
  incomeTaxYen: number;
  residentTaxYen: number;
  socialInsurance: {
    healthOrLateYen: number;
    nursingYen: number;
    totalYen: number;
  };
  totalDeductionYen: number;
  netAnnualYen: number;
  netMonthlyYen: number;
  deductionRatePct: number;
}

export interface ClaimComparisonRow {
  startAge: number;
  adjustmentFactor: number;
  diffPct: number;
  grossMonthlyYen: number;
  netMonthlyYen: number;
  totalDeductionMonthlyYen: number;
  deductionRatePct: number;
  grossBreakevenAge: number | null;
  netBreakevenAge: number | null;
  netAge85CumYen: number;
}

export {
  RETIREMENT_RULES,
  RETIREMENT_DEFAULTS,
  RETIREMENT_PRESETS,
  CLAIM_AGE_CHIPS,
  calcPensionAdjustmentFactor,
  calcPublicPensionDeduction2026,
  calcSeniorSocialInsurance,
  calcPensionNetIncome,
  simulateFixedDrawdownSeries,
  calcSafeMonthlyBudget,
  comparePensionClaimAges,
  simulateRetirementDrawdown,
  taxRules,
  formatMan,
  formatYen,
};
