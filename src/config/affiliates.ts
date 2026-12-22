export type AffiliateCategory =
  | 'sell_appraisal'
  | 'mortgage'
  | 'moving'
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
  url: string;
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
    enabled: false,
    label: '老後資金・出口戦略の個別確認',
    title: '退職金・iDeCoの受取時期と家計キャッシュフローをFPに無料相談する',
    description: '勤務先の退職金規程や社会保険料・配偶者控除まで含めた総合試算は、専門家との個別整理が有効です。',
    ctaText: 'FP無料相談の詳細を見る',
    url: '',
    sponsorNote: 'PR・外部提携サービス',
  },
  securities_account: {
    id: 'securities_account',
    enabled: false,
    label: '低コストNISA・iDeCo口座',
    title: '信託報酬の低いインデックスファンド対応口座を比較する',
    description: '長期運用では年率0.1%のコスト差が受取時の手取り額に影響します。主要ネット証券の手数料・商品ラインナップを確認できます。',
    ctaText: '対応証券口座を比較する',
    url: '',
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
