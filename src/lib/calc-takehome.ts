import {
  TAKEHOME_RULES,
  IDECO_CHIPS_YEN,
  QUICK_TABLE_INCOMES_MAN,
  AGE_GROUPS,
  FAMILY_PRESETS,
  TAKEHOME_DEFAULTS,
  calcTakehomeEmploymentDeduction,
  calcTakehomeBasicDeduction,
  calcTakehomeSpouseDeduction,
  calcIncomeAdjustmentDeduction,
  calcSocialInsurance2026,
  getMarginalIncomeTaxRate,
  calculateTakehomeCore,
  calculateTakehome,
  buildTakehomeQuickTable,
  buildIncomePageData,
  taxRules,
  formatMan,
  formatYen,
} from './calc-takehome-core.mjs';

export type AgeGroupId = 'under_40' | '40_64' | '65_plus';
export type FamilyPresetId = 'single' | 'dual_income' | 'spouse' | 'spouse_child';

export interface TakehomeInput {
  annualIncomeYen: number;
  ageGroup?: AgeGroupId;
  bonusMonths?: number;
  hasSpouseDeduction?: boolean;
  depGeneral?: number;
  depSpecific?: number;
  hasChildUnder23?: boolean;
  specificRelativeSpecialItYen?: number;
  lifeInsuranceDeductionYen?: number;
  housingLoanCreditYen?: number;
  idecoMonthlyYen?: number;
}

export interface SocialInsuranceBreakdown {
  healthYen: number;
  nursingYen: number;
  pensionYen: number;
  employmentYen: number;
  totalYen: number;
}

export interface IdecoFurusatoComparison {
  isGuidePreview: boolean;
  comparedIdecoMonthlyYen: number;
  comparedIdecoAnnualYen: number;
  idecoIncomeTaxSavingYen: number;
  idecoResidentTaxSavingYen: number;
  idecoTaxSavingAnnualYen: number;
  furusatoLimitBeforeYen: number;
  furusatoLimitAfterYen: number;
  furusatoLimitDropYen: number;
  furusatoGiftImpactYen: number;
  netCombinedBenefitYen: number;
}

export interface TakehomeResult {
  annualIncomeYen: number;
  ageGroup: AgeGroupId;
  bonusMonths: number;
  idecoMonthlyYen: number;
  idecoRequestedYen: number;
  idecoCapExceeded: boolean;
  idecoAnnualYen: number;
  employmentDeductionYen: number;
  incomeAdjustmentDeductionYen: number;
  totalIncomeYen: number;
  basicDeductionItYen: number;
  basicDeductionRtYen: number;
  spouseDeductionItYen: number;
  spouseDeductionRtYen: number;
  dependentDeductionItYen: number;
  dependentDeductionRtYen: number;
  taxableIncomeItYen: number;
  taxableIncomeRtYen: number;
  marginalIncomeTaxRate: number;
  socialInsurance: SocialInsuranceBreakdown;
  incomeTaxYen: number;
  residentTaxIncomeLevyYen: number;
  residentTaxFlatYen: number;
  adjustmentCreditYen: number;
  residentTaxYen: number;
  appliedHousingLoanItYen: number;
  appliedHousingLoanRtYen: number;
  totalTaxYen: number;
  totalDeductionYen: number;
  takeHomeAnnualYen: number;
  takeHomeMonthlyYen: number;
  monthlySalaryExBonusYen: number;
  bonusTakeHomeTotalYen: number;
  takeHomeRatePct: number;
  furusatoLimitYen: number;
  idecoComparison: IdecoFurusatoComparison;
}

export {
  TAKEHOME_RULES,
  IDECO_CHIPS_YEN,
  QUICK_TABLE_INCOMES_MAN,
  AGE_GROUPS,
  FAMILY_PRESETS,
  TAKEHOME_DEFAULTS,
  calcTakehomeEmploymentDeduction,
  calcTakehomeBasicDeduction,
  calcTakehomeSpouseDeduction,
  calcIncomeAdjustmentDeduction,
  calcSocialInsurance2026,
  getMarginalIncomeTaxRate,
  calculateTakehomeCore,
  calculateTakehome,
  buildTakehomeQuickTable,
  buildIncomePageData,
  taxRules,
  formatMan,
  formatYen,
};
