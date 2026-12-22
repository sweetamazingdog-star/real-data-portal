import {
  MEDIUM_COST_THRESHOLD_PCT,
  HIGH_COST_THRESHOLD_PCT,
  BENCHMARK_LOW_COST_PCT,
  ASSET_CLASSES,
  classifyCostTier,
  normalizeProspectusText,
  parseProspectusText,
  calcCompoundCostImpact,
  summarizePortfolioCosts,
  mapAssetTotalsToRebalanceSlots,
  parseYenInput,
  yenToMan,
} from './parse-prospectus-core.mjs';

export type AssetClassName =
  | '国内株式'
  | '海外株式'
  | '国内債券'
  | '海外債券'
  | '国内REIT'
  | '海外REIT'
  | 'バランス・その他';

export type ProspectusParseStatus = 'complete' | 'partial' | 'unreadable';
export type CostTier = 'unknown' | 'low' | 'medium' | 'high';

export interface ParsedProspectus {
  fundName: string;
  assetClass: AssetClassName;
  assetClassDetected: boolean;
  trustFeePct: number | null;
  totalExpenseRatioPct: number | null;
  effectiveCostRate: number | null;
  costBasis: '総経費率' | '信託報酬' | '未検出';
  costTier: CostTier;
  isHighCost: boolean;
  status: ProspectusParseStatus;
  statusLabel: string;
}

export interface FundEntry extends ParsedProspectus {
  id: string;
  balanceYen: number;
}

export {
  MEDIUM_COST_THRESHOLD_PCT,
  HIGH_COST_THRESHOLD_PCT,
  BENCHMARK_LOW_COST_PCT,
  ASSET_CLASSES,
  classifyCostTier,
  normalizeProspectusText,
  parseProspectusText,
  calcCompoundCostImpact,
  summarizePortfolioCosts,
  mapAssetTotalsToRebalanceSlots,
  parseYenInput,
  yenToMan,
};
