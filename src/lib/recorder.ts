import { applyDwell, applyVisit, type ExtractedPage, linksToSeen, seenToPrune } from "./capture";
import { loadSettings, type Store } from "./db";
import { articleId, hostOf, isAllowed, isArticleLikeUrl, originPattern } from "./sites";
import type { Settings } from "./types";

/*
 * 「記録してよいか」の判断と保存。background.ts から chrome の API を差し込んで使う（テストでは偽物を渡す）。
 * プライバシーの境目はすべてここにまとめる:
 *  - 記録がオンであること
 *  - シークレットウィンドウではないこと
 *  - 設定の「記録するサイト」にあり、記事らしい URL であること
 *  - Chrome でそのサイトの読み取りが許可されていること
 */

export interface RecorderDeps {
  store: Store;
  /** chrome.permissions.contains({ origins: [origin] }) */
  hasOrigin(origin: string): Promise<boolean>;
}

export interface TabInfo {
  url?: string;
  incognito?: boolean;
}

/** 記録してよければ設定を、だめなら null を返す */
export async function recordable(url: string | undefined, tab: TabInfo, deps: RecorderDeps): Promise<Settings | null> {
  if (!url || tab.incognito) return null;
  const host = hostOf(url);
  if (!host) return null;
  const settings = await loadSettings(deps.store);
  if (!settings.enabled || !isAllowed(url, settings.sites) || !isArticleLikeUrl(url)) return null;
  if (!(await deps.hasOrigin(originPattern(host)))) return null;
  return settings;
}

function isPage(v: unknown): v is ExtractedPage {
  if (!v || typeof v !== "object") return false;
  const p = v as Record<string, unknown>;
  return (
    typeof p.url === "string" &&
    typeof p.title === "string" &&
    typeof p.excerpt === "string" &&
    Array.isArray(p.headings) &&
    p.headings.every((h) => typeof h === "string") &&
    Array.isArray(p.links) &&
    p.links.every((l) => l && typeof l.url === "string" && typeof l.text === "string")
  );
}

/** ページから取り出した内容を保存する。タブの URL とページの URL のホストが違うときは保存しない */
export async function saveCapture(result: unknown, tab: TabInfo, deps: RecorderDeps, now: number): Promise<boolean> {
  if (!isPage(result)) return false;
  const page: ExtractedPage = { ...result, links: result.links.slice(0, 80), headings: result.headings.slice(0, 60) };
  if (hostOf(page.url) !== hostOf(tab.url ?? "")) return false;
  const settings = await recordable(page.url, tab, deps);
  if (!settings) return false;
  const s = deps.store;
  const article = applyVisit(await s.getArticle(articleId(page.url)), page, now);
  if (!article) return false;
  const toSave = [article];
  if (settings.collectLinks) {
    const all = await s.allArticles();
    toSave.push(...linksToSeen(page, settings.sites, new Set(all.map((a) => a.id)), now));
    await s.putArticles(toSave);
    await s.deleteArticles(seenToPrune([...all, ...toSave]));
  } else {
    await s.putArticles(toSave);
  }
  return true;
}

export interface DwellMessage {
  type: "rm:dwell";
  url: string;
  dwellMs: number;
  scrollDepth: number;
}

export function isDwellMessage(msg: unknown): msg is DwellMessage {
  if (!msg || typeof msg !== "object") return false;
  const m = msg as Record<string, unknown>;
  return (
    m.type === "rm:dwell" &&
    typeof m.url === "string" &&
    m.url.length <= 2048 &&
    typeof m.dwellMs === "number" &&
    Number.isFinite(m.dwellMs) &&
    typeof m.scrollDepth === "number" &&
    Number.isFinite(m.scrollDepth)
  );
}

/**
 * ページから届いた滞在時間を足す。記録してはいけない状態なら { stop: true } を返し、
 * ページ側はそれを受けて数えるのをやめる。
 */
export async function handleDwell(
  msg: unknown,
  tab: TabInfo | undefined,
  deps: RecorderDeps,
): Promise<{ stop: boolean }> {
  if (!tab || !isDwellMessage(msg)) return { stop: true };
  // 送り主のタブと、送られてきた URL のホストが同じであること
  if (!tab.url || hostOf(tab.url) !== hostOf(msg.url)) return { stop: true };
  const settings = await recordable(msg.url, tab, deps);
  if (!settings) return { stop: true };
  const a = await deps.store.getArticle(articleId(msg.url));
  if (!a) return { stop: false };
  await deps.store.putArticles([applyDwell(a, msg.dwellMs, msg.scrollDepth, settings)]);
  return { stop: false };
}
