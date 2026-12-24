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
  {
    id: 'takehome-tax',
    slug: 'takehome-tax',
    href: '/tools/takehome-tax/',
    shortTitle: '手取り・ふるさと納税',
    title: '年収→手取り・社会保険・ふるさと納税上限 一発シミュレーター',
    category: '給与・税制・節税',
    status: 'live',
    statusLabel: '公開中',
    summary:
      '令和8年（2026年）12月1日施行の所得税基礎控除（最大104万円）・給与所得控除（最低74万円）に完全対応。手取り額・社会保険料・税の内訳・ふるさと納税2,000円上限とiDeCo併用時の年間純メリットを一発試算します。',
    targetAudience: '会社員・共働き世帯・ふるさと納税やiDeCoを検討する20〜60代',
    dataSources: ['国税庁 令和8年12月施行 税制改正公表値', '協会けんぽ 東京都目安料率', '総務省 地方税基準'],
    accentColor: '#1d4ed8',
  },
  {
    id: 'retirement-drawdown',
    slug: 'retirement-drawdown',
    href: '/tools/retirement-drawdown/',
    shortTitle: '老後資金・取り崩し',
    title: '老後資金・公的年金手取り・資産取り崩し（4%ルール）シミュレーター',
    category: '老後資金・年金・取崩し',
    status: 'live',
    statusLabel: '公開中',
    summary:
      '令和8年度公的年金基準と所得税基礎控除104万円に対応。65歳資産・生活費・年金額面から「実質手取り年金」「資産寿命」「95/100歳まで持つ予算上限」「繰上げ・繰下げの手取り損益分岐点」を一発試算します。',
    targetAudience: '50〜70代・老後の取り崩しや年金受給年齢を検討するすべての方',
    dataSources: ['厚労省 令和8年度年金額基準', '国税庁 公的年金等控除・基礎控除104万', '標準国保・介護モデル'],
    accentColor: '#1e40af',
  },
  {
    id: 'mortgage-compare',
    slug: 'mortgage-compare',
    href: '/tools/mortgage-compare/',
    shortTitle: '住宅ローン比較',
    title: '住宅ローン（変動 vs 固定・金利上昇・繰上返済 vs 新NISA）シミュレーター',
    category: '住宅ローン・減税・資産配分',
    status: 'live',
    statusLabel: '公開中',
    summary:
      '令和8年度住宅ローン減税改正に対応。借入条件・金利上昇ストレス想定から「実質負担総額差」「5年後損益分岐金利」「繰上返済 vs 新NISA運用の優劣」「手取り返済負担率」を一発試算します。',
    targetAudience: 'マイホーム検討者・既存住宅ローン保有者・借換え検討層',
    dataSources: ['国土交通省 令和8年住宅ローン減税基準', '国税庁 No.1211-1', '新NISA制度基準'],
    accentColor: '#0284c7',
  },
  {
    id: 'life-plan',
    slug: 'life-plan',
    href: '/tools/life-plan/',
    shortTitle: '人生マネー総合診断',
    title: '人生マネー総合診断ダッシュボード（全5ツール統合キャッシュフロー）',
    category: '統合診断・ライフプラン',
    status: 'live',
    statusLabel: '公開中・統合版',
    summary:
      '手取り・ふるさと納税、自治体比較、住宅ローン、NISA・iDeCo、老後取り崩しの全5ツールを統合。現在年齢〜100歳の純資産推移・総合ランク（S〜C）・優先アクションTOP3を一画面で自動診断します。',
    targetAudience: '現役から老後までの家計全体・資産推移をまとめて点検したい方',
    dataSources: ['全5ツールの統合計算エンジン', '令和8年度税制・年金基準', 'ブラウザ内自動連携（データ外部送信なし）'],
    accentColor: '#059669',
  },
];

export const LIVE_TOOLS = PORTAL_TOOLS.filter((t) => t.status === 'live');
export const PLANNED_TOOLS = PORTAL_TOOLS.filter((t) => t.status === 'planned');
