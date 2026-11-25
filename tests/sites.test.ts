import { describe, expect, it } from "vitest";
import {
  articleId,
  DEFAULT_SITES,
  isAllowed,
  isArticleLikeUrl,
  mergeSettings,
  normalizeHost,
  normalizeUrl,
  originPattern,
} from "../src/lib/sites";

describe("sites", () => {
  it("初期値は技術系の 4 サイト", () => {
    expect(DEFAULT_SITES).toEqual(["zenn.dev", "qiita.com", "developer.mozilla.org", "docs.github.com"]);
  });

  it("入力されたホスト名を整える", () => {
    expect(normalizeHost(" https://Zenn.dev/topics/react ")).toBe("zenn.dev");
    expect(normalizeHost("docs.example.com:443")).toBe("docs.example.com");
    expect(normalizeHost("localhost")).toBeNull();
    expect(normalizeHost("not a host")).toBeNull();
    expect(normalizeHost("")).toBeNull();
  });

  it("許可は https のホスト名の完全一致だけ", () => {
    expect(isAllowed("https://zenn.dev/a/articles/b", ["zenn.dev"])).toBe(true);
    expect(isAllowed("http://zenn.dev/a/articles/b", ["zenn.dev"])).toBe(false);
    expect(isAllowed("https://evil-zenn.dev/x/y", ["zenn.dev"])).toBe(false);
    expect(isAllowed("https://sub.zenn.dev/x/y", ["zenn.dev"])).toBe(false);
    expect(originPattern("zenn.dev")).toBe("https://zenn.dev/*");
  });

  it("URL の飾り（#、utm_ など、末尾の /）を外して同じ記事を同じ ID にする", () => {
    expect(normalizeUrl("https://qiita.com/u/items/abc/?utm_source=x&page=2#top")).toBe(
      "https://qiita.com/u/items/abc?page=2",
    );
    expect(articleId("https://qiita.com/u/items/abc#x")).toBe(articleId("https://qiita.com/u/items/abc/"));
  });

  it("記事らしい URL を見分ける", () => {
    expect(isArticleLikeUrl("https://zenn.dev/someone/articles/abc123")).toBe(true);
    expect(isArticleLikeUrl("https://zenn.dev/topics/react")).toBe(false);
    expect(isArticleLikeUrl("https://qiita.com/someone/items/0123abcd")).toBe(true);
    expect(isArticleLikeUrl("https://qiita.com/tags/react")).toBe(false);
    expect(isArticleLikeUrl("https://developer.mozilla.org/ja/docs/Web/API/fetch")).toBe(true);
    expect(isArticleLikeUrl("https://developer.mozilla.org/ja/")).toBe(false);
    expect(isArticleLikeUrl("https://blog.example.org/react/hooks")).toBe(true);
    expect(isArticleLikeUrl("https://blog.example.org/tags/react")).toBe(false);
    expect(isArticleLikeUrl("https://blog.example.org/about")).toBe(false);
    expect(isArticleLikeUrl("not a url")).toBe(false);
  });

  it("設定を読み込むときに、壊れた値を直す", () => {
    const s = mergeSettings({ sites: ["Zenn.dev", "zenn.dev", "bad host"], minDwellSec: -5, minScrollDepth: 9 });
    expect(s.sites).toEqual(["zenn.dev"]);
    expect(s.minDwellSec).toBe(0);
    expect(s.minScrollDepth).toBe(1);
    expect(mergeSettings(undefined).sites).toEqual(DEFAULT_SITES);
  });
});
