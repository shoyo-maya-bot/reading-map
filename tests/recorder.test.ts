import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore } from "../src/lib/db";
import { handleDwell, type RecorderDeps, recordable, saveCapture } from "../src/lib/recorder";
import { articleId } from "../src/lib/sites";
import type { Settings } from "../src/lib/types";
import { NOW } from "./helpers";

const URL1 = "https://zenn.dev/someone/articles/abc";
const page = {
  url: URL1,
  title: "記事のタイトル | Zenn",
  headings: ["見出し"],
  excerpt: "本文",
  links: [{ url: "https://zenn.dev/other/articles/next", text: "次に読みたい記事のタイトル" }],
};

let store: MemoryStore;
let granted: Set<string>;
let deps: RecorderDeps;

async function setSettings(patch: Partial<Settings>) {
  await store.setMeta("settings", { sites: ["zenn.dev"], minDwellSec: 30, ...patch });
}

beforeEach(async () => {
  store = new MemoryStore();
  granted = new Set(["https://zenn.dev/*"]);
  deps = { store, hasOrigin: async (o) => granted.has(o) };
  await setSettings({ enabled: true, collectLinks: true });
});

describe("recordable（記録してよいか）", () => {
  it("許可したサイトの記事で、記録がオン・Chrome の許可ありなら記録する", async () => {
    expect(await recordable(URL1, { url: URL1 }, deps)).not.toBeNull();
  });
  it("記録がオフなら記録しない", async () => {
    await setSettings({ enabled: false });
    expect(await recordable(URL1, { url: URL1 }, deps)).toBeNull();
  });
  it("シークレットウィンドウは記録しない", async () => {
    expect(await recordable(URL1, { url: URL1, incognito: true }, deps)).toBeNull();
  });
  it("Chrome の許可が取り消されていたら記録しない", async () => {
    granted.clear();
    expect(await recordable(URL1, { url: URL1 }, deps)).toBeNull();
  });
  it("設定にないサイト・http・記事でないページは記録しない", async () => {
    expect(await recordable("https://qiita.com/u/items/abc", {}, deps)).toBeNull();
    expect(await recordable("http://zenn.dev/someone/articles/abc", {}, deps)).toBeNull();
    expect(await recordable("https://zenn.dev/topics/react", {}, deps)).toBeNull();
    expect(await recordable(undefined, {}, deps)).toBeNull();
  });
});

describe("saveCapture（取り出した内容の保存）", () => {
  it("記事と、ページ内の記事リンク（候補）を保存する", async () => {
    expect(await saveCapture(page, { url: URL1 }, deps, NOW)).toBe(true);
    const all = await store.allArticles();
    expect(all.map((a) => a.status).sort()).toEqual(["seen", "skimmed"]);
  });
  it("タブの URL とページの URL のホストが違えば保存しない", async () => {
    expect(await saveCapture(page, { url: "https://qiita.com/u/items/x" }, deps, NOW)).toBe(false);
    expect(await store.allArticles()).toEqual([]);
  });
  it("形の違う結果は保存しない", async () => {
    expect(await saveCapture({ url: URL1, title: 1 }, { url: URL1 }, deps, NOW)).toBe(false);
    expect(await saveCapture(undefined, { url: URL1 }, deps, NOW)).toBe(false);
  });
  it("記録がオフなら保存しない", async () => {
    await setSettings({ enabled: false });
    expect(await saveCapture(page, { url: URL1 }, deps, NOW)).toBe(false);
  });
});

describe("handleDwell（ページから届く滞在時間）", () => {
  const msg = { type: "rm:dwell", url: URL1, dwellMs: 40_000, scrollDepth: 0.2 };
  beforeEach(async () => {
    await saveCapture(page, { url: URL1 }, deps, NOW);
  });
  const status = async () => (await store.getArticle(articleId(URL1)))?.status;

  it("基準を超えたら「読んだ」にする", async () => {
    expect(await handleDwell(msg, { url: URL1 }, deps)).toEqual({ stop: false });
    expect(await status()).toBe("read");
  });
  it("記録をオフにしたあとは足さず、ページに止めるよう返す", async () => {
    await setSettings({ enabled: false });
    expect(await handleDwell(msg, { url: URL1 }, deps)).toEqual({ stop: true });
    expect(await status()).toBe("skimmed");
  });
  it("Chrome の許可を取り消したあとは足さない", async () => {
    granted.clear();
    expect(await handleDwell(msg, { url: URL1 }, deps)).toEqual({ stop: true });
    expect(await status()).toBe("skimmed");
  });
  it("送り主のタブと URL のホストが違えば足さない", async () => {
    expect(await handleDwell(msg, { url: "https://qiita.com/u/items/x" }, deps)).toEqual({ stop: true });
    expect(await status()).toBe("skimmed");
  });
  it("シークレット・タブなし・形の違うメッセージは足さない", async () => {
    expect(await handleDwell(msg, { url: URL1, incognito: true }, deps)).toEqual({ stop: true });
    expect(await handleDwell(msg, undefined, deps)).toEqual({ stop: true });
    expect(await handleDwell({ ...msg, dwellMs: "1e9" }, { url: URL1 }, deps)).toEqual({ stop: true });
    expect(await handleDwell({ ...msg, dwellMs: Number.NaN }, { url: URL1 }, deps)).toEqual({ stop: true });
    expect(await status()).toBe("skimmed");
  });
});
