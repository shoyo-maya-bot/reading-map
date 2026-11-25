import { loadSettings, loadThemes, type Store } from "./db";
import { articleId, hostOf, mergeSettings, normalizeUrl } from "./sites";
import type { Article, ArticleStatus, ExportData } from "./types";
import { isFiniteNumber, isValidVector, LIMITS } from "./validate";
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

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.slice(0, max) : "";
}
function time(v: unknown): number | undefined {
  return isFiniteNumber(v) && v >= 0 && v < 8.64e15 ? v : undefined;
}
function clampNum(v: unknown, min: number, max: number): number {
  return isFiniteNumber(v) ? Math.min(max, Math.max(min, v)) : min;
}

/**
 * 読み込んだ JSON を確かめる。形が違えば日本語の理由つきで例外。
 * - 大きさと件数に上限がある（LIMITS）
 * - 記事の ID は URL から作り直す（ファイルの id は使わない）
 * - 数値は有限の数だけを使い、ベクトルは次元と中身を検査して、だめなら捨てる（あとで作り直す）
 * - 島（themes）は読み込まない。読み込んだ記事から作り直す
 */
export function parseImport(text: string): ExportData {
  if (text.length > LIMITS.fileBytes) throw new Error("ファイルが大きすぎます（50MB まで）。");
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("JSON として読めませんでした。");
  }
  if (!raw || typeof raw !== "object") throw new Error("中身が空か、形が違います。");
  const o = raw as Record<string, unknown>;
  if (o.format !== "reading-map") throw new Error("reading-map のエクスポートファイルではありません。");
  if (o.version !== 1) throw new Error(`対応していない版です（version: ${String(o.version).slice(0, 20)}）。`);
  if (!Array.isArray(o.articles)) throw new Error("articles がありません。");
  if (o.articles.length > LIMITS.articles) {
    throw new Error(`記事が多すぎます（${LIMITS.articles.toLocaleString()} 件まで）。`);
  }
  const byId = new Map<string, Article>();
  for (const [i, item] of o.articles.entries()) {
    const a = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    if (typeof a.url !== "string" || typeof a.title !== "string" || a.title.trim() === "") {
      throw new Error(`${i + 1} 件目の記事に url・title がありません。`);
    }
    if (a.url.length > LIMITS.urlLength) throw new Error(`${i + 1} 件目の URL が長すぎます。`);
    const host = hostOf(a.url);
    if (!host) throw new Error(`${i + 1} 件目の URL は https ではありません。`);
    const url = normalizeUrl(a.url);
    const vectorModel = typeof a.vectorModel === "string" ? a.vectorModel.slice(0, LIMITS.modelName) : undefined;
    const vector = isValidVector(a.vector, vectorModel) ? [...a.vector] : undefined;
    const firstSeenAt = time(a.firstSeenAt) ?? Date.now();
    byId.set(articleId(url), {
      id: articleId(url),
      url,
      host,
      title: str(a.title, LIMITS.title),
      headings: Array.isArray(a.headings)
        ? a.headings
            .filter((h): h is string => typeof h === "string")
            .map((h) => h.slice(0, LIMITS.headingLength))
            .slice(0, LIMITS.headings)
        : [],
      excerpt: str(a.excerpt, LIMITS.excerpt),
      status: STATUSES.includes(a.status as ArticleStatus) ? (a.status as ArticleStatus) : "read",
      source: "import",
      firstSeenAt,
      lastVisitAt: time(a.lastVisitAt),
      dwellMs: clampNum(a.dwellMs, 0, 1e10),
      scrollDepth: clampNum(a.scrollDepth, 0, 1),
      visits: Math.round(clampNum(a.visits, 0, 1e6)),
      vector,
      vectorModel: vector ? vectorModel : undefined,
    });
  }
  return {
    format: "reading-map",
    version: 1,
    exportedAt: str(o.exportedAt, 40),
    settings: mergeSettings(o.settings && typeof o.settings === "object" ? (o.settings as never) : undefined),
    articles: [...byId.values()],
    themes: [],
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
