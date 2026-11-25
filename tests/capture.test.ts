import { describe, expect, it } from "vitest";
import {
  applyDwell,
  applyVisit,
  cleanTitle,
  type ExtractedPage,
  embeddingText,
  fromHistory,
  linksToSeen,
  seenToPrune,
} from "../src/lib/capture";
import { DEFAULT_SETTINGS } from "../src/lib/sites";
import { makeArticle, NOW } from "./helpers";

const page: ExtractedPage = {
  url: "https://zenn.dev/someone/articles/abc?utm_source=x",
  title: "型の絞り込み入門 | Zenn",
  headings: ["  型ガード  ", "", "判別可能なユニオン"],
  excerpt: "本文の\n\n冒頭",
  links: [
    { url: "https://zenn.dev/other/articles/next1", text: "次に読みたい記事のタイトル" },
    { url: "https://zenn.dev/other/articles/next1#x", text: "次に読みたい記事のタイトル" },
    { url: "https://zenn.dev/topics/typescript", text: "TypeScript のトピック一覧" },
    { url: "https://qiita.com/u/items/zzz", text: "別サイトの記事のタイトル" },
    { url: "https://zenn.dev/other/articles/short", text: "短い" },
  ],
};

describe("capture", () => {
  it("サイト名の後ろ書きをタイトルから外す", () => {
    expect(cleanTitle("記事 | Zenn")).toBe("記事");
    expect(cleanTitle("記事 - Qiita")).toBe("記事");
    expect(cleanTitle("fetch() - Web API | MDN")).toBe("fetch() - Web API");
  });

  it("開いた記事は「途中」として記録し、空の見出しは捨てる", () => {
    const a = applyVisit(undefined, page, NOW);
    expect(a).toMatchObject({
      url: "https://zenn.dev/someone/articles/abc",
      title: "型の絞り込み入門",
      headings: ["型ガード", "判別可能なユニオン"],
      excerpt: "本文の 冒頭",
      status: "skimmed",
      visits: 1,
      lastVisitAt: NOW,
    });
  });

  it("見かけただけの記事を開いたら「途中」に上げ、内容が変わったらベクトルを作り直す", () => {
    const seen = { ...makeArticle("リンクの文字"), status: "seen" as const, source: "link" as const, vector: [1] };
    const a = applyVisit(seen, page, NOW);
    expect(a?.status).toBe("skimmed");
    expect(a?.source).toBe("visit");
    expect(a?.vector).toBeUndefined();
  });

  it("読んだ記事をもう一度開いても「読んだ」のまま", () => {
    const first = applyVisit(undefined, page, NOW);
    const read = { ...first, status: "read" as const, vector: [1], vectorModel: "m" } as NonNullable<typeof first>;
    const again = applyVisit(read, page, NOW + 1000);
    expect(again?.status).toBe("read");
    expect(again?.visits).toBe(2);
    expect(again?.vector).toEqual([1]);
  });

  it("滞在時間が基準を超えるか、10 秒以上いて下まで読んだら「読んだ」", () => {
    const a = makeArticle("x", [], { status: "skimmed", dwellMs: 0, scrollDepth: 0 });
    expect(applyDwell(a, 31_000, 0, DEFAULT_SETTINGS).status).toBe("read");
    expect(applyDwell(a, 5_000, 1, DEFAULT_SETTINGS).status).toBe("skimmed");
    expect(applyDwell(a, 12_000, 0.7, DEFAULT_SETTINGS).status).toBe("read");
    // 30 分を超える 1 回の送信は 30 分として数える（放置したタブ対策）
    expect(applyDwell(a, 99 * 60_000, 0, DEFAULT_SETTINGS).dwellMs).toBe(30 * 60_000);
  });

  it("ページの中のリンクから、許可したサイトの記事らしいものだけを候補にする", () => {
    const seen = linksToSeen(page, ["zenn.dev", "qiita.com"], new Set(), NOW);
    expect(seen.map((s) => s.url)).toEqual(["https://zenn.dev/other/articles/next1", "https://qiita.com/u/items/zzz"]);
    expect(seen.every((s) => s.status === "seen")).toBe(true);
    expect(linksToSeen(page, ["zenn.dev"], new Set(), NOW)).toHaveLength(1);
  });

  it("見かけた記事が多すぎたら古いものから消す", () => {
    const list = [1, 2, 3].map((i) => makeArticle(`s${i}`, [], { status: "seen", firstSeenAt: i }));
    expect(seenToPrune(list, 2)).toEqual([list[0].id]);
  });

  it("履歴は許可したサイトの記事だけ取り込む", () => {
    expect(fromHistory({ url: "https://zenn.dev/u/articles/a", title: "記事 | Zenn" }, ["zenn.dev"])).toMatchObject({
      title: "記事",
      status: "read",
      source: "history",
    });
    expect(fromHistory({ url: "https://example.com/a/b", title: "x" }, ["zenn.dev"])).toBeNull();
    expect(fromHistory({ url: "https://zenn.dev/topics/x", title: "x" }, ["zenn.dev"])).toBeNull();
  });

  it("埋め込みに渡す文は e5 の作法どおり query: で始まる", () => {
    expect(embeddingText({ title: "T", headings: ["A", "B"], excerpt: "E" })).toBe("query: T\nA / B\nE");
  });
});
