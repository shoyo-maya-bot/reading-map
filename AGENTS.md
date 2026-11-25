# AI エージェント向けの作業メモ

## これは何か

読んだ技術記事をブラウザの中だけで分類して「学習マップ」にする Chrome 拡張（Manifest V3）。TypeScript + Vite。

## 構成

- `public/manifest.json` … 拡張の設定。ビルドで `dist/` にそのままコピーされる
- `src/background.ts` … service worker。許可したサイトのタブが読み込まれたら `src/extract.ts` の `extractPage` を `chrome.scripting.executeScript` で差し込み、結果を IndexedDB に保存。chrome の API をつなぐだけで、判断は `src/lib/recorder.ts`
- `src/lib/recorder.ts` … 記録してよいか（記録オン・シークレットでない・設定にあるサイト・Chrome の許可・タブと URL のホスト一致）の判断と保存。**プライバシーの境目はここに集める**
- `src/lib/validate.ts` … 読み込む JSON・保存済みの島・ベクトルの検査と上限
- `src/extract.ts` … 差し込む関数。**関数の中身だけがページに送られるので、外の変数・import を使ってはいけない**
- `src/lib/` … 画面に依存しない処理。テストはここを対象にする
  - `embedder.ts`（transformers.js / テスト用の HashEmbedder）、`kmeans.ts`、`themes.ts`（島づくりと前回との対応づけ）、`naming.ts` + `tokenize.ts`（島の名前）、`pipeline.ts`、`db.ts`、`capture.ts`、`recommend.ts`、`weekly.ts`、`level.ts`、`layout.ts`、`sites.ts`、`exportImport.ts`
- `src/map/` … 学習マップの画面（`map.html` が入口）
- `src/demo/` … 架空の記事（`articles.json`）と本物のモデルで作ったベクトル（`vectors.json`）。`?demo=1` で使う
- `scripts/` … スクリーンショット、通しの確認（e2e）、モデル取得、zip、アイコン
- `tests/` … Vitest。`tests/helpers.ts` に架空の記事と偽の埋め込み

## 確認コマンド

```bash
npm ci
npm run lint && npm run typecheck && npm test && npm run build
```

CI（`.github/workflows/ci.yml`）は Ubuntu と Windows で `npm ci --ignore-scripts`・lint・テスト・ビルド・zip を回す。

## やってはいけないこと

- 記録（記事の内容・URL・滞在時間など）を端末の外に送る処理を足す。`manifest.json` の CSP を緩める（`default-src 'self'` を外す、`connect-src` を広げるなど）
- 保存済み・読み込んだ値を検査せずに画面（特に `style` 属性）へ入れる。色相は `safeHue` を通す
- JSON の読み込みで島（themes）や記事の id をそのまま使う（記事の id は URL から作り直す）
- 従量課金の API（OpenAI / Anthropic / Gemini など）を組み込む
- ONNX Runtime の wasm やスクリプトを CDN から読む（拡張に同梱する。`embedder.ts` の `wasmPaths` と `useWasmCache = false`、`vite.config.ts` の CDN の URL を消す処理を外さない）
- モデルの版（`MODEL_REVISION`）を固定せずに取得する
- `host_permissions` に固定のサイトを足す（サイトは利用者がボタンで許可する `optional_host_permissions` で扱う）
- テストで本物のモデルやネットワークを使う（`HashEmbedder` か `src/demo/vectors.json` を使う）
- 実在の記事・人・会社のデータをサンプルに入れる
- `public/models/`（大きなモデル）や `.env` をコミットする
