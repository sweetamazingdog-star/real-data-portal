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
    href: '/tools/nisa-ideco-exit/',
    shortTitle: 'NISA・iDeCo 出口試算',
    title: 'NISA・iDeCo 積立・リバランス〜出口税制 一気通貫シミュレーター',
    category: '資産形成・老後税制',
    status: 'live',
    statusLabel: '公開中',
    summary:
      '積立期の名目・実質残高と所得控除節税、売却ゼロのノーセル・リバランス配分、令和7年度改正の10年ルールを含むiDeCo出口3パターン（一時金・年金・併用）とNISA取り崩しキャッシュフローを一気通貫で自動試算します。',
    targetAudience: '新NISA・iDeCoを活用中の30〜60代会社員・個人事業主',
    dataSources: ['国税庁 公表税率・退職/年金控除ルール', '金融庁 NISA制度公開情報', '厚生労働省 iDeCo制度情報'],
    accentColor: '#0f766e',
  },
];

export const LIVE_TOOLS = PORTAL_TOOLS.filter((t) => t.status === 'live');
export const PLANNED_TOOLS = PORTAL_TOOLS.filter((t) => t.status === 'planned');
