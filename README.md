# 実態データ診断ラボ（RealData Lab）

完全0円構成（**GitHub Actions 無料枠 × Cloudflare Pages 無料枠 `*.pages.dev`**）で自動更新・自動公開する、マルチツール対応の公的データ診断ポータルです。

## 含まれる機能（MVP）
- **トップページ（`/`）**：2自治体比較インタラクティブ診断（Chart.js 3グラフ＋比較表＋プリセット4種）
- **主要100自治体一覧（`/cities/`）**：検索・地方・区分フィルタ付き一覧
- **主要100自治体 個別診断ページ（`/cities/[slug]/`）**：静的自動生成・固有 `title/meta/OGP/JSON-LD`・人口推移＆不動産㎡単価グラフ・ベンチマーク比較・近隣比較リンク
- **マルチツール一覧ハブ（`/tools/`）**：第2弾（NISA・iDeCo 出口戦略一気通貫シミュレーター等）を追加できる拡張前提構造
- **算出ロジック・出典・免責（`/methodology/`）**：E-E-A-T・公的API出典表記・免責
- **SEO基盤**：`@astrojs/sitemap`（`sitemap-index.xml`）＋ `robots.txt`

## CEO 初回セットアップ手順（完全0円）

### 1. GitHub リポジトリ作成 & Push
1. GitHub で新規リポジトリ（例：`real-data-portal`）を作成。
2. このディレクトリを初回コミットして push：
   ```powershell
   cd C:\Users\sweet\Desktop\real-data-portal
   git add .
   git commit -m "feat: initial MVP of RealData Lab"
   git remote add origin https://github.com/<あなたのユーザー名>/real-data-portal.git
   git push -u origin main
   ```

### 2. Cloudflare Pages 連携 & GitHub Secrets 登録
1. Cloudflare で無料アカウント作成 → **Workers & Pages** → **Pages** → プロジェクト `real-data-portal` を作成（Direct Upload または任意設定で `*.pages.dev` を確保）。
2. Cloudflare 右上プロフィール → **API Tokens** → `Cloudflare Pages: Edit` 権限のトークンを発行。Account ID も控える。
3. GitHub リポジトリの **Settings → Secrets and variables → Actions** に以下を登録：
   - Secrets：`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`
   - Variables（任意）：`CF_PAGES_PROJECT`（デフォルト `real-data-portal`）、`SITE_URL`（例 `https://real-data-portal.pages.dev`）

### 3. 公的 API キー取得（無料）
- **総務省 e-Stat API（即時発行）**：e-Stat で無料登録 → マイページ「API機能」でアプリケーションIDを発行 → GitHub Secrets `ESTAT_APP_ID` に登録。
- **国土交通省 不動産情報ライブラリ API（要審査・数営業日）**：公式サイトから利用申請 → 発行されたAPIキーを GitHub Secrets `MLIT_API_KEY` に登録。

### 4. 初回動作確認 & 自動監視・保守
- GitHub の **Actions** タブから **`Monthly Data Refresh & Cloudflare Pages Deploy`** を手動実行（`workflow_dispatch`）。
- API 取得・前回値比較の退行ゲート（`validate_dataset.py --baseline`）が PASS かつ**実質差分がある場合のみ**、`data/generated/cities_100.json` が `[skip ci]` 付きで自動コミット＆再デプロイされます（sitemap の `lastmod` も実更新日時と連動）。
- API 障害・異常急変・有効アフィリエイト URL の 404 等を検知した場合は、前回正常データを復元したうえで **重複防止付きの GitHub Issue** を自動起票します。
- 毎年 **3 月 15 日・4 月 1 日** に `annual-law-check.yml` が協会けんぽ料率・雇用保険料率・税制改正の確認 Issue を公式出典 URL 付きで自動起票します。
- 税制・市場前提・リスク係数は以下で一元管理しています：
  - `data/tax_rules/current.json`（令和 8 年度改正反映・旧版は `archive/`）
  - `data/tax_rules/market_assumptions.json`（金利・修繕率・世帯別標準生活費/面積）
  - `scripts/scoring_rules.json`（リスクスコア係数・ランク境界・構造タグ閾値）
  - `src/config/simulator.ts`（デフォルト年収・世帯・プリセット）

### 5. ASP アフィリエイト反映（サイト公開後）
- 無料サブドメイン対応の ASP（A8.net / もしもアフィリエイト等）で提携後、`src/config/affiliates.ts` の該当項目を `enabled: true` にし `url` を設定するだけで、診断結果の文脈に沿った PR 枠が自動点灯します。
