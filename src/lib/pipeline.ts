import { embeddingText } from "./capture";
import { loadDiscoveries, loadThemes, type Store } from "./db";
import type { Embedder } from "./embedder";
import { type BuildOptions, buildThemes } from "./themes";
import type { Article, Discovery, Theme } from "./types";
import { isValidVector } from "./validate";

/** ベクトルがまだない記事（またはモデルを変えた記事）を埋め込む */
export async function embedPending(
  store: Store,
  embedder: Embedder,
  onProgress?: (done: number, total: number) => void,
  batchSize = 8,
): Promise<number> {
  const all = await store.allArticles();
  const pending = all.filter((a) => a.vectorModel !== embedder.model || !isValidVector(a.vector, a.vectorModel));
  // 読んだ記事を先に
  pending.sort((a, b) => (a.status === "read" ? 0 : 1) - (b.status === "read" ? 0 : 1));
  let done = 0;
  onProgress?.(0, pending.length);
  for (let i = 0; i < pending.length; i += batchSize) {
    const chunk = pending.slice(i, i + batchSize);
    const vectors = await embedder.embed(chunk.map(embeddingText));
    const updated: Article[] = chunk.map((a, j) => ({ ...a, vector: vectors[j], vectorModel: embedder.model }));
    await store.putArticles(updated);
    done += chunk.length;
    onProgress?.(done, pending.length);
  }
  return pending.length;
}

export interface RebuildResult {
  themes: Theme[];
  articles: Article[];
  assignments: Map<string, string>;
  discoveries: Discovery[];
}

/** テーマを作り直して保存し、発見の知らせを積む */
export async function rebuild(store: Store, opts: BuildOptions = {}): Promise<RebuildResult> {
  const articles = await store.allArticles();
  const previous = await loadThemes(store);
  const res = buildThemes(articles, previous, opts);
  const changed: Article[] = [];
  for (const a of articles) {
    const themeId = res.assignments.get(a.id);
    if (a.themeId !== themeId) {
      a.themeId = themeId;
      changed.push(a);
    }
  }
  await store.putArticles(changed);
  await store.setMeta("themes", res.themes);
  if (res.discoveries.length > 0) {
    const queue = await loadDiscoveries(store);
    await store.setMeta("discoveries", [...queue, ...res.discoveries].slice(-50));
  }
  return { themes: res.themes, articles, assignments: res.assignments, discoveries: res.discoveries };
}
