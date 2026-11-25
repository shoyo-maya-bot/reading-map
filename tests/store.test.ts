import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { IdbStore, loadSettings, MemoryStore, type Store } from "../src/lib/db";
import { exportData, mergeArticles, parseImport } from "../src/lib/exportImport";
import { DEFAULT_SITES } from "../src/lib/sites";
import { makeArticle, NOW } from "./helpers";

let dbCount = 0;
const stores: [string, () => Promise<Store>][] = [
  ["IdbStore（fake-indexeddb）", () => IdbStore.open(indexedDB, `test-${++dbCount}`)],
  ["MemoryStore", async () => new MemoryStore()],
];

describe.each(stores)("%s", (_, open) => {
  it("記事とメタ情報を保存・取得・削除できる", async () => {
    const s = await open();
    const a = makeArticle("記事 A", ["見出し"]);
    await s.putArticles([a, makeArticle("記事 B")]);
    expect(await s.getArticle(a.id)).toEqual(a);
    expect(await s.allArticles()).toHaveLength(2);
    await s.deleteArticles([a.id]);
    expect(await s.getArticle(a.id)).toBeUndefined();
    await s.setMeta("settings", { sites: ["zenn.dev"] });
    expect((await loadSettings(s)).sites).toEqual(["zenn.dev"]);
    await s.clear();
    expect(await s.allArticles()).toEqual([]);
    expect((await loadSettings(s)).sites).toEqual(DEFAULT_SITES);
  });

  it("書き出した JSON を読み込むと同じ記事に戻る", async () => {
    const s = await open();
    const a = makeArticle("記事", ["h"], { vector: [0.123456789, 1], vectorModel: "m" });
    await s.putArticles([a]);
    const json = JSON.stringify(await exportData(s, new Date(NOW)));
    const back = parseImport(json);
    expect(back.articles).toHaveLength(1);
    expect(back.articles[0]).toMatchObject({ id: a.id, title: "記事", headings: ["h"], source: "import" });
    expect(back.articles[0].vector?.[0]).toBeCloseTo(0.12346, 5);
  });
});

describe("parseImport", () => {
  it("形の違うファイルは日本語の理由つきで断る", () => {
    expect(() => parseImport("{")).toThrow("JSON として読めませんでした");
    expect(() => parseImport('{"format":"other"}')).toThrow("reading-map のエクスポートファイルではありません");
    expect(() => parseImport('{"format":"reading-map","version":2}')).toThrow("対応していない版");
    expect(() => parseImport('{"format":"reading-map","version":1,"articles":[{"id":"x"}]}')).toThrow("1 件目");
    expect(() =>
      parseImport(
        '{"format":"reading-map","version":1,"articles":[{"id":"x","url":"http://a.example/b","title":"t"}]}',
      ),
    ).toThrow("https ではありません");
  });
});

describe("mergeArticles", () => {
  it("同じ記事は「より読んだ方」を残し、滞在時間などは大きい方を取る", () => {
    const a = makeArticle("x", [], { status: "skimmed", dwellMs: 5000, visits: 1 });
    const b = { ...a, status: "read" as const, dwellMs: 1000, visits: 3, vector: [1], vectorModel: "m" };
    const [m] = mergeArticles([a], [b]);
    expect(m.status).toBe("read");
    expect(m.dwellMs).toBe(5000);
    expect(m.visits).toBe(3);
    expect(m.vector).toEqual([1]);
    expect(mergeArticles([a], [makeArticle("y")])).toHaveLength(2);
  });
});
