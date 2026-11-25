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
  // インストール直後に開く学習マップのタブは閉じる
  await new Promise((r) => setTimeout(r, 800));
  for (const p of context.pages()) if (p.url().startsWith("chrome-extension://")) await p.close();

  // 設定: 架空のサイトを記録対象にし、1 秒いたら「読んだ」にする
  const mapPage = await context.newPage();
  const errors = [];
  mapPage.on("pageerror", (e) => errors.push(String(e)));
  await mapPage.goto(`chrome-extension://${id}/map.html`);
  const putMeta = (key, value) =>
    mapPage.evaluate(
      async ([k, v]) => {
        const db = await new Promise((res, rej) => {
          const r = indexedDB.open("reading-map", 1);
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
        });
        await new Promise((res, rej) => {
          const tx = db.transaction("meta", "readwrite");
          tx.objectStore("meta").put(v, k);
          tx.oncomplete = res;
          tx.onerror = () => rej(tx.error);
        });
      },
      [key, value],
    );
  const settings = (enabled) => ({ enabled, sites: [HOST], minDwellSec: 1, minScrollDepth: 0.6, collectLinks: true });
  await putMeta("settings", settings(true));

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

  const readArticles = () =>
    mapPage.evaluate(async () => {
      const db = await new Promise((res) => {
        const r = indexedDB.open("reading-map", 1);
        r.onsuccess = () => res(r.result);
      });
      return new Promise((res) => {
        const r = db.transaction("articles").objectStore("articles").getAll();
        r.onsuccess = () =>
          res(r.result.map((a) => ({ url: a.url, title: a.title, status: a.status, headings: a.headings.length })));
      });
    });
  const stored = await readArticles();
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

  // --- プライバシーと安全の確認 ---
  // (a) 「記録する」をオフにしたあとは、開いたままのタブの滞在時間を足さない
  await tab.goto(`https://${HOST}/demo/articles/late-article`);
  await tab.waitForTimeout(2000); // ここで「途中」として記録される
  await putMeta("settings", settings(false));
  await tab.waitForTimeout(7000); // 5 秒ごとの送信が届いても「読んだ」にならないこと
  await tab.goto("about:blank");
  await tab.waitForTimeout(1000);
  const late = (await readArticles()).find((a) => a.url.endsWith("/late-article"));
  console.log("記録オフのあとの状態:", late?.status);
  if (late?.status !== "skimmed") fail(`記録をオフにしたあとも滞在が足されました（${late?.status}）`);
  await putMeta("settings", settings(true));

  // (b) 外部への通信は CSP で止まる（画像・fetch・CSS の背景）
  let leaked = 0;
  await context.route("https://attacker.example/**", (route) => {
    leaked++;
    return route.fulfill({ body: "" });
  });
  await mapPage.evaluate(async () => {
    const img = document.createElement("img");
    img.src = "https://attacker.example/img";
    document.body.append(img);
    const div = document.createElement("div");
    div.setAttribute("style", "width:10px;height:10px;background:url(https://attacker.example/css)");
    document.body.append(div);
    await fetch("https://attacker.example/fetch").catch(() => undefined);
    await new Promise((r) => setTimeout(r, 500));
  });

  // (c) 壊れた・細工された島が保存されていても、画面は開けて、島は作り直される
  await putMeta("themes", [
    {
      id: 'x"]',
      name: "x",
      terms: [],
      centroid: [1],
      memberIds: [],
      discoveredAt: 0,
      hue: "0;background:url(https://attacker.example/hue)",
    },
  ]);
  await mapPage.reload();
  await mapPage.waitForFunction(() => document.querySelectorAll(".island").length >= 2, null, { timeout: 60_000 });
  if ((await mapPage.getByRole("tab").count()) !== 2) fail("壊れた島のあとでタブが描かれていません");

  // (d) 細工した JSON を読み込んでも、画面は開けたまま・外部へ通信しない
  const crafted = join(work, "crafted.json");
  await writeFile(
    crafted,
    JSON.stringify({
      format: "reading-map",
      version: 1,
      themes: [{ id: "t", name: "t", hue: "0;background:url(https://attacker.example/import)" }],
      articles: [
        {
          id: 'x"]',
          url: `https://${HOST}/demo/articles/crafted`,
          title: "細工",
          vector: [1, 2],
          vectorModel: "Xenova/multilingual-e5-small@761b726dd34fb83930e26aab4e9ac3899aa1fa78",
          lastVisitAt: "NaN",
        },
      ],
    }),
  );
  // 島を作り直したときの「新大陸発見」が出ていたら閉じる
  await mapPage.waitForTimeout(1000);
  const dialog = mapPage.locator("dialog.discovery");
  if (await dialog.isVisible()) await dialog.getByRole("button", { name: "閉じる" }).click();
  await mapPage.getByRole("tab", { name: "設定とデータ" }).click();
  await mapPage.locator('input[type="file"]').setInputFiles(crafted);
  await mapPage.waitForFunction(
    () => /地図に加えました|読み込みました/.test(document.getElementById("status")?.textContent ?? ""),
    null,
    { timeout: 60_000 },
  );
  await mapPage.waitForTimeout(1500);
  if ((await mapPage.getByRole("tab").count()) !== 2) fail("細工した JSON のあとでタブが描かれていません");
  if ((await mapPage.locator("body").textContent()).includes("NaN")) fail("画面に NaN が出ています");
  console.log("外部への通信:", leaked);
  if (leaked > 0) fail(`外部への通信が ${leaked} 回ありました`);

  if (errors.length > 0) fail(`ページでエラー:\n${errors.join("\n")}`);
  console.log("e2e ok");
} finally {
  await context.close();
  await rm(work, { recursive: true, force: true });
}
