// お試しページ（dist-demo/）を本物のブラウザで開いて確かめる。--screenshot を付けると docs/ に画像も撮る。
// 使い方: npm run build:demo && CHROME_PATH=/path/to/chrome npm run e2e:demo
//   CHROME_PATH には Chrome・Chrome for Testing・Chromium のどれかを指定する（普通のページを開くだけなので通常版の Chrome でもよい）。
// 確かめること:
//   - GitHub Pages と同じく /reading-map/ の下で開いて、エラーも CSP の違反も出ない
//   - 自分のサーバー以外への通信が 1 つもない
//   - お試し版の帯とリポジトリへのリンクがある・島が描かれる
//   - 「最初から航海する」→ 1 週ずつ進めると、新大陸発見の演出が出て、最後は最初と同じ地図に戻る
//   - 架空の記事のリンクは開かずに知らせる・設定の画面が開く・幅 390px で横にはみ出さない
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("../", import.meta.url));
const site = join(root, "dist-demo");
const docs = join(root, "docs");
const SHOT = process.argv.includes("--screenshot");
const BASE = "/reading-map/";
// 画面の日付を固定する（2026-11-20 12:00 JST。docs/ のほかの画像と同じ）
const NOW = Date.UTC(2026, 10, 20, 3, 0, 0);

if (!process.env.CHROME_PATH) {
  console.error("CHROME_PATH に Chrome か Chromium の実行ファイルの場所を指定してください（.env.example を参照）");
  process.exit(1);
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
};

// GitHub Pages と同じく、パスの下（/reading-map/）に置いて配る
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname);
  if (!path.startsWith(BASE)) {
    res.writeHead(404).end();
    return;
  }
  let file = normalize(join(site, path.slice(BASE.length)));
  if (!file.startsWith(site + sep) && file !== site) {
    res.writeHead(403).end();
    return;
  }
  try {
    if ((await stat(file)).isDirectory()) file = join(file, "index.html");
    await stat(file);
  } catch {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;
const url = `${origin}${BASE}?now=${NOW}`;

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
const failures = [];
const check = (ok, message) => {
  if (!ok) failures.push(message);
  console.log(`${ok ? "ok  " : "NG  "} ${message}`);
};

/** エラー・CSP の違反・外への通信を集める */
function watch(page) {
  const log = { errors: [], outside: [] };
  page.on("pageerror", (e) => log.errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && log.errors.push(m.text()));
  page.on("request", (r) => {
    const u = r.url();
    if (!u.startsWith(origin) && !u.startsWith("data:") && !u.startsWith("blob:")) log.outside.push(u);
  });
  return log;
}

/** 航海の操作のあと、ボタンが押せるようになるか、新大陸発見の演出が出るまで待つ */
async function settle(page) {
  await page.waitForFunction(
    () => document.querySelector("dialog.discovery[open]") || document.querySelector(".voyage button:not([disabled])"),
    null,
    { timeout: 15_000 },
  );
  return (await page.locator("dialog.discovery[open]").count()) > 0;
}

/** 方位記号の「N」と円に重なっている島の名前・本数の文字 */
const compassOverlaps = (page) =>
  page.evaluate(() => {
    const boxes = [...document.querySelectorAll(".chart .compass circle, .chart .compass-n")].map((el) =>
      el.getBoundingClientRect(),
    );
    const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    return [...document.querySelectorAll(".chart .island-name, .chart .island-meta")]
      .filter((t) => boxes.some((c) => hit(t.getBoundingClientRect(), c)))
      .map((t) => t.textContent);
  });

/** SVG の文字の、画面の上での大きさ（px）のうち、いちばん小さいもの */
const smallestText = (page, selector) =>
  page.evaluate((sel) => {
    let min = Number.POSITIVE_INFINITY;
    for (const t of document.querySelectorAll(sel)) {
      const svg = t.ownerSVGElement;
      const vb = svg?.viewBox.baseVal;
      if (!svg || !vb?.width) continue;
      const px = Number.parseFloat(getComputedStyle(t).fontSize) * (svg.getBoundingClientRect().width / vb.width);
      min = Math.min(min, px);
    }
    return Math.round(min * 10) / 10;
  }, selector);

try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 940 },
    deviceScaleFactor: 1,
    locale: "ja-JP",
    timezoneId: "Asia/Tokyo",
    colorScheme: "light",
  });
  const page = await context.newPage();
  const log = watch(page);
  await page.goto(url);
  await page.locator(".chart .island").first().waitFor({ timeout: 15_000 });

  // 1) 開いたところ
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
  check(Boolean(csp?.includes("connect-src 'none'")), "CSP があり、外への通信を止めている");
  const band = page.locator(".trial");
  check(await band.isVisible(), "いちばん上に「お試し版」の帯がある");
  check(((await band.textContent()) ?? "").includes("架空"), "帯に「データは架空」と書いてある");
  check(
    (await band.locator("a").getAttribute("href")) === "https://github.com/shoyo-maya-bot/reading-map",
    "帯にリポジトリへのリンクがある",
  );
  const linkBox = await band.locator("a").boundingBox();
  check((linkBox?.height ?? 0) >= 24, `帯のリンクは押せる高さが 24px 以上（${linkBox?.height}px）`);
  const islands = await page.locator(".chart .island").count();
  check(islands >= 4, `島が描かれる（${islands} つ）`);
  const firstNames = await page.locator(".chart .island-name").allTextContents();
  check(
    firstNames.some((n) => n.includes("Rust")),
    "Rust の島がある（最後の週に見つかる島）",
  );
  check((await page.locator(".panel .theme-name").count()) === 1, "いちばん大きい島が選ばれ、詳細が出る");
  if (SHOT) {
    await page.locator(".legend .chip", { hasText: "React" }).first().click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(docs, "demo.png") });
  }

  // 2) 最初から航海する → 1 週ずつ進める
  await page.getByRole("button", { name: "最初から航海する" }).click();
  let discoveries = 0;
  let shotDiscovery = false;
  for (let week = 1; week <= 8; week++) {
    if (await settle(page)) {
      discoveries++;
      const name = await page.locator("dialog.discovery .disc-name").textContent();
      console.log(`     第 ${week} 週: 新大陸発見「${name}」`);
      if (SHOT && !shotDiscovery && week >= 2) {
        await page.waitForTimeout(2600);
        await page.screenshot({ path: join(docs, "demo-discovery.png") });
        shotDiscovery = true;
      }
      await page.locator("dialog.discovery").getByRole("button", { name: "閉じる" }).click();
      await page.locator(".voyage button:not([disabled])").first().waitFor({ timeout: 15_000 });
    }
    const label = await page.locator(".voyage-label").textContent();
    check(label?.startsWith(`第 ${week} 週`) ?? false, `航海が第 ${week} 週に進む（${label}）`);
    const hits = await compassOverlaps(page);
    if (hits.length > 0) check(false, `第 ${week} 週: 方位記号に島の文字が重なる（${hits.join("、")}）`);
    if (week === 1) check((await page.locator(".chart .island").count()) >= 1, "第 1 週で最初の島ができる");
    if (week < 8) await page.getByRole("button", { name: `第 ${week + 1} 週へ進む` }).click();
  }
  check(discoveries >= 3, `航海の途中で新大陸発見の演出が出る（${discoveries} 回）`);
  const lastNames = await page.locator(".chart .island-name").allTextContents();
  check(
    JSON.stringify([...lastNames].sort()) === JSON.stringify([...firstNames].sort()),
    "最後の週まで進むと、最初に開いたときと同じ島になる",
  );
  check((await page.locator(".island .flag").count()) >= 1, "最近見つけた島に旗が立つ");
  check(!failures.some((f) => f.includes("方位記号")), "どの週も、方位記号に島の名前・本数が重ならない");

  // 2b) キーボードで進める: Enter で進めても、知らせを Esc で閉じても、フォーカスは進めるボタンに残る
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute("data-action") ?? "");
  await page.getByRole("button", { name: "最初から航海する" }).focus();
  await page.keyboard.press("Enter");
  if (await settle(page)) await page.keyboard.press("Escape");
  await page.locator(".voyage button:not([disabled])").first().waitFor({ timeout: 15_000 });
  check(
    (await focused()) === "next",
    "「最初から航海する」を Enter で押したあと、フォーカスは次の週へ進むボタンにある",
  );
  let sawDialog = false;
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press("Enter");
    if (await settle(page)) {
      sawDialog = true;
      await page.keyboard.press("Escape");
    }
    await page.locator(".voyage button:not([disabled])").first().waitFor({ timeout: 15_000 });
    check((await focused()) === "next", `Enter で週を進めても、フォーカスが進めるボタンに残る（${i + 2} 週目）`);
  }
  check(sawDialog, "キーボードで進める途中で、新大陸発見の知らせを Esc で閉じた");

  // 3) 「最後の週まで進める」でも同じ地図になる（いまは途中の週なので「最初から」で戻す）
  await page.locator('.voyage [data-action="restart"]').first().click();
  if (await settle(page)) await page.locator("dialog.discovery").getByRole("button", { name: "閉じる" }).click();
  await page.getByRole("button", { name: "最後の週まで進める" }).click();
  if (await settle(page)) await page.locator("dialog.discovery").getByRole("button", { name: "島を見に行く" }).click();
  await page.locator(".voyage button:not([disabled])").first().waitFor({ timeout: 15_000 });
  const skipNames = await page.locator(".chart .island-name").allTextContents();
  check(
    JSON.stringify([...skipNames].sort()) === JSON.stringify([...firstNames].sort()),
    "「最後の週まで進める」でも同じ島になる",
  );

  // 4) 架空の記事のリンクは開かない
  const before = page.url();
  await page.locator(".panel a[href]").first().click();
  await page.locator(".toast.demo-notice").waitFor({ timeout: 5_000 });
  check(page.url() === before && page.context().pages().length === 1, "架空の記事のリンクは開かずに知らせる");

  // 5) 設定とデータ
  await page.getByRole("tab", { name: "設定とデータ" }).click();
  check(
    await page.getByText("お試し版ではモデルを読み込みません").isVisible(),
    "設定の画面に、モデルを読み込まない旨が出る",
  );
  check(
    await page.getByRole("button", { name: "履歴から取り込む" }).isDisabled(),
    "お試し版では履歴の取り込みを押せない",
  );
  const settingsText = (await page.locator("main.settings").textContent()) ?? "";
  check(
    settingsText.includes("メモリの上にだけ") &&
      !settingsText.includes("記録はこの端末のブラウザの中（IndexedDB）にだけ"),
    "設定の「データ」の説明が、お試し版の実態（メモリの上だけ）になっている",
  );
  check(
    settingsText.includes("ブラウザの許可は求めません"),
    "設定の「記録するサイト」の説明が、お試し版の実態（許可を求めない）になっている",
  );
  check(
    (await page.getByRole("switch", { name: "記録する" }).isDisabled()) &&
      (await page.locator('input[type="number"]').isDisabled()),
    "お試し版では「記録のしかた」を押せない（見た目も無効）",
  );
  check(
    (await page.locator('label.btn[aria-disabled="true"]', { hasText: "JSON から読み込む" }).count()) === 1,
    "「JSON から読み込む」は見た目も無効",
  );
  check((await page.locator("p.locked").count()) >= 3, "押せない操作に理由が添えてある");
  check(
    (await page.getByRole("button", { name: "すべて削除する" }).count()) === 0,
    "お試し版では「すべて削除する」を出さない",
  );
  // 第 1 週にしてから「開いたときの地図に戻す」を押すと、航海の表示と地図が開いたときに戻る
  await page.getByRole("tab", { name: "地図" }).click();
  await page.locator('.voyage [data-action="restart"]').first().click();
  if (await settle(page)) await page.keyboard.press("Escape");
  await page.locator(".voyage button:not([disabled])").first().waitFor({ timeout: 15_000 });
  await page.getByRole("tab", { name: "設定とデータ" }).click();
  await page.getByRole("button", { name: "開いたときの地図に戻す" }).click();
  await page.getByRole("tab", { name: "地図" }).click();
  const resetLabel = (await page.locator(".voyage-label").textContent()) ?? "";
  const resetNames = await page.locator(".chart .island-name").allTextContents();
  check(
    resetLabel.startsWith("第 8 週") &&
      JSON.stringify([...resetNames].sort()) === JSON.stringify([...firstNames].sort()),
    `「開いたときの地図に戻す」で、航海の表示と地図がそろって開いたときに戻る（${resetLabel}）`,
  );

  check(log.errors.length === 0, `エラー・CSP の違反が出ない${log.errors.length ? `:\n${log.errors.join("\n")}` : ""}`);
  check(
    log.outside.length === 0,
    `自分のサーバー以外へ通信しない${log.outside.length ? `: ${log.outside.join(", ")}` : ""}`,
  );

  // 6) スマートフォンの幅
  const phone = await context.newPage();
  const phoneLog = watch(phone);
  await phone.setViewportSize({ width: 390, height: 844 });
  await phone.goto(url);
  await phone.locator(".chart .island").first().waitFor({ timeout: 15_000 });
  await phone.waitForTimeout(300);
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(overflow <= 0, `幅 390px で横にはみ出さない（${overflow}px）`);
  const wide = await phone.evaluate(() =>
    [...document.querySelectorAll(".trial, .voyage, .chart-wrap, .panel, .log")]
      .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5)
      .map((el) => el.className),
  );
  check(wide.length === 0, `幅 390px で帯・地図・詳細がはみ出さない${wide.length ? `: ${wide.join(", ")}` : ""}`);
  const meta = await smallestText(phone, ".chart .island-meta");
  const name = await smallestText(phone, ".chart .island-name");
  const tick = await smallestText(phone, ".weekly .tick");
  check(meta >= 11.5 && name >= 13, `幅 390px で島の名前（${name}px）と本数（${meta}px）の字が小さすぎない`);
  check(tick >= 11, `幅 390px で航海日誌の目盛りの字が小さすぎない（${tick}px）`);
  const gap = await phone.evaluate(() => {
    const top = document.querySelector(".top")?.getBoundingClientRect();
    const tabs = document.querySelector(".tabs")?.getBoundingClientRect();
    return top && tabs ? Math.round(top.bottom - tabs.bottom) : 999;
  });
  check(gap <= 16, `幅 390px で見出しのタブの下に大きな空白がない（${gap}px）`);
  if (SHOT) await phone.screenshot({ path: join(docs, "demo-mobile.png") });
  check(phoneLog.errors.length === 0 && phoneLog.outside.length === 0, "幅 390px でもエラーや外への通信がない");

  await context.close();
} finally {
  await browser.close();
  server.close();
}

if (failures.length > 0) {
  console.error(`\n${failures.length} 件の確認が通りませんでした`);
  process.exit(1);
}
console.log(`\nお試しページの確認がすべて通りました${SHOT ? `（画像: ${docs}）` : ""}`);
