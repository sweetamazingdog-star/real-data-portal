import {
  taxRules,
  LIFEPLAN_DEFAULTS,
  LIFEPLAN_PRESETS,
  STRESS_SCENARIOS_LP,
  EDUCATION_TRACKS,
  WHAT_IF_OPTIONS,
  FAMILY_PRESETS,
  MORTGAGE_RULES,
  buildLifeEventsSchedule,
  simulateLifePlan,
  simulateLifePlanComparison,
  formatMan,
  formatYen,
} from './calc-lifeplan-core.mjs';

export type LifePlanStressId = 'standard' | 'inflation2' | 'crash25';
export type EducationTrackId = 'public' | 'private_hs';

export interface LifePlanWhatIfToggles {
  boostIdeco?: boolean;
  boostNisa20k?: boolean;
  delayPension70?: boolean;
  cutFixedCost30k?: boolean;
}

export interface LifePlanTimelinePoint {
  age: number;
  phase: 'working' | 'retirement';
  financialAssetsYen: number;
  loanBalanceYen: number;
  netWorthYen: number;
}

export interface LifePlanCashflowRow {
  age: number;
  phase: 'working' | 'retirement';
  netIncomeYen: number;
  livingAndHousingYen: number;
  eventExpenseYen: number;
  annualBalanceYen: number;
  financialAssetsYen: number;
  loanBalanceYen: number;
  netWorthYen: number;
}

export interface LifePlanActionItem {
  id: string;
  severity: 'high' | 'medium' | 'info';
  title: string;
  detail: string;
  impactLabel: string;
  href: string;
  linkLabel: string;
}

export interface LifePlanInput {
  currentAge: number;
  familyPreset: string;
  annualIncomeYen: number;
  housingMode: 'rent' | 'mortgage';
  monthlyRentYen: number;
  mortgagePrincipalYen: number;
  mortgageYears: number;
  mortgageRatePct: number;
  mortgageCategory: string;
  nisaMonthlyYen: number;
  idecoMonthlyYen: number;
  currentAssetsYen: number;
  basicLivingMonthlyYen: number;
  pensionMonthly65Yen: number;
  retirementLivingMonthlyYen: number;
  activeReturnPct: number;
  retirementReturnPct: number;
  inflationPct: number;
  pensionStartAge?: number;
  stressScenario?: LifePlanStressId;
  childrenCount?: number;
  educationTrack?: EducationTrackId;
  retirementBonusYen?: number;
  periodicMajorCostYen?: number;
}

export {
  taxRules,
  LIFEPLAN_DEFAULTS,
  LIFEPLAN_PRESETS,
  STRESS_SCENARIOS_LP,
  EDUCATION_TRACKS,
  WHAT_IF_OPTIONS,
  FAMILY_PRESETS,
  MORTGAGE_RULES,
  buildLifeEventsSchedule,
  simulateLifePlan,
  simulateLifePlanComparison,
  formatMan,
  formatYen,
};
