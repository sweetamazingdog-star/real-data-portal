export type AffiliateCategory =
  | 'sell_appraisal'
  | 'mortgage'
  | 'moving'
  | 'internet'
  | 'career'
  | 'fp_consultation'
  | 'securities_account';

export interface AffiliateOffer {
  id: AffiliateCategory;
  /** ASP提携後に true へ変更し url を差し込むと自動で表示・PR表記点灯 */
  enabled: boolean;
  label: string;
  title: string;
  description: string;
  ctaText: string;
  /** 公式指定テキストを1文字も改変せずそのまま出力する場合 true */
  exactAnchorText?: boolean;
  url: string;
  /** ASP公式1×1計測ピクセルURL（任意） */
  pixelUrl?: string;
  sponsorNote: string;
}

/**
 * 文脈連動型ASP枠の一元管理レジストリ
 * 初期状態（enabled: false）ではダミー広告や「準備中」バナーを一切表示しません。
 * 提携完了後に enabled: true と url を設定すると、診断結果の文脈に沿った箇所へ
 * 景品表示法準拠の「PR」表記付きで自動表示されます。
 */
export const AFFILIATE_OFFERS: Record<AffiliateCategory, AffiliateOffer> = {
  sell_appraisal: {
    id: 'sell_appraisal',
    enabled: false,
    label: '不動産査定・流動性確認',
    title: '保有物件の現在相場を複数社で比較確認する',
    description: '空き家率・人口動態の変化により、地域ごとの実勢売却価格には大きな差が生じています。',
    ctaText: '無料で一括査定を確認する',
    url: '',
    sponsorNote: 'PR・外部提携サービス',
  },
  mortgage: {
    id: 'mortgage',
    enabled: false,
    label: '住宅ローン比較・見直し',
    title: '最新金利で実質総支払額と借換メリットを試算する',
    description: '住居費は実質可処分所得を最も左右する固定費です。返済条件を比較して手残りを守ります。',
    ctaText: '金利比較・借換診断へ',
    url: '',
    sponsorNote: 'PR・外部提携サービス',
  },
  moving: {
    id: 'moving',
    enabled: false,
    label: '引っ越し費用見積り',
    title: '移住・住み替えの引っ越し相場をまとめて把握する',
    description: '年間実質手取りが改善するエリアへ移る際の初期移動コストを事前に確認できます。',
    ctaText: '引っ越し相場を比較する',
    url: '',
    sponsorNote: 'PR・外部提携サービス',
  },
  internet: {
    id: 'internet',
    enabled: true,
    label: '引越し・通信費の見直し（光回線）',
    title: '住み替え・固定費見直し時の光回線チェック（正規代理店 NEXT）',
    description: '引越しや固定費見直しのタイミングで光回線を確認することで、毎月の通信費負担を整理できます。オプション加入条件なし・最新のキャッシュバック特典は公式代理店（NEXT）サイトでご確認ください。',
    ctaText: 'auひかり',
    exactAnchorText: true,
    url: 'https://px.a8.net/svt/ejp?a8mat=4BIYCQ+4NW9DE+348K+3H1GGY',
    pixelUrl: 'https://www14.a8.net/0.gif?a8mat=4BIYCQ+4NW9DE+348K+3H1GGY',
    sponsorNote: 'PR・外部提携サービス',
  },
  career: {
    id: 'career',
    enabled: false,
    label: 'リモート・年収アップ検討',
    title: '住む場所を選ばない働き方・年収レンジを調べる',
    description: '物価・住居費の差を活かしたフルリモート求人や転職市場の年収水準を確認できます。',
    ctaText: '関連求人をチェックする',
    url: '',
    sponsorNote: 'PR・外部提携サービス',
  },
  fp_consultation: {
    id: 'fp_consultation',
    enabled: true,
    label: 'FP無料相談（家計・貯蓄・老後）',
    title: '家計・貯蓄・老後資金・住宅ローンをFPに無料相談する',
    description: '家計バランス・貯蓄計画・老後資金・住宅ローンなどお金の悩みをファイナンシャルプランナー（FP）へ無料で相談できる窓口です。対応エリア・相談方法・最新のサービス内容は公式サイトでご確認ください。※本案内は特定金融商品や保険契約の勧誘・推奨を行うものではありません。',
    ctaText: '貯蓄の無料相談サイト「ガーデン」',
    exactAnchorText: true,
    url: 'https://px.a8.net/svt/ejp?a8mat=4BIYCQ+3GFM7M+4GN2+HV7V6',
    pixelUrl: 'https://www15.a8.net/0.gif?a8mat=4BIYCQ+3GFM7M+4GN2+HV7V6',
    sponsorNote: 'PR・外部提携サービス',
  },
  securities_account: {
    id: 'securities_account',
    enabled: true,
    label: '個人型確定拠出年金（iDeCo）口座',
    title: '松井証券のiDeCo（個人型確定拠出年金）を確認する',
    description: '長期の資産形成では運用コストや取扱商品の確認が重要です。松井証券のiDeCoの取扱ファンド・運営管理手数料・口座開設手順などの最新条件は公式サイトでご確認ください。※投資信託等の運用には元本割れリスクがあり、将来の成果を保証するものではありません。',
    ctaText: '松井証券ではじめるiDeCo',
    exactAnchorText: true,
    url: 'https://px.a8.net/svt/ejp?a8mat=4BIYCQ+4OHOZ6+3XCC+BXIYQ',
    pixelUrl: 'https://www17.a8.net/0.gif?a8mat=4BIYCQ+4OHOZ6+3XCC+BXIYQ',
    sponsorNote: 'PR・外部提携サービス',
  },
};

export function getActiveOffers(categories: AffiliateCategory[]): AffiliateOffer[] {
  return categories
    .map((key) => AFFILIATE_OFFERS[key])
    .filter((offer) => offer && offer.enabled && offer.url.trim().length > 0);
}

export function hasAnyActiveAffiliate(): boolean {
  return Object.values(AFFILIATE_OFFERS).some((o) => o.enabled && o.url.trim().length > 0);
}

/**
 * サブ保存用の公式A8.net広告素材レジストリ（通常表示は無効・差し替え保管用）
 */
export const AFFILIATE_BACKUP_CREATIVES = [
  {
    id: 'internet_au_hikari_001',
    program: 'auひかり（株式会社NEXT / s00000014546021）素材ID 001',
    enabled: false,
    url: 'https://px.a8.net/svt/ejp?a8mat=4BIYCQ+4NW9DE+348K+3H18R6',
    pixelUrl: 'https://www18.a8.net/0.gif?a8mat=4BIYCQ+4NW9DE+348K+3H18R6',
    ctaText: '【他社よりお得なauひかりサイトはここ！】',
  },
  {
    id: 'ideco_matsui_002',
    program: '松井証券ではじめる【iDeCo】（s00000018318002）素材ID 002',
    enabled: false,
    url: 'https://px.a8.net/svt/ejp?a8mat=4BIYCQ+4OHOZ6+3XCC+BX3J6',
    pixelUrl: 'https://www17.a8.net/0.gif?a8mat=4BIYCQ+4OHOZ6+3XCC+BX3J6',
    ctaText: 'iDeCoで節税しよう',
  },
];
