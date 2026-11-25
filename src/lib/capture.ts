import { articleId, hostOf, isArticleLikeUrl, normalizeUrl } from "./sites";
import type { Article, Settings } from "./types";

/** ページから取り出した内容（extractPage の戻り値） */
export interface ExtractedPage {
  url: string;
  title: string;
  headings: string[];
  excerpt: string;
  links: { url: string; text: string }[];
}

const SUFFIXES = [
  /\s*[|｜]\s*Zenn$/i,
  /\s*-\s*Qiita$/i,
  /\s*[|｜]\s*MDN(?: Web Docs)?$/i,
  /\s*-\s*GitHub Docs$/i,
  /\s*[|｜-]\s*GitHub Docs$/i,
];

export function cleanTitle(title: string): string {
  let t = title.replace(/\s+/g, " ").trim();
  for (const re of SUFFIXES) t = t.replace(re, "");
  return t.slice(0, 200);
}

export function cleanText(text: string, max: number): string {
  return text.replace(/\s+/g, " ").trim().slice(0, max);
}

/** 記事を開いたときの記録。読み切ったかどうかは、あとの滞在時間で決める */
export function applyVisit(existing: Article | undefined, page: ExtractedPage, now: number): Article | null {
  const host = hostOf(page.url);
  if (!host) return null;
  const url = normalizeUrl(page.url);
  const title = cleanTitle(page.title);
  if (!title) return null;
  const headings = page.headings
    .map((h) => cleanText(h, 80))
    .filter(Boolean)
    .slice(0, 30);
  const excerpt = cleanText(page.excerpt, 1000);
  const contentChanged = !existing || existing.title !== title || existing.headings.join("\n") !== headings.join("\n");
  const base: Article = existing ?? {
    id: articleId(url),
    url,
    host,
    title,
    headings,
    excerpt,
    status: "skimmed",
    source: "visit",
    firstSeenAt: now,
    dwellMs: 0,
    scrollDepth: 0,
    visits: 0,
  };
  const next: Article = {
    ...base,
    title,
    headings,
    excerpt: excerpt || base.excerpt,
    status: base.status === "seen" ? "skimmed" : base.status,
    source: base.source === "link" ? "visit" : base.source,
    lastVisitAt: now,
    visits: base.visits + 1,
  };
  if (contentChanged) {
    delete next.vector;
    delete next.vectorModel;
  }
  return next;
}

/** 滞在時間とスクロール量を足す。基準を超えたら「読んだ」にする */
export function applyDwell(article: Article, dwellDeltaMs: number, scrollDepth: number, settings: Settings): Article {
  const dwellMs = article.dwellMs + Math.max(0, Math.min(dwellDeltaMs, 30 * 60 * 1000));
  const depth = Math.max(article.scrollDepth, Math.max(0, Math.min(1, scrollDepth)));
  // 長く読んだか、10 秒以上いて下の方までスクロールしたら「読んだ」
  const isRead = dwellMs >= settings.minDwellSec * 1000 || (depth >= settings.minScrollDepth && dwellMs >= 10_000);
  return { ...article, dwellMs, scrollDepth: depth, status: isRead ? "read" : article.status };
}

/** 読んだページの中のリンクから、「見かけた記事」の候補を作る */
export function linksToSeen(
  page: ExtractedPage,
  sites: string[],
  existingIds: Set<string>,
  now: number,
  max = 15,
): Article[] {
  const out: Article[] = [];
  const selfId = articleId(page.url);
  for (const link of page.links) {
    if (out.length >= max) break;
    const host = hostOf(link.url);
    if (!host || !sites.includes(host)) continue;
    if (!isArticleLikeUrl(link.url)) continue;
    const text = cleanText(link.text, 120);
    if (text.length < 8) continue;
    const url = normalizeUrl(link.url);
    const id = articleId(url);
    if (id === selfId || existingIds.has(id)) continue;
    existingIds.add(id);
    out.push({
      id,
      url,
      host,
      title: text,
      headings: [],
      excerpt: "",
      status: "seen",
      source: "link",
      firstSeenAt: now,
      dwellMs: 0,
      scrollDepth: 0,
      visits: 0,
    });
  }
  return out;
}

/** 「見かけた記事」が増えすぎたら古いものから消す */
export function seenToPrune(articles: Article[], max = 400): string[] {
  const seen = articles.filter((a) => a.status === "seen").sort((a, b) => b.firstSeenAt - a.firstSeenAt);
  return seen.slice(max).map((a) => a.id);
}

/** 履歴（chrome.history）の 1 件を記事にする。タイトルしか分からないので見出しは空 */
export function fromHistory(
  item: { url?: string; title?: string; lastVisitTime?: number; visitCount?: number },
  sites: string[],
): Article | null {
  if (!item.url || !item.title) return null;
  const host = hostOf(item.url);
  if (!host || !sites.includes(host) || !isArticleLikeUrl(item.url)) return null;
  const url = normalizeUrl(item.url);
  const title = cleanTitle(item.title);
  if (!title) return null;
  const at = item.lastVisitTime ?? Date.now();
  return {
    id: articleId(url),
    url,
    host,
    title,
    headings: [],
    excerpt: "",
    status: "read",
    source: "history",
    firstSeenAt: at,
    lastVisitAt: at,
    dwellMs: 0,
    scrollDepth: 0,
    visits: item.visitCount ?? 1,
  };
}

/** 埋め込みに渡す文。e5 系は対称なタスクでは "query: " を前に付ける */
export function embeddingText(a: Pick<Article, "title" | "headings" | "excerpt">): string {
  const parts = [a.title, a.headings.slice(0, 12).join(" / "), a.excerpt.slice(0, 400)].filter(Boolean);
  return `query: ${parts.join("\n")}`;
}
