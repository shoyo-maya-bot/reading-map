import { describe, expect, it } from "vitest";
import { loadDemo } from "../src/demo/demo";
import { loadDiscoveries, loadThemes, MemoryStore } from "../src/lib/db";
import { embedPending, rebuild } from "../src/lib/pipeline";
import { fakeEmbedder, NOW, threeTopics } from "./helpers";

describe("pipeline（偽の埋め込みで通し）", () => {
  it("未処理の記事を埋め込み、島を作って保存し、発見の知らせを積む", async () => {
    const store = new MemoryStore();
    await store.putArticles(threeTopics());
    const progress: number[] = [];
    const n = await embedPending(store, fakeEmbedder, (done) => progress.push(done), 5);
    expect(n).toBe(12);
    expect(progress).toEqual([0, 5, 10, 12]);
    expect((await store.allArticles()).every((a) => a.vectorModel === fakeEmbedder.model)).toBe(true);
    // 2 回目は何もしない
    expect(await embedPending(store, fakeEmbedder)).toBe(0);

    const res = await rebuild(store, { now: NOW });
    expect(res.themes).toHaveLength(3);
    expect(await loadThemes(store)).toHaveLength(3);
    expect((await store.allArticles()).every((a) => a.themeId)).toBe(true);
    expect(await loadDiscoveries(store)).toHaveLength(3);
  });

  it("中身の壊れたベクトル（NaN・次元違い）は作り直す", async () => {
    const store = new MemoryStore();
    const [a, b] = threeTopics();
    await store.putArticles([
      { ...a, vector: [Number.NaN, 1], vectorModel: fakeEmbedder.model },
      { ...b, vector: (await fakeEmbedder.embed(["x"]))[0], vectorModel: fakeEmbedder.model },
    ]);
    expect(await embedPending(store, fakeEmbedder)).toBe(1);
    expect((await store.getArticle(a.id))?.vector?.every(Number.isFinite)).toBe(true);
  });

  it("デモのデータは、端末のデータとは別のメモリ上に作られ、今週の新大陸として Rust の島が見つかる", async () => {
    const store = await loadDemo(NOW);
    const themes = await loadThemes(store);
    const discoveries = await loadDiscoveries(store);
    expect(themes.length).toBeGreaterThanOrEqual(4);
    const rust = discoveries.find((d) => d.kind === "new-theme" && d.themeName.includes("Rust"));
    expect(rust).toBeDefined();
  });
});
