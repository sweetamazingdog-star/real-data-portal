import {
  NISA_IDECO_DEFAULTS,
  calcRetirementDeduction,
  calcOverlapDeduction,
  calcUsedYearsFromAmount,
  calcRetirementTax,
  calcPublicPensionDeduction,
  calcAnnualPensionTax,
  calcIdecoAnnualTaxSaving,
  calcIdecoAnnualTaxSavingFromTaxableIncome,
  IDECO_CAPS_2027,
  getIdecoMonthlyCap2027,
  validateIdecoMonthlyCap2027,
  simulateTaxSavingReinvestment,
  buildNisaQuickTable,
  formatMonthsAsYearsMonths,
  calcIdecoContributionDuration,
  simulateAccumulation,
  calculateNoSellRebalance,
  compareIdecoExitStrategies,
  simulateRetirementCashflow,
  ASSET_EXPECTED_RETURNS_PCT,
  LIFECYCLE_ALLOCATION_PRESETS,
  GEOPOLITICAL_STRESS_SCENARIOS,
  normalizeAllocation,
  combineInvestAndCashAllocation,
  estimatePortfolioExpectedReturn,
  buildMonthlyAllocationPlan,
  simulateGeopoliticalStress,
  classifyVixStatus,
  IDECO_CONTRIBUTION_TIERS,
  DEFAULT_IDECO_ANNUAL_FEE_YEN,
  compareIdecoContributionTiers,
  calculateIdecoNetTaxBenefit,
  estimatePastBenefit,
  buildObjectiveSummary,
  buildTaxAdvantageSeries,
  taxRules,
  formatMan,
  formatYen,
} from './calc-nisa-ideco-core.mjs';

export type AccountMode = 'nisa' | 'ideco' | 'both';
export type ExperienceMode = 'beginner' | 'active';
export type IdecoCategoryId = 'category1' | 'category2' | 'category3';
export type LifecyclePresetId = 'age20_30' | 'age40' | 'age50' | 'age60' | 'custom';
export type StressScenarioId = 'mild' | 'severe' | 'stagflation';

export interface AssetAllocation {
  equity: number;
  bond: number;
  reit: number;
  cash: number;
}

export interface RebalanceCategoryInput {
  name: string;
  currentYen: number;
  targetPct: number;
}

export interface AccumulationInput {
  currentAge: number;
  receiveAge: number;
  annualIncomeYen: number;
  nisaCurrentYen: number;
  nisaUsedBookYen?: number;
  nisaMonthlyYen: number;
  idecoCurrentYen: number;
  idecoMonthlyYen: number;
  idecoCurrentYears: number;
  expectedReturnPct: number;
  trustFeePct: number;
  inflationPct: number;
}

export interface ExitComparisonInput {
  idecoBalanceYen: number;
  idecoYears: number;
  receiveAge: number;
  annuityYears: number;
  corpRetirementYen: number;
  corpReceiveAge: number;
  corpServiceYears: number;
  annualPublicPensionYen: number;
  publicPensionStartAge: number;
}

export interface ExitStrategyResult {
  id: 'lump_sum' | 'annuity' | 'hybrid';
  title: string;
  subtitle: string;
  lumpYen: number;
  annuityYen: number;
  lumpRatioPct: number;
  appliedIdecoDeductionYen: number;
  lumpIncrementalTaxYen: number;
  annuityIncrementalTaxYen: number;
  corpAdjustedTaxYen: number;
  idecoIncrementalTaxYen: number;
  idecoNetYen: number;
  lumpSumNetYen: number;
  annuityTotalNetYen: number;
  annuityAnnualNetYen: number;
  estimatedPayoutFeeYen: number;
  hasNhiImpactNote: boolean;
  diffFromBestYen: number;
  isBest: boolean;
}

export interface DecisionPillars {
  gain: {
    title: string;
    past: {
      hasPastRecord: boolean;
      totalPrincipalYen: number;
      totalGainYen: number;
      totalGainLabel: string;
      pastIdecoTaxSavingYen: number;
      pastGrowthTaxSavedYen: number;
      pastTotalTaxBenefitYen: number;
      pastTaxBenefitLabel: string;
      detailLine: string;
    };
    totalTaxBenefitYen: number;
    nisaTaxSavedYen: number;
    idecoNetBenefitYen: number;
    reinvestUpliftYen?: number;
    reinvestLine?: string;
    headlineValue: string;
    subtitle: string;
    balanceLine: string;
    burdenLine: string;
  };
  risks: {
    title: string;
    items: Array<{ key: string; label: string; text: string }>;
  };
  actions: {
    title: string;
    isBalanced: boolean;
    count: number;
    items: string[];
  };
}

export {
  NISA_IDECO_DEFAULTS,
  calcRetirementDeduction,
  calcOverlapDeduction,
  calcUsedYearsFromAmount,
  calcRetirementTax,
  calcPublicPensionDeduction,
  calcAnnualPensionTax,
  calcIdecoAnnualTaxSaving,
  calcIdecoAnnualTaxSavingFromTaxableIncome,
  IDECO_CAPS_2027,
  getIdecoMonthlyCap2027,
  validateIdecoMonthlyCap2027,
  simulateTaxSavingReinvestment,
  buildNisaQuickTable,
  formatMonthsAsYearsMonths,
  calcIdecoContributionDuration,
  simulateAccumulation,
  calculateNoSellRebalance,
  compareIdecoExitStrategies,
  simulateRetirementCashflow,
  ASSET_EXPECTED_RETURNS_PCT,
  LIFECYCLE_ALLOCATION_PRESETS,
  GEOPOLITICAL_STRESS_SCENARIOS,
  normalizeAllocation,
  combineInvestAndCashAllocation,
  estimatePortfolioExpectedReturn,
  buildMonthlyAllocationPlan,
  simulateGeopoliticalStress,
  classifyVixStatus,
  IDECO_CONTRIBUTION_TIERS,
  DEFAULT_IDECO_ANNUAL_FEE_YEN,
  compareIdecoContributionTiers,
  calculateIdecoNetTaxBenefit,
  estimatePastBenefit,
  buildObjectiveSummary,
  buildTaxAdvantageSeries,
  taxRules,
  formatMan,
  formatYen,
};
