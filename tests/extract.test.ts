// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extractPage } from "../src/extract";

type Msg = { type: string; url: string; dwellMs: number; scrollDepth: number };
let sent: Msg[];
let reply: { stop?: boolean } | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  sent = [];
  reply = { stop: false };
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: {
      sendMessage: (m: Msg) => {
        sent.push(m);
        return Promise.resolve(reply);
      },
    },
  };
  (window as unknown as { __readingMapTracker?: boolean }).__readingMapTracker = undefined;
  document.head.innerHTML = '<title>ページ | Zenn</title><meta property="og:title" content="OG のタイトル">';
  document.body.innerHTML = `
    <nav><a href="/other/articles/nav-link">ナビゲーションの記事リンク</a></nav>
    <article><h1>見出し 1</h1><h2>見出し 2</h2><p>本文です</p>
      <a href="https://evil.example/x/y">別のサイトへのリンク文字列</a>
      <a href="/other/articles/inner">同じサイトの記事リンク</a>
      <a href="/short">短</a>
    </article>`;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("extractPage（ページから取り出す）", () => {
  it("og:title・見出し・同じサイトのリンクだけを取り出す", () => {
    const r = extractPage();
    expect(r.title).toBe("OG のタイトル");
    expect(r.headings).toEqual(["見出し 1", "見出し 2"]);
    const hosts = new Set(r.links.map((l) => new URL(l.url).hostname));
    expect(hosts).toEqual(new Set([location.hostname]));
    expect(r.links.map((l) => l.text)).toContain("同じサイトの記事リンク");
    expect(r.links.map((l) => l.text)).not.toContain("短");
  });

  it("滞在時間を 5 秒ごとに送り、拡張が stop を返したら送るのをやめる", async () => {
    extractPage();
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent.length).toBeGreaterThanOrEqual(1);
    expect(sent[0].type).toBe("rm:dwell");
    reply = { stop: true };
    await vi.advanceTimersByTimeAsync(5000);
    const count = sent.length;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(sent.length).toBe(count);
    // 止まったあとに差し込まれたら、また数え始める
    expect((window as unknown as { __readingMapTracker?: boolean }).__readingMapTracker).toBe(false);
  });

  it("拡張に送れないとき（更新・削除のあと）も止まる", async () => {
    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: { sendMessage: () => Promise.reject(new Error("Extension context invalidated")) },
    };
    extractPage();
    await vi.advanceTimersByTimeAsync(5000);
    expect((window as unknown as { __readingMapTracker?: boolean }).__readingMapTracker).toBe(false);
  });
});
