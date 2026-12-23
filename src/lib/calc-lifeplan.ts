import {
  taxRules,
  LIFEPLAN_DEFAULTS,
  LIFEPLAN_PRESETS,
  FAMILY_PRESETS,
  MORTGAGE_RULES,
  simulateLifePlan,
  formatMan,
  formatYen,
} from './calc-lifeplan-core.mjs';

export interface LifePlanTimelinePoint {
  age: number;
  phase: 'working' | 'retirement';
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
}

export {
  taxRules,
  LIFEPLAN_DEFAULTS,
  LIFEPLAN_PRESETS,
  FAMILY_PRESETS,
  MORTGAGE_RULES,
  simulateLifePlan,
  formatMan,
  formatYen,
};
