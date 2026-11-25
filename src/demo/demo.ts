import { MemoryStore } from "../lib/db";
import { HashEmbedder, MODEL_KEY } from "../lib/embedder";
import { embedPending, rebuild } from "../lib/pipeline";
import { articleId, mergeSettings } from "../lib/sites";
import type { Article } from "../lib/types";
import data from "./articles.json";

const DAY = 24 * 60 * 60 * 1000;

interface DemoItem {
  path: string;
  daysAgo: number;
  status: Article["status"];
  title: string;
  headings: string[];
  summary: string;
}

export const DEMO_SITES = data.sites;

export function demoArticles(now: number, vectors?: Record<string, number[]>): Article[] {
  return (data.articles as DemoItem[]).map((d) => {
    const url = `https://${d.path}`;
    const at = now - d.daysAgo * DAY - 3 * 60 * 60 * 1000;
    const read = d.status === "read";
    const a: Article = {
      id: articleId(url),
      url,
      host: d.path.split("/")[0],
      title: d.title,
      headings: d.headings,
      excerpt: d.summary,
      status: d.status,
      source: "demo",
      firstSeenAt: at,
      lastVisitAt: d.status === "seen" ? undefined : at,
      dwellMs: read ? 180_000 : d.status === "skimmed" ? 12_000 : 0,
      scrollDepth: read ? 0.9 : d.status === "skimmed" ? 0.3 : 0,
      visits: d.status === "seen" ? 0 : 1,
    };
    const v = vectors?.[d.path];
    if (v) {
      a.vector = v;
      a.vectorModel = MODEL_KEY;
    }
    return a;
  });
}

/**
 * デモ用のデータを、端末のデータとは別のメモリ上の置き場所に作る。
 * src/demo/vectors.json（本物のモデルで作ったベクトル）があればそれを使い、なければ語のハッシュで代用する。
 * 「新大陸発見」を見せるため、1 週間前までの記事で一度地図を作り、そのあと全部で作り直す。
 */
export async function loadDemo(now = Date.now()): Promise<MemoryStore> {
  const store = new MemoryStore();
  const files = import.meta.glob<{ vectors: Record<string, number[]> }>("./vectors.json");
  const loader = files["./vectors.json"];
  const vectors = loader ? (await loader()).vectors : undefined;
  const all = demoArticles(now, vectors);
  await store.setMeta("settings", mergeSettings({ sites: DEMO_SITES }));
  const cutoff = now - 7 * DAY;
  await store.putArticles(all.filter((a) => (a.lastVisitAt ?? a.firstSeenAt) < cutoff));
  const hash = new HashEmbedder();
  const model = vectors ? MODEL_KEY : hash.model;
  if (!vectors) await embedPending(store, hash);
  await rebuild(store, { now: cutoff, model });
  await store.putArticles(all.filter((a) => (a.lastVisitAt ?? a.firstSeenAt) >= cutoff));
  if (!vectors) await embedPending(store, hash);
  await rebuild(store, { now, model });
  // 最初の地図作りで出た知らせは見せない（いま見つかった新大陸だけを見せる）
  const queue = (await store.getMeta<{ at: number }[]>("discoveries")) ?? [];
  await store.setMeta(
    "discoveries",
    queue.filter((d) => d.at === now),
  );
  return store;
}
