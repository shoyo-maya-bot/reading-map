// public/icons/icon.svg から拡張のアイコン（PNG）を作る。
// 使い方: CHROME_PATH=/path/to/chrome node scripts/icons.mjs
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const root = new URL("../", import.meta.url);
const svg = await readFile(new URL("public/icons/icon.svg", root), "utf8");
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
const page = await browser.newPage();
for (const size of [16, 48, 128]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
  );
  await page.screenshot({ path: new URL(`public/icons/icon-${size}.png`, root).pathname, omitBackground: true });
}
await browser.close();
console.log("icons written");
