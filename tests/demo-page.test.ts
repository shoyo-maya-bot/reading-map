import { describe, expect, it } from "vitest";
import data from "../src/demo/articles.json";
import { DEMO_SITES, demoArticles } from "../src/demo/demo";
import { demoPlatform, isReservedExampleUrl } from "../src/demo/platform";
import { PrecomputedEmbedder } from "../src/demo/precomputed";
import vectors from "../src/demo/vectors.json";
import { splitWeeks, Voyage, WEEK, WEEKS, weekEnd } from "../src/demo/voyage";
import { embeddingText } from "../src/lib/capture";
import { MemoryStore } from "../src/lib/db";
import { MODEL_DIM, MODEL_KEY } from "../src/lib/embedder";
import { embedPending, rebuild } from "../src/lib/pipeline";
import type { Discovery, Theme } from "../src/lib/types";
import { isValidVector } from "../src/lib/validate";
import { chromePlatform } from "../src/map/platform";
import { DEMO_CSP, findDisallowedUrls } from "../vite.demo.config";
import { NOW } from "./helpers";

/**
 * お試しページ（src/demo/）の部品。ブラウザもモデルも使わずに確かめる。
 * ページを本物のブラウザで開く確認は scripts/demo-e2e.mjs（npm run e2e:demo）。
 */

const vecs = vectors.vectors as Record<string, number[]>;
const pathOf = (url: string) => url.replace(/^https:\/\//, "");

describe("お試しページの架空データ（src/demo/articles.json・vectors.json）", () => {
  const items = data.articles;

  it("架空の記事が 30〜60 本あり、URL は重ならない", () => {
    expect(items.length).toBeGreaterThanOrEqual(30);
    expect(items.length).toBeLessThanOrEqual(60);
    expect(new Set(items.map((a) => a.path)).size).toBe(items.length);
  });

  it("URL はすべて例示用に予約されたドメインで、記録するサイトにも実在のドメインがない", () => {
    for (const a of items) expect(isReservedExampleUrl(`https://${a.path}`), a.path).toBe(true);
    for (const site of DEMO_SITES) expect(isReservedExampleUrl(`https://${site}/`), site).toBe(true);
    for (const a of items) expect(DEMO_SITES).toContain(a.path.split("/")[0]);
  });

  it("記事の形がそろっている（状態・日付・タイトル・見出し・要約）", () => {
    for (const a of items) {
      expect(["read", "skimmed", "seen"]).toContain(a.status);
      expect(Number.isInteger(a.daysAgo) && a.daysAgo >= 0 && a.daysAgo < WEEKS * 7).toBe(true);
      expect(a.title.trim().length).toBeGreaterThan(0);
      expect(a.headings.every((x) => typeof x === "string" && x.trim().length > 0)).toBe(true);
      // 開いた記事には見出しと要約がある（見かけただけのリンク seen はタイトルだけ）
      if (a.status !== "seen") {
        expect(a.headings.length).toBeGreaterThan(0);
        expect(a.summary.trim().length).toBeGreaterThan(0);
      }
      // 本文などに別のサイトの URL を入れない
      expect(`${a.title}${a.headings.join("")}${a.summary}`).not.toMatch(/https?:\/\//);
    }
    // 「次に読む」候補になる、まだ読んでいない記事もある
    expect(items.filter((a) => a.status !== "read").length).toBeGreaterThan(0);
  });

  it("すべての記事に、本物のモデルの形（384 次元・正規化済み）のベクトルがある", () => {
    expect(vectors.model).toBe(MODEL_KEY);
    expect(Object.keys(vecs).sort()).toEqual(items.map((a) => a.path).sort());
    for (const [path, v] of Object.entries(vecs)) {
      expect(v, path).toHaveLength(MODEL_DIM);
      expect(isValidVector(v, MODEL_KEY), path).toBe(true);
      const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
      expect(Math.abs(norm - 1), path).toBeLessThan(0.01);
    }
  });
});

describe("PrecomputedEmbedder（モデルの代わりに、前もって作ったベクトルを引く）", () => {
  const articles = demoArticles(NOW);
  const embedder = PrecomputedEmbedder.fromArticles(articles, vecs, (a) => pathOf(a.url));

  it("拡張と同じ embeddingText の文から、その記事のベクトルを返す", async () => {
    expect(embedder.model).toBe(MODEL_KEY);
    expect(embedder.size).toBe(articles.length);
    const [a, b] = articles;
    const out = await embedder.embed([embeddingText(a), embeddingText(b)]);
    expect(out[0]).toEqual(vecs[pathOf(a.url)]);
    expect(out[1]).toEqual(vecs[pathOf(b.url)]);
  });

  it("返したベクトルを書き換えても、表は変わらない", async () => {
    const text = embeddingText(articles[0]);
    const [v] = await embedder.embed([text]);
    v[0] = 99;
    expect((await embedder.embed([text]))[0][0]).not.toBe(99);
  });

  it("用意していない記事は、ほかの方法で埋め込まずにエラーにする", async () => {
    await expect(embedder.embed(["query: お試し版にない記事"])).rejects.toThrow(/用意していない/);
  });

  it("拡張と同じ embedPending で、全記事に本物のモデルのベクトルが入る", async () => {
    const store = new MemoryStore();
    await store.putArticles(articles);
    expect(await embedPending(store, embedder)).toBe(articles.length);
    for (const a of await store.allArticles()) {
      expect(a.vectorModel).toBe(MODEL_KEY);
      expect(a.vector).toEqual(vecs[pathOf(a.url)]);
    }
  });
});

describe("お試しページの Platform（chrome.* の差し替え）", () => {
  it("chrome.* なしで動き、サイトの許可・履歴は使えないと答える", async () => {
    expect(typeof (globalThis as { chrome?: unknown }).chrome).toBe("undefined");
    const p = demoPlatform("https://user.github.io/reading-map/");
    expect(p.isExtension).toBe(false);
    expect(await p.hasSitePermission("notes.example.com")).toBe(false);
    expect(await p.requestSites(["notes.example.com"])).toBe(false);
    expect(await p.requestHistory()).toBe(false);
    expect(await p.searchHistory(90)).toEqual([]);
    await expect(p.removeSite("notes.example.com")).resolves.toBeUndefined();
    await expect(p.releaseHistory()).resolves.toBeUndefined();
    // 公開先のパスの下で、相対パスとして解決する
    expect(p.assetUrl("icons/icon.svg")).toBe("https://user.github.io/reading-map/icons/icon.svg");
  });

  it("拡張用の chromePlatform も、拡張の外では許可を求めない", async () => {
    const p = chromePlatform();
    expect(p.isExtension).toBe(false);
    expect(await p.hasSitePermission("zenn.dev")).toBe(false);
    expect(await p.requestSites(["zenn.dev"])).toBe(false);
    expect(await p.requestHistory()).toBe(false);
  });

  it("例示用のドメインだけを架空の記事として扱う", () => {
    for (const ok of [
      "https://example.com/",
      "https://notes.example.com/a",
      "https://blog.example.org/b",
      "https://docs.example.net/c",
      "https://site.test/",
      "https://foo.example/",
    ])
      expect(isReservedExampleUrl(ok), ok).toBe(true);
    for (const ng of [
      "https://zenn.dev/",
      "https://example.com.evil.org/",
      "https://notexample.com/",
      "https://github.com/",
      "not a url",
    ])
      expect(isReservedExampleUrl(ng), ng).toBe(false);
  });
});

describe("お試しの航海（1 週ずつ記事を足して島を作り直す）", () => {
  it("週の区切り: 第 8 週の終わりがいま、1 週は 7 日", () => {
    expect(weekEnd(NOW, WEEKS)).toBe(NOW);
    expect(weekEnd(NOW, 3) - weekEnd(NOW, 2)).toBe(WEEK);
  });

  it("すべての記事が 8 週のどこかに入り、どの週にも読んだ記事がある", () => {
    const weeks = splitWeeks(demoArticles(NOW), NOW);
    expect(weeks).toHaveLength(WEEKS);
    expect(weeks.flat()).toHaveLength(data.articles.length);
    weeks.forEach((list, i) => {
      expect(list.filter((a) => a.status === "read").length, `第 ${i + 1} 週`).toBeGreaterThan(0);
      for (const a of list) {
        const t = a.lastVisitAt ?? a.firstSeenAt;
        expect(t).toBeGreaterThan(weekEnd(NOW, i));
        expect(t).toBeLessThanOrEqual(weekEnd(NOW, i + 1));
      }
    });
  });

  /** 画面と同じ流れ（記事を足す → embedPending → rebuild）で 1 週ずつ進める */
  async function sailWeekByWeek() {
    const store = new MemoryStore();
    const articles = demoArticles(NOW);
    const embedder = PrecomputedEmbedder.fromArticles(articles, vecs, (a) => pathOf(a.url));
    const voyage = new Voyage(store, articles, NOW, DEMO_SITES);
    await voyage.reset();
    const log: { week: number; themes: Theme[]; discoveries: Discovery[] }[] = [];
    while (!voyage.done) {
      const added = await voyage.addNextWeek();
      expect(added.every((a) => a.vector === undefined)).toBe(true);
      await embedPending(store, embedder);
      const res = await rebuild(store, { now: voyage.clock(), model: embedder.model });
      log.push({ week: voyage.week, themes: res.themes, discoveries: res.discoveries });
    }
    return { store, embedder, log };
  }

  it("第 1 週で最初の島が見つかり、途中でも新大陸が見つかり、最後の週に Rust の島が見つかる", async () => {
    const { log } = await sailWeekByWeek();
    expect(log).toHaveLength(WEEKS);
    expect(log[0].themes.length).toBeGreaterThan(0);
    expect(log[0].discoveries.some((d) => d.kind === "new-theme")).toBe(true);
    const newOnes = log.flatMap((l) => l.discoveries.filter((d) => d.kind === "new-theme"));
    expect(newOnes.length).toBeGreaterThanOrEqual(3);
    expect(log.some((l) => l.discoveries.some((d) => d.kind === "level-up"))).toBe(true);
    const last = log[WEEKS - 1];
    expect(last.discoveries.some((d) => d.kind === "new-theme" && d.themeName.includes("Rust"))).toBe(true);
    // 島は育つ（最後の週は最初の週より島も記事も多い）
    const total = (ts: Theme[]) => ts.reduce((s, t) => s + t.memberIds.length, 0);
    expect(total(last.themes)).toBeGreaterThan(total(log[0].themes));
  });

  it("画面を出さずに最後まで進めた地図（最初の表示）は、1 週ずつ進めた地図と同じ", async () => {
    const { log } = await sailWeekByWeek();
    const store = new MemoryStore();
    const articles = demoArticles(NOW);
    const embedder = PrecomputedEmbedder.fromArticles(articles, vecs, (a) => pathOf(a.url));
    const voyage = new Voyage(store, articles, NOW, DEMO_SITES);
    await voyage.reset();
    await voyage.sailTo(WEEKS, embedder);
    expect(voyage.done).toBe(true);
    const themes = (await store.getMeta<Theme[]>("themes")) ?? [];
    const names = (ts: Theme[]) => ts.map((t) => `${t.name}:${t.memberIds.length}`).sort();
    expect(names(themes)).toEqual(names(log[WEEKS - 1].themes));
    // 途中の週の知らせは捨て、最後の週の分だけが残る
    const queue = (await store.getMeta<Discovery[]>("discoveries")) ?? [];
    expect(queue.every((d) => d.at === NOW)).toBe(true);
  });

  it("最初に戻すと記録が空になり、設定には架空のサイトだけが入る", async () => {
    const { store } = await sailWeekByWeek();
    const voyage = new Voyage(store, demoArticles(NOW), NOW, DEMO_SITES);
    await voyage.reset();
    expect(voyage.week).toBe(0);
    expect(await store.allArticles()).toEqual([]);
    expect(await store.getMeta("themes")).toBeUndefined();
    expect((await store.getMeta<{ sites: string[] }>("settings"))?.sites).toEqual(DEMO_SITES);
  });
});

describe("お試しページのビルドの検査（vite.demo.config.ts）", () => {
  it("許可した URL（リポジトリ・例示用ドメイン・SVG の名前空間・サイト内検索のリンク）だけを通す", () => {
    const ok = [
      "https://github.com/shoyo-maya-bot/reading-map",
      "https://notes.example.com/articles/x",
      "http://www.w3.org/2000/svg",
      "https://zenn.dev/search?q=${n}",
      "https://${n.path}",
    ];
    expect(findDisallowedUrls(ok.map((u) => `"${u}"`).join(";"))).toEqual([]);
    const ng = [
      "https://huggingface.co/Xenova/model",
      "https://cdn.example-cdn.net/lib.js",
      "https://github.com/someone/else",
      "https://zenn.dev/api/articles",
      "http://example.com.evil.org/",
    ];
    expect(findDisallowedUrls(ng.map((u) => `"${u}"`).join(";"))).toEqual(ng);
  });
});

describe("お試しページの CSP（vite.demo.config.ts）", () => {
  it("外部への通信・外部のスクリプトを止める", () => {
    expect(DEMO_CSP).toContain("default-src 'none'");
    expect(DEMO_CSP).toContain("connect-src 'none'");
    expect(DEMO_CSP).toContain("script-src 'self'");
    expect(DEMO_CSP).not.toMatch(/https?:|\*|'unsafe-eval'|'wasm-unsafe-eval'/);
  });
});
