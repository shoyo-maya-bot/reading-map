import { loadSettings, loadThemes, type Store } from "./db";
import { hostOf, mergeSettings } from "./sites";
import type { Article, ArticleStatus, ExportData, Theme } from "./types";
import { roundVector } from "./vector";

export async function exportData(store: Store, now = new Date()): Promise<ExportData> {
  const articles = (await store.allArticles()).map((a) => (a.vector ? { ...a, vector: roundVector(a.vector) } : a));
  const themes = (await loadThemes(store)).map((t) => ({ ...t, centroid: roundVector(t.centroid) }));
  return {
    format: "reading-map",
    version: 1,
    exportedAt: now.toISOString(),
    settings: await loadSettings(store),
    articles,
    themes,
  };
}

const STATUSES: ArticleStatus[] = ["read", "skimmed", "seen"];

/** 読み込んだ JSON を確かめる。形が違えば日本語の理由つきで例外 */
export function parseImport(text: string): ExportData {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("JSON として読めませんでした。");
  }
  if (!raw || typeof raw !== "object") throw new Error("中身が空か、形が違います。");
  const o = raw as Record<string, unknown>;
  if (o.format !== "reading-map") throw new Error("reading-map のエクスポートファイルではありません。");
  if (o.version !== 1) throw new Error(`対応していない版です（version: ${String(o.version)}）。`);
  if (!Array.isArray(o.articles)) throw new Error("articles がありません。");
  const articles: Article[] = [];
  for (const [i, item] of o.articles.entries()) {
    const a = item as Partial<Article>;
    if (typeof a.id !== "string" || typeof a.url !== "string" || typeof a.title !== "string") {
      throw new Error(`${i + 1} 件目の記事に id・url・title がありません。`);
    }
    const host = hostOf(a.url);
    if (!host) throw new Error(`${i + 1} 件目の URL は https ではありません。`);
    articles.push({
      id: a.id,
      url: a.url,
      host,
      title: a.title.slice(0, 200),
      headings: Array.isArray(a.headings) ? a.headings.map(String).slice(0, 30) : [],
      excerpt: typeof a.excerpt === "string" ? a.excerpt.slice(0, 1000) : "",
      status: STATUSES.includes(a.status as ArticleStatus) ? (a.status as ArticleStatus) : "read",
      source: "import",
      firstSeenAt: Number(a.firstSeenAt) || Date.now(),
      lastVisitAt: a.lastVisitAt === undefined ? undefined : Number(a.lastVisitAt),
      dwellMs: Number(a.dwellMs) || 0,
      scrollDepth: Number(a.scrollDepth) || 0,
      visits: Number(a.visits) || 0,
      vector: Array.isArray(a.vector) && a.vector.every((x) => typeof x === "number") ? a.vector : undefined,
      vectorModel: typeof a.vectorModel === "string" ? a.vectorModel : undefined,
    });
  }
  const themes = Array.isArray(o.themes) ? (o.themes as Theme[]).filter((t) => typeof t?.id === "string") : [];
  return {
    format: "reading-map",
    version: 1,
    exportedAt: typeof o.exportedAt === "string" ? o.exportedAt : "",
    settings: mergeSettings(o.settings as never),
    articles,
    themes,
  };
}

const RANK: Record<ArticleStatus, number> = { seen: 0, skimmed: 1, read: 2 };

/** 手元の記事と読み込んだ記事を合わせる（同じ ID は「より読んだ方」を残す） */
export function mergeArticles(current: Article[], incoming: Article[]): Article[] {
  const map = new Map(current.map((a) => [a.id, a]));
  for (const inc of incoming) {
    const cur = map.get(inc.id);
    if (!cur) {
      map.set(inc.id, inc);
      continue;
    }
    const winner = RANK[inc.status] > RANK[cur.status] ? inc : cur;
    const vecFrom = [winner, cur, inc].find((x) => x.vector);
    map.set(inc.id, {
      ...winner,
      source: cur.source,
      firstSeenAt: Math.min(cur.firstSeenAt, inc.firstSeenAt),
      lastVisitAt: Math.max(cur.lastVisitAt ?? 0, inc.lastVisitAt ?? 0) || undefined,
      dwellMs: Math.max(cur.dwellMs, inc.dwellMs),
      scrollDepth: Math.max(cur.scrollDepth, inc.scrollDepth),
      visits: Math.max(cur.visits, inc.visits),
      vector: vecFrom?.vector,
      vectorModel: vecFrom?.vectorModel,
    });
  }
  return [...map.values()];
}
