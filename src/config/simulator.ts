export const DEFAULT_ANNUAL_INCOME_MAN = 700;
export const DEFAULT_ANNUAL_INCOME_YEN = DEFAULT_ANNUAL_INCOME_MAN * 10000;
export const MIN_INCOME_MAN = 200;
export const MAX_INCOME_MAN = 3000;
export const INCOME_STEP_MAN = 50;
export const DEFAULT_HOUSEHOLD = 'couple' as const;
export const DEFAULT_HOUSING_MODE = 'rent' as const;
export const DEFAULT_COMPARE_A = 'tokyo-minato';
export const DEFAULT_COMPARE_B = 'fukuoka-fukuoka';

export interface ComparePreset {
  label: string;
  a: string;
  b: string;
  incomeMan: number;
  household: 'single' | 'couple' | 'family1' | 'family2';
}

export const POPULAR_PRESETS: ComparePreset[] = [
  { label: '港区 vs 福岡市', a: 'tokyo-minato', b: 'fukuoka-fukuoka', incomeMan: 800, household: 'couple' },
  { label: '世田谷区 vs 流山市', a: 'tokyo-setagaya', b: 'chiba-nagareyama', incomeMan: 750, household: 'family2' },
  { label: '横浜市 vs 札幌市', a: 'kanagawa-yokohama', b: 'hokkaido-sapporo', incomeMan: 650, household: 'family1' },
  { label: '大阪市 vs 軽井沢町', a: 'osaka-osaka', b: 'nagano-karuizawa', incomeMan: 900, household: 'couple' },
];
