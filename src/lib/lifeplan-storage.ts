export type ToolSourceId = 'takehome' | 'nisa_ideco' | 'retirement' | 'mortgage';

export const LIFEPLAN_STORAGE_KEY = 'rdl_lifeplan_state_v1';

export const TOOL_SOURCE_LABELS: Record<ToolSourceId, string> = {
  takehome: '手取り・ふるさと納税',
  nisa_ideco: 'NISA・iDeCo',
  retirement: '老後資金・年金',
  mortgage: '住宅ローン',
};

export interface LifePlanSnapshotData {
  annualIncomeMan?: number;
  familyPreset?: string;
  currentAge?: number;
  nisaMonthlyYen?: number;
  idecoMonthlyYen?: number;
  currentAssetsMan?: number;
  activeReturnPct?: number;
  retirementLivingMonthlyMan?: number;
  pensionMonthly65Man?: number;
  retirementReturnPct?: number;
  inflationPct?: number;
  housingMode?: 'rent' | 'mortgage';
  mortgagePrincipalMan?: number;
  mortgageYears?: number;
  mortgageRatePct?: number;
  mortgageCategory?: string;
}

export interface LifePlanStoredState {
  version: 1;
  updatedAt: string;
  sources: Partial<Record<ToolSourceId, string>>;
  data: LifePlanSnapshotData;
}

export function loadLifePlanState(): LifePlanStoredState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LIFEPLAN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LifePlanStoredState>;
    if (!parsed || parsed.version !== 1 || typeof parsed.data !== 'object' || parsed.data === null) {
      return null;
    }
    return {
      version: 1,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      sources: parsed.sources && typeof parsed.sources === 'object' ? parsed.sources : {},
      data: parsed.data,
    };
  } catch {
    return null;
  }
}

export function saveToolSnapshot(source: ToolSourceId, partial: LifePlanSnapshotData): void {
  if (typeof window === 'undefined') return;
  try {
    const existing = loadLifePlanState();
    const now = new Date().toISOString();
    const nextData: LifePlanSnapshotData = { ...(existing?.data ?? {}) };
    (Object.keys(partial) as Array<keyof LifePlanSnapshotData>).forEach((k) => {
      const val = partial[k];
      if (typeof val === 'number') {
        if (Number.isFinite(val)) {
          (nextData as Record<string, unknown>)[k] = val;
        }
      } else if (typeof val === 'string' && val.length > 0) {
        (nextData as Record<string, unknown>)[k] = val;
      }
    });
    const nextState: LifePlanStoredState = {
      version: 1,
      updatedAt: now,
      sources: {
        ...(existing?.sources ?? {}),
        [source]: now,
      },
      data: nextData,
    };
    window.localStorage.setItem(LIFEPLAN_STORAGE_KEY, JSON.stringify(nextState));
  } catch {
    // プライベートブラウズや容量制限などの例外を安全に吸収
  }
}

export function clearLifePlanState(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(LIFEPLAN_STORAGE_KEY);
  } catch {
    // 例外を安全に吸収
  }
}
