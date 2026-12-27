# 実態データ診断ラボ（RealData Lab）

公開サイト：**<https://real-data-portal.pages.dev/>**

公的統計（総務省 e-Stat・国土交通省 不動産情報ライブラリ・FRED 等）と最新税制ルール（令和8年12月施行の基礎控除・給与所得控除改正、令和8年度住宅ローン減税、2026年・2027年 iDeCo 改正等）に基づき、**表面の数字に騙されず実質手取り・生涯キャッシュフロー・将来リスクを試算できる無料Webツール集**（全6ツール・134ページ・登録不要）です。

## 収録ツール一覧（全6ツール）

| ツール | URL | 主な機能 |
| --- | --- | --- |
| **人生マネー総合診断ダッシュボード** | [`/tools/life-plan/`](https://real-data-portal.pages.dev/tools/life-plan/) | 下の5ツールの試算値をブラウザ内で自動連携し、現在〜100歳の純資産推移と Plan A vs Plan B（What-If 最適化）を一画面で比較 |
| **年収→手取り・ふるさと納税上限シミュレーター** | [`/tools/takehome-tax/`](https://real-data-portal.pages.dev/tools/takehome-tax/) | 令和8年12月改正（基礎控除104万/67万/62万等）対応。社会保険料・手取り・ふるさと納税上限・iDeCo 節税額を一発試算（[年収別 300〜1,500万円・13ページ](https://real-data-portal.pages.dev/tools/takehome-tax/income-500/)） |
| **NISA・iDeCo 積立〜出口税制一気通貫シミュレーター** | [`/tools/nisa-ideco-exit/`](https://real-data-portal.pages.dev/tools/nisa-ideco-exit/) | 交付目論見書 PDF のブラウザ内自動解析（3段階コスト帯表示）、4資産配分、FRED 市場リスク温度計、退職金重複調整（10年/20年ルール）、出口3パターン比較 |
| **住宅ローン比較シミュレーター** | [`/tools/mortgage-compare/`](https://real-data-portal.pages.dev/tools/mortgage-compare/) | 変動 vs 固定、金利上昇ストレス、損益分岐金利、令和8年度住宅ローン減税、繰上返済 vs 新NISA 運用比較（[借入額別 2,000〜8,000万円・11ページ](https://real-data-portal.pages.dev/tools/mortgage-compare/loan-4000/)） |
| **老後資金・公的年金手取り・資産取り崩しシミュレーター** | [`/tools/retirement-drawdown/`](https://real-data-portal.pages.dev/tools/retirement-drawdown/) | 令和8年度年金基準・公的年金等控除・税/社保控除後の実質手取り、繰上げ/繰下げ比較、4%ルール/定額取り崩しシミュレーション |
| **全国主要100自治体 実質可処分所得・空き家診断** | [`/`](https://real-data-portal.pages.dev/) / [`/cities/`](https://real-data-portal.pages.dev/cities/) | 2自治体比較診断＋100自治体個別ページ。税・社会保険・住居費・地域物価差を反映した実質可処分余力、人口推移、空き家率・不動産維持リスクを可視化 |

## プライバシー・セキュリティ設計

- **ブラウザ内完結（外部送信・保存ゼロ）**：年収・資産・家族構成などの入力値およびアップロードした交付目論見書 PDF はすべてお使いのブラウザ内のみで処理し、外部サーバーへの送信・保存は一切行いません。
- **HTTP セキュリティヘッダー完備**：`public/_headers` により `Content-Security-Policy`（外部CDNゼロ）、`X-Frame-Options: DENY`、`Strict-Transport-Security` 等を設定しています。
- **匿名アクセス統計のみ**：サイト改善のため、Cookie 不使用の Cloudflare Web Analytics のみ利用しています。

## 完全自動更新アーキテクチャ（GitHub Actions × Cloudflare Pages）

- **フレームワーク**：Astro 5（完全静的生成）・Chart.js・PDF.js（ローカルアセット同梱・外部CDNゼロ）
- **税制・前提データの SSOT 管理**：
  - `data/tax_rules/current.json`：所得税・住民税・社会保険料・住宅ローン減税・年金・iDeCo/NISA ルールを一元管理
  - `data/tax_rules/market_assumptions.json`：金利・修繕率・世帯別標準前提
  - `scripts/scoring_rules.json`：自治体リスクスコア係数・閾値
- **自動監視・更新ワークフロー**：
  - `daily-market-indicators.yml`：FRED 公式 CSV から市場リスク指標（VIX・米10年債・WTI原油・ドル円）を平日毎日自動更新
  - `monthly-data-deploy.yml`：総務省 e-Stat API・国交省 不動産情報ライブラリ API から月次取得し、退行ゲート検証 PASS 時のみ更新・デプロイ（異常時は自動ロールバック＆重複防止付き GitHub Issue 通知）
  - `annual-law-check.yml`：毎年 3月15日・4月1日に法改正・保険料率確認チェックリストを Issue 自動起票
  - `ci-build.yml`：テスト（`npm test`）・ビルド・Cloudflare Pages 自動デプロイ

## 開発・検証コマンド

```powershell
npm ci
npm run data:validate   # データセット整合性・退行検証
npm test                # 計算エンジン・パーサー・セキュリティ回帰テスト
npm run build           # 静的サイト生成（dist/ 134ページ）
```

## 出典・免責事項

- 算出ロジック・出典・免責の詳細は [`/methodology/`](https://real-data-portal.pages.dev/methodology/) をご覧ください。
- 本サイトの試算結果は公的統計・現行法令に基づく一般的な参考情報であり、個別の税務相談・投資助言・金融商品の売買推奨を行うものではありません。最終判断は公的機関・税理士・ファイナンシャルプランナー等の専門家へご確認ください。
- 本サイトはアフィリエイト広告（PR）を利用しています。
