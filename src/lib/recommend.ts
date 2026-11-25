import { hashString } from "./rng";
import { searchUrl } from "./sites";
import type { Article, Theme } from "./types";
import { dot } from "./vector";

export interface Recommendation {
  article: Article;
  similarity: number;
}

/**
 * このテーマで次に読むとよさそうな記事。
 * 同じテーマに置かれた「まだ読み切っていない記事（skimmed）」と「見かけたリンク（seen）」を、
 * テーマの中心に近い順に返す。途中まで読んだ記事は少しだけ優先する。
 */
export function recommend(
  theme: Theme,
  articles: Article[],
  assignments: Map<string, string>,
  limit = 5,
): Recommendation[] {
  return articles
    .filter((a) => a.status !== "read" && a.vector && assignments.get(a.id) === theme.id)
    .map((a) => ({
      article: a,
      similarity: dot(a.vector as number[], theme.centroid) + (a.status === "skimmed" ? 0.02 : 0),
    }))
    .sort((a, b) => b.similarity - a.similarity || a.article.title.localeCompare(b.article.title))
    .slice(0, limit);
}

const NEXT_STEPS = ["設計", "テスト", "パフォーマンス", "アンチパターン", "実装例", "応用", "内部の仕組み"];

export interface SearchSuggestion {
  query: string;
  links: { host: string; url: string }[];
}

/** 候補の記事がないときに出す検索語。テーマの語を組み合わせ、次の一歩になる語を足す */
export function searchSuggestions(theme: Theme, sites: string[], limit = 3): SearchSuggestion[] {
  const t = theme.terms;
  const queries: string[] = [];
  if (t.length >= 2) queries.push(`${t[0]} ${t[1]}`);
  if (t.length >= 3) queries.push(`${t[0]} ${t[2]}`);
  if (t.length >= 1) {
    const step = NEXT_STEPS[hashString(theme.id + t[0]) % NEXT_STEPS.length];
    queries.push(`${t[0]} ${step}`);
  }
  if (t.length >= 4) queries.push(`${t[1]} ${t[3]}`);
  const unique = Array.from(new Set(queries)).slice(0, limit);
  return unique.map((query) => ({
    query,
    links: sites
      .map((host) => ({ host, url: searchUrl(host, query) }))
      .filter((x): x is { host: string; url: string } => x.url !== null),
  }));
}
