export type ToolStatus = 'live' | 'planned';

export interface PortalTool {
  id: string;
  slug: string;
  href: string;
  shortTitle: string;
  title: string;
  category: string;
  status: ToolStatus;
  statusLabel: string;
  summary: string;
  targetAudience: string;
  dataSources: string[];
  accentColor: string;
}

/**
 * マルチツール登録レジストリ（SSOT）
 * 2本目以降のツール（NISA・iDeCo 出口戦略シミュレーター等）は、
 * この配列へ1エントリ追加するだけでヘッダー・ツール一覧へ自動反映されます。
 */
export const PORTAL_TOOLS: PortalTool[] = [
  {
    id: 'city-disposable-risk',
    slug: 'city-disposable-risk',
    href: '/',
    shortTitle: '2自治体・100市区町村診断',
    title: '全国主要100自治体 実質可処分所得 × 人口動態 × 空き家リスク診断',
    category: '暮らし・住まい・移住',
    status: 'live',
    statusLabel: '公開中',
    summary:
      '年収・世帯構成・住居タイプ（賃貸／持ち家）を入力すると、税・社会保険・住居費・物価を差し引いた「実質可処分余力」と、人口推移・空き家率・不動産相場を並べて比較できます。',
    targetAudience: '移住・住宅購入・売却・転職エリアを検討する30〜50代',
    dataSources: ['総務省 e-Stat API', '国土交通省 不動産情報ライブラリ API', '公的税制・社保料率基準'],
    accentColor: '#1d4ed8',
  },
  {
    id: 'nisa-ideco-exit',
    slug: 'nisa-ideco-exit',
    href: '/tools/#nisa-ideco',
    shortTitle: 'NISA・iDeCo 出口試算',
    title: 'NISA・iDeCo 積立〜出口受取税制 一気通貫シミュレーター',
    category: '資産形成・老後税制',
    status: 'planned',
    statusLabel: '設計中（第2弾）',
    summary:
      '積立期の所得控除メリットだけでなく、退職所得控除・公的年金等控除・5年/10年ルール重複制限まで織り込んで、一時金・年金・併用受取の手取り最大化ルートを自動試算する予定です。',
    targetAudience: '新NISA・iDeCoを活用中の30〜60代会社員・個人事業主',
    dataSources: ['国税庁 公表税率・控除ルール', '金融庁 制度公開情報', '公的統計モデル'],
    accentColor: '#0f766e',
  },
];

export const LIVE_TOOLS = PORTAL_TOOLS.filter((t) => t.status === 'live');
export const PLANNED_TOOLS = PORTAL_TOOLS.filter((t) => t.status === 'planned');
