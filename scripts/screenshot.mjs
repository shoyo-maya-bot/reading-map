// ビルド済みの拡張（dist/）を Chrome に読み込み、デモ画面（架空の記事）のスクリーンショットを docs/ に撮る。
// 使い方: npm run build && CHROME_PATH=/path/to/chrome npm run screenshot
//   CHROME_PATH には Chrome for Testing か Chromium を指定する（通常版の Chrome は --load-extension を受け付けない）。
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = join(root, "dist");
const docs = join(root, "docs");
// 画面の日付を固定する（2026-11-20 12:00 JST）
const NOW = Date.UTC(2026, 10, 20, 3, 0, 0);

const userDataDir = await mkdtemp(join(tmpdir(), "reading-map-shot-"));
const context = await chromium.launchPersistentContext(userDataDir, {
  executablePath: process.env.CHROME_PATH,
  headless: true,
  viewport: { width: 1440, height: 940 },
  deviceScaleFactor: 1,
  locale: "ja-JP",
  timezoneId: "Asia/Tokyo",
  colorScheme: "light",
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
});

try {
  let [worker] = context.serviceWorkers();
  worker ??= await context.waitForEvent("serviceworker", { timeout: 15_000 });
  const extensionId = new URL(worker.url()).host;
  // インストール直後に開く学習マップのタブは閉じる
  await new Promise((r) => setTimeout(r, 800));
  for (const p of context.pages()) if (p.url().startsWith("chrome-extension://")) await p.close();

  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`chrome-extension://${extensionId}/map.html?demo=1&now=${NOW}`);

  // 1) 新大陸発見の演出（アニメーションが終わるのを待つ）
  const dialog = page.locator("dialog.discovery");
  await dialog.waitFor({ state: "visible", timeout: 15_000 });
  await page.waitForTimeout(2600);
  await page.screenshot({ path: join(docs, "discovery.png") });

  // 2) 地図（React の島を選んだところ）
  await page.getByRole("button", { name: "閉じる" }).click();
  await page.locator(".legend .chip", { hasText: "React" }).first().click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(docs, "map.png"), fullPage: true });

  // 3) 未読の候補がない島では検索語を提案する（Rust の島）
  await page.locator(".legend .chip", { hasText: "Rust" }).first().click();
  await page.waitForTimeout(300);
  await page.locator(".panel").screenshot({ path: join(docs, "suggestions.png") });

  // 4) 設定とデータ
  await page.getByRole("tab", { name: "設定とデータ" }).click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(docs, "settings.png"), fullPage: true });

  // 5) スマートフォンの幅
  const phone = await context.newPage();
  await phone.setViewportSize({ width: 390, height: 844 });
  await phone.goto(`chrome-extension://${extensionId}/map.html?demo=1&now=${NOW}`);
  await phone.getByRole("button", { name: "閉じる" }).click({ timeout: 15_000 });
  await phone.waitForTimeout(300);
  await phone.screenshot({ path: join(docs, "mobile.png"), fullPage: false });
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (overflow > 0) throw new Error(`スマートフォンの幅で横にはみ出しています（${overflow}px）`);

  if (errors.length > 0) throw new Error(`ページでエラーが出ました:\n${errors.join("\n")}`);
  console.log(`screenshots written to ${docs}`);
} finally {
  await context.close();
  await rm(userDataDir, { recursive: true, force: true });
}
