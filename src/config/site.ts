import taxRules from '../../data/tax_rules/current.json';

export const SITE_CONFIG = {
  name: '実態データ診断ラボ',
  nameEn: 'RealData Lab',
  fullTitle: '実態データ診断ラボ（RealData Lab）',
  tagline: '公的一次データを掛け合わせ、表面の数字の罠を暴く無料診断ポータル',
  defaultDescription:
    '総務省e-Stat・国土交通省 不動産情報ライブラリ等の公的データに基づき、全国主要100自治体の実質可処分所得（税・住居費・物価補正後）・人口推移・空き家リスクを2自治体比較＆個別診断できる無料ツール。',
  url: (import.meta.env.SITE_URL || 'https://real-data-portal.pages.dev').replace(/\/+$/, ''),
  fiscalYearLabel: taxRules.fiscal_year_label,
  taxEffectiveFrom: taxRules.effective_from,
  credits: {
    estat:
      'このサービスは、政府統計総合窓口(e-Stat)のAPI機能を使用していますが、サービスの内容は国によって保証されたものではありません。',
    mlit: '出典：国土交通省 不動産情報ライブラリ（不動産価格（取引価格・成約価格）情報等）を加工して作成',
  },
  disclaimer:
    '本サイトの税額・社会保険料・住居費・実質可処分所得・不動産維持リスク等は、公的統計および一般的な制度モデルに基づく概算参考試算です。個別の税務申告・住宅購入・不動産売却・投資判断を保証するものではなく、最終判断は各自治体・税務署・金融機関・専門家にご確認ください。',
} as const;
