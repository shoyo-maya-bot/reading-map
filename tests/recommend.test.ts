import { describe, expect, it } from "vitest";
import { recommend, searchSuggestions } from "../src/lib/recommend";
import type { Theme } from "../src/lib/types";
import { makeArticle } from "./helpers";

const theme: Theme = {
  id: "t1",
  name: "React・状態管理",
  terms: ["React", "状態管理", "useReducer", "Context"],
  centroid: [1, 0],
  memberIds: [],
  discoveredAt: 0,
  hue: 0,
};

describe("recommend（次に読む記事）", () => {
  it("同じ島の未読の記事を、島の中心に近い順に返す。読んだ記事と別の島の記事は出さない", () => {
    const near = makeArticle("近い", [], { status: "seen", vector: [0.95, 0.31] });
    const far = makeArticle("遠い", [], { status: "seen", vector: [0.6, 0.8] });
    const read = makeArticle("既読", [], { status: "read", vector: [1, 0] });
    const other = makeArticle("別の島", [], { status: "seen", vector: [1, 0] });
    const assign = new Map([
      [near.id, "t1"],
      [far.id, "t1"],
      [read.id, "t1"],
      [other.id, "t2"],
    ]);
    const recs = recommend(theme, [far, near, read, other], assign);
    expect(recs.map((r) => r.article.title)).toEqual(["近い", "遠い"]);
  });

  it("途中まで読んだ記事は少しだけ優先する", () => {
    const seen = makeArticle("見かけた", [], { status: "seen", vector: [0.9, 0.1] });
    const skimmed = makeArticle("途中", [], { status: "skimmed", vector: [0.89, 0.12] });
    const assign = new Map([
      [seen.id, "t1"],
      [skimmed.id, "t1"],
    ]);
    expect(recommend(theme, [seen, skimmed], assign)[0].article.title).toBe("途中");
  });
});

describe("searchSuggestions（候補がないときの検索語）", () => {
  it("テーマの語を組み合わせ、対応サイトの検索 URL を付ける", () => {
    const s = searchSuggestions(theme, ["zenn.dev", "qiita.com", "unknown.example.com"]);
    expect(s[0].query).toBe("React 状態管理");
    expect(s).toHaveLength(3);
    expect(s[0].links.map((l) => l.host)).toEqual(["zenn.dev", "qiita.com"]);
    expect(s[0].links[0].url).toBe("https://zenn.dev/search?q=React%20%E7%8A%B6%E6%85%8B%E7%AE%A1%E7%90%86");
  });
  it("語がなければ提案もない", () => {
    expect(searchSuggestions({ ...theme, terms: [] }, ["zenn.dev"])).toEqual([]);
  });
});
