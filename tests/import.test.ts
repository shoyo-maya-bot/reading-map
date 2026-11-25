import { describe, expect, it } from "vitest";
import { MODEL_DIM, MODEL_KEY } from "../src/lib/embedder";
import { parseImport } from "../src/lib/exportImport";
import { articleId } from "../src/lib/sites";
import { buildThemes } from "../src/lib/themes";
import { LIMITS } from "../src/lib/validate";
import { NOW, threeTopics, withVectors } from "./helpers";

const file = (articles: unknown[], extra: object = {}) =>
  JSON.stringify({ format: "reading-map", version: 1, articles, ...extra });
const art = (patch: object = {}) => ({ id: "x", url: "https://zenn.dev/u/articles/a", title: "記事", ...patch });

describe("JSON の読み込み（細工されたファイル）", () => {
  it("島（themes）は読み込まない。細工した色相などが入っていても無視する", () => {
    const data = parseImport(file([art()], { themes: [{ id: "t", hue: "0;background:url(//x)" }] }));
    expect(data.themes).toEqual([]);
  });

  it("記事の ID はファイルの id ではなく URL から作り直す", () => {
    const [a] = parseImport(file([art({ id: "theme-of-someone-else" })])).articles;
    expect(a.id).toBe(articleId("https://zenn.dev/u/articles/a"));
  });

  it("いまのモデルで次元が合わないベクトルや、NaN を含むベクトルは捨てる", () => {
    const short = parseImport(file([art({ vector: [1, 2, 3], vectorModel: MODEL_KEY })])).articles[0];
    expect(short.vector).toBeUndefined();
    expect(short.vectorModel).toBeUndefined();
    const ok = parseImport(file([art({ vector: new Array(MODEL_DIM).fill(0.01), vectorModel: MODEL_KEY })]))
      .articles[0];
    expect(ok.vector).toHaveLength(MODEL_DIM);
  });

  it("数として読めない日時・滞在時間は使わない（画面に NaN を出さない）", () => {
    const [a] = parseImport(
      file([art({ lastVisitAt: "x", firstSeenAt: -1, dwellMs: "lots", scrollDepth: 9, visits: Number.NaN })]),
    ).articles;
    expect(a.lastVisitAt).toBeUndefined();
    expect(Number.isFinite(a.firstSeenAt)).toBe(true);
    expect(a.dwellMs).toBe(0);
    expect(a.scrollDepth).toBe(1);
    expect(a.visits).toBe(0);
  });

  it("見出しは文字列だけ、1 件 80 字・30 件まで", () => {
    const [a] = parseImport(file([art({ headings: ["あ".repeat(200), 5, ...new Array(40).fill("h")] })])).articles;
    expect(a.headings[0]).toHaveLength(LIMITS.headingLength);
    expect(a.headings).toHaveLength(LIMITS.headings);
  });

  it("件数・URL の長さ・ファイルの大きさに上限がある", () => {
    expect(() => parseImport(file(new Array(LIMITS.articles + 1).fill(art())))).toThrow("記事が多すぎます");
    expect(() => parseImport(file([art({ url: `https://zenn.dev/${"a".repeat(3000)}` })]))).toThrow("長すぎます");
    expect(() => parseImport(" ".repeat(LIMITS.fileBytes + 1))).toThrow("大きすぎます");
  });

  it("島づくりは、指定したモデルで作った同じ次元のベクトルだけを使う", async () => {
    const articles = await withVectors(threeTopics());
    const odd = { ...articles[0], id: "a-odd-1", vector: [1, 0, 0], vectorModel: "other" };
    const res = buildThemes([...articles, odd], [], { now: NOW, model: articles[1].vectorModel });
    expect(res.themes.flatMap((t) => t.memberIds)).not.toContain("a-odd-1");
    expect(res.themes).toHaveLength(3);
  });
});
