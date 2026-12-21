import datasetJson from '../../data/generated/cities_100.json';
import type { CityData } from './calc-disposable';

export interface DatasetMeta {
  generated_at: string;
  content_hash: string;
  fiscal_year_label: string;
  tax_effective_from: string;
  data_source_mode: string;
  live_override_cities: number;
  population_years: number[];
  population_latest_year: number;
  price_years: number[];
  estat_credit: string;
  mlit_credit: string;
  note: string;
}

export interface DatasetSummary {
  total_cities: number;
  median_vacancy_pct: number;
  median_cpi_index: number;
  median_price_per_sqm_man: number;
  median_rent_yen_per_sqm: number;
  tokyo23_avg_cpi_index: number;
  tokyo23_avg_rent_yen_per_sqm: number;
  tokyo23_avg_price_per_sqm_man: number;
  tokyo23_avg_vacancy_pct: number;
}

export const DATASET_META: DatasetMeta = datasetJson.meta;
export const DATASET_SUMMARY: DatasetSummary = datasetJson.summary;
export const ALL_CITIES: CityData[] = datasetJson.cities as CityData[];

export const CITY_BY_SLUG: Record<string, CityData> = Object.fromEntries(
  ALL_CITIES.map((c) => [c.slug, c])
);

export const GROUP_LABELS: Record<string, string> = {
  tokyo23: '東京23区',
  seirei: '政令指定都市',
  core_migration: '人気移住・県庁中核',
};

export const REGIONS = [
  'すべて',
  '北海道・東北',
  '関東',
  '中部',
  '関西',
  '中国・四国',
  '九州・沖縄',
];

export function riskBadgeClass(rank: string): string {
  switch (rank) {
    case 'S':
      return 'badge-s';
    case 'A':
      return 'badge-a';
    case 'B':
      return 'badge-b';
    case 'C':
      return 'badge-c';
    default:
      return 'badge-d';
  }
}
