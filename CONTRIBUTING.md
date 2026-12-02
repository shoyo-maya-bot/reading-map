# 開発の手引き

## 準備

Node.js 22 以上が必要です。

```bash
npm ci
```

## 手元での確認（変更を出す前に全部通す）

```bash
npm run lint       # Biome（書式と lint）。直せるものは npm run format で直る
npm run typecheck  # TypeScript
npm test           # Vitest。埋め込みは偽物（語のハッシュ）に差し替えるので、ネットワークもモデルも不要
npm run build      # dist/ に拡張ができる
npm run build:demo # dist-demo/ にお試しページができる（GitHub Pages に出すもの）
```

画面を変えたときは、`dist/` を Chrome に読み込んで（README の「Chrome に読み込む」）、学習マップのページの URL に `?demo=1` を付けて確かめてください。

## 任意の確認

`.env.example` を `.env` にコピーし、`CHROME_PATH` に Chrome for Testing か Chromium の場所を書きます。

```bash
npm run screenshot   # docs/ のスクリーンショットを撮り直す（README の画像）
npm run fetch-model  # モデルを public/models/ に取得（e2e に必要）
npm run build
npm run e2e          # 記録 → 埋め込み → 島ができるまでを本物の Chrome とモデルで確かめる
```

お試しページは `npm run dev:demo` で開けます。変えたら `npm run build:demo && npm run e2e:demo` で、エラー・外への通信がないことと、幅 390px で崩れないことを確かめてください（README の画像は `npm run screenshot:demo`）。

デモの架空記事（`src/demo/articles.json`）を変えたら、`npm run demo:vectors` でベクトルを作り直し、`npm test`・`npm run screenshot`・`npm run screenshot:demo` をやり直してください。

## 決まりごと

- 記録を端末の外に送る処理は入れない（分析・エラー送信も含む）。
- 従量課金の API や外部サーバーに頼る機能は入れない。
- 依存は増やしすぎない。追加するときは版を固定する（`package-lock.json` を一緒にコミット）。
- サンプルやテストのデータは架空のものだけにする（URL は `example.com` などの例示用ドメイン）。
