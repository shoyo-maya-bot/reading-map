import { describe, expect, it } from "vitest";
import data from "../src/demo/articles.json";
import { demoArticles } from "../src/demo/demo";
import vectors from "../src/demo/vectors.json";
import { MODEL_KEY } from "../src/lib/embedder";
import { buildThemes } from "../src/lib/themes";
import { NOW } from "./helpers";

/**
 * 本物のモデル（multilingual-e5-small）で前もって作ったデモ用ベクトルで、島づくりを確かめる。
 * ネットワークもモデルも使わない（ベクトルは src/demo/vectors.json に保存済み）。
 */
describe("本物の埋め込みでの島づくり（デモの架空記事）", () => {
  const articles = demoArticles(NOW, vectors.vectors as Record<string, number[]>);
  const res = buildThemes(articles, [], { now: NOW });
  const themeOf = (title: string) => {
    const a = articles.find((x) => x.title.startsWith(title));
    return res.themes.find((t) => t.memberIds.includes(a?.id ?? ""));
  };

  it("すべての記事にベクトルがある", () => {
    expect(Object.keys(vectors.vectors)).toHaveLength(data.articles.length);
    expect(vectors.model).toBe(MODEL_KEY);
  });

  it("4〜10 個の島に分かれる", () => {
    expect(res.themes.length).toBeGreaterThanOrEqual(4);
    expect(res.themes.length).toBeLessThanOrEqual(10);
  });

  it("Rust の記事 6 本は 1 つの島にまとまり、名前に Rust が入る", () => {
    const rust = articles.filter((a) => a.status === "read" && a.title.startsWith("Rust"));
    expect(rust).toHaveLength(6);
    const ids = new Set(rust.map((a) => res.assignments.get(a.id)));
    expect(ids.size).toBe(1);
    expect(themeOf("Rust の所有権")?.name).toContain("Rust");
  });

  it("React の記事は 1 つの島にまとまり、名前に React が入る", () => {
    const react = articles.filter(
      (a) => a.status === "read" && /React|useReducer|useEffect|カスタムフック/.test(a.title),
    );
    const ids = new Set(react.map((a) => res.assignments.get(a.id)));
    expect(ids.size).toBe(1);
    expect(themeOf("React の useState")?.name).toContain("React");
  });

  it("React の島には「次に読む」候補（途中まで読んだ記事など）が置かれる", () => {
    const t = themeOf("React の useState");
    const cands = articles.filter((a) => a.status !== "read" && res.assignments.get(a.id) === t?.id);
    expect(cands.map((a) => a.title)).toContain("React Suspense でデータ取得の状態を整理する");
  });
});
