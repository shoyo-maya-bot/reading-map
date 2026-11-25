// 拡張を本物の Chrome に読み込み、記録 → 埋め込み（本物のモデル）→ 島ができるまでを通しで確かめる。
// ネットワークは使わない: 記事ページは Playwright が架空の HTML を返し、モデルは public/models/ の同梱分を使う。
// 使い方: npm run fetch-model && npm run build && CHROME_PATH=/path/to/chrome-for-testing node scripts/e2e.mjs
//   E2E_REMOTE_MODEL=1 を付けると、同梱モデルなしで Hugging Face から取得する経路を確かめる
//   （HTTPS_PROXY が設定されていれば Chrome もそのプロキシを使う）。
import { cp, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("../", import.meta.url));
const HOST = "notes.example.com";
const REMOTE = Boolean(process.env.E2E_REMOTE_MODEL);
const bundled = await stat(join(root, "dist/models/Xenova/multilingual-e5-small/onnx/model_quantized.onnx")).then(
  () => true,
  () => false,
);
if (!REMOTE && !bundled) {
  throw new Error("dist にモデルが入っていません。npm run fetch-model のあとに npm run build してください。");
}

// テスト用の拡張: 架空のサイトの読み取りを最初から許可しておく（本物は利用者がボタンで許可する）
const work = await mkdtemp(join(tmpdir(), "reading-map-e2e-"));
const ext = join(work, "ext");
await cp(join(root, "dist"), ext, {
  recursive: true,
  filter: (src) => !(REMOTE && src.includes(`${join("dist", "models")}`)),
});
const manifest = JSON.parse(await readFile(join(ext, "manifest.json"), "utf8"));
manifest.host_permissions = [`https://${HOST}/*`];
await writeFile(join(ext, "manifest.json"), JSON.stringify(manifest));

const articles = [
  ["react-state", "React の状態管理を整理する", ["useState と useReducer", "状態の持ち上げ", "React Context"]],
  ["react-hooks", "React のカスタムフックで状態を共有する", ["カスタムフック", "状態とロジック", "React のテスト"]],
  ["rust-borrow", "Rust の所有権と借用", ["所有権", "借用チェッカー", "ライフタイム"]],
  ["rust-error", "Rust の Result でエラー処理", ["Result 型", "? 演算子", "独自のエラー型"]],
];
const pageHtml = (slug, title, headings) => `<!doctype html><html lang="ja"><head><meta charset="utf-8">
<title>${title} | Example Notes</title><meta property="og:title" content="${title}"></head>
<body><main><article><h1>${title}</h1>
${headings.map((h) => `<h2>${h}</h2><p>${title}について、${h}の考え方を例で説明します。</p>`).join("\n")}
<p style="height:2000px">本文の続き</p></article>
<aside>${articles
  .filter((a) => a[0] !== slug)
  .map((a) => `<a href="/demo/articles/${a[0]}-more">${a[1]}をもっと詳しく</a>`)
  .join(" ")}</aside></main></body></html>`;

const context = await chromium.launchPersistentContext(join(work, "profile"), {
  executablePath: process.env.CHROME_PATH,
  headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  proxy: REMOTE && process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined,
});
console.log(REMOTE ? "model: Hugging Face から取得" : "model: 拡張に同梱");
const fail = (msg) => {
  throw new Error(msg);
};
try {
  await context.route(`https://${HOST}/**`, (route) => {
    const slug = new URL(route.request().url()).pathname.split("/").pop();
    const a = articles.find((x) => x[0] === slug) ?? [slug, `${slug} の記事`, ["見出し"]];
    return route.fulfill({ contentType: "text/html; charset=utf-8", body: pageHtml(...a) });
  });
  let [worker] = context.serviceWorkers();
  worker ??= await context.waitForEvent("serviceworker");
  const id = new URL(worker.url()).host;
  for (const p of context.pages()) if (p.url().includes("welcome")) await p.close();

  // 設定: 架空のサイトを記録対象にし、1 秒いたら「読んだ」にする
  const mapPage = await context.newPage();
  const errors = [];
  mapPage.on("pageerror", (e) => errors.push(String(e)));
  await mapPage.goto(`chrome-extension://${id}/map.html`);
  await mapPage.evaluate(async (host) => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open("reading-map", 1);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    await new Promise((res, rej) => {
      const tx = db.transaction("meta", "readwrite");
      tx.objectStore("meta").put(
        { enabled: true, sites: [host], minDwellSec: 1, minScrollDepth: 0.6, collectLinks: true },
        "settings",
      );
      tx.oncomplete = res;
      tx.onerror = () => rej(tx.error);
    });
  }, HOST);

  // 記事を順に開く（次のページへ移るときに、前のページの滞在時間が送られる）
  const tab = await context.newPage();
  for (const [slug] of articles) {
    await tab.goto(`https://${HOST}/demo/articles/${slug}`);
    await tab.waitForTimeout(6000);
    await tab.mouse.wheel(0, 3000);
    await tab.waitForTimeout(300);
  }
  await tab.goto("about:blank");
  await tab.waitForTimeout(1500);

  const stored = await mapPage.evaluate(async () => {
    const db = await new Promise((res) => {
      const r = indexedDB.open("reading-map", 1);
      r.onsuccess = () => res(r.result);
    });
    return new Promise((res) => {
      const r = db.transaction("articles").objectStore("articles").getAll();
      r.onsuccess = () => res(r.result.map((a) => ({ title: a.title, status: a.status, headings: a.headings.length })));
    });
  });
  console.log("stored:", stored);
  const read = stored.filter((a) => a.status === "read");
  if (read.length < 4) fail(`読んだ記事が 4 本記録されていません（${read.length} 本）`);
  if (!stored.some((a) => a.status === "seen")) fail("ページ内のリンクが候補として記録されていません");

  // 学習マップを開き直すと、同梱モデルで埋め込み → 島ができる
  await mapPage.reload();
  await mapPage.waitForFunction(
    () => /地図に加えました/.test(document.getElementById("status")?.textContent ?? ""),
    null,
    { timeout: 180_000 },
  );
  const islands = await mapPage.locator(".island").count();
  const names = await mapPage.locator(".island-name").allTextContents();
  console.log("islands:", islands, names);
  if (islands < 2) fail(`島が 2 つ以上できていません（${islands}）`);
  await mapPage.screenshot({ path: join(work, "e2e.png") });
  if (errors.length > 0) fail(`ページでエラー:\n${errors.join("\n")}`);
  console.log("e2e ok");
} finally {
  await context.close();
  await rm(work, { recursive: true, force: true });
}
