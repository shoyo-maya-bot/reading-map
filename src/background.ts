import { extractPage } from "./extract";
import { applyDwell, applyVisit, type ExtractedPage, linksToSeen, seenToPrune } from "./lib/capture";
import { IdbStore, loadSettings } from "./lib/db";
import { articleId, hostOf, isAllowed, isArticleLikeUrl, originPattern } from "./lib/sites";

/*
 * 拡張の裏側（service worker）。
 * 許可したサイトのページが開かれたら、中身を取り出して IndexedDB に保存するだけ。
 * 外部への送信は一切しない。埋め込みとテーマ作りは「学習マップ」のページを開いたときに行う。
 */

let storePromise: Promise<IdbStore> | null = null;
function store(): Promise<IdbStore> {
  storePromise ??= IdbStore.open();
  return storePromise;
}

function openMap(query = "") {
  const url = chrome.runtime.getURL(`map.html${query}`);
  chrome.tabs.create({ url });
}

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") openMap("?welcome=1");
});

chrome.action.onClicked.addListener(() => openMap());

const timers = new Map<number, ReturnType<typeof setTimeout>>();
const lastCaptured = new Map<number, { url: string; at: number }>();

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status !== "complete" && !info.url) return;
  const url = tab.url;
  if (!url?.startsWith("https://")) return;
  clearTimeout(timers.get(tabId));
  // ページ内遷移（SPA）は描画を待ってから取り出す
  const delay = info.status === "complete" ? 800 : 2500;
  timers.set(
    tabId,
    setTimeout(() => {
      timers.delete(tabId);
      capture(tabId, url).catch((e) => console.warn("[reading-map] capture failed", e));
    }, delay),
  );
});

chrome.tabs.onRemoved.addListener((tabId) => {
  clearTimeout(timers.get(tabId));
  timers.delete(tabId);
  lastCaptured.delete(tabId);
});

async function capture(tabId: number, url: string): Promise<void> {
  const s = await store();
  const settings = await loadSettings(s);
  if (!settings.enabled || !isAllowed(url, settings.sites) || !isArticleLikeUrl(url)) return;
  const host = hostOf(url) as string;
  if (!(await chrome.permissions.contains({ origins: [originPattern(host)] }))) return;
  const prev = lastCaptured.get(tabId);
  const now = Date.now();
  if (prev && prev.url === url && now - prev.at < 60_000) return;
  lastCaptured.set(tabId, { url, at: now });

  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: extractPage });
  const page = res?.result as ExtractedPage | undefined;
  if (!page || !isAllowed(page.url, settings.sites) || !isArticleLikeUrl(page.url)) return;

  const existing = await s.getArticle(articleId(page.url));
  const article = applyVisit(existing, page, now);
  if (!article) return;
  const toSave = [article];
  if (settings.collectLinks) {
    const all = await s.allArticles();
    const ids = new Set(all.map((a) => a.id));
    toSave.push(...linksToSeen(page, settings.sites, ids, now));
    await s.putArticles(toSave);
    await s.deleteArticles(seenToPrune([...all, ...toSave]));
  } else {
    await s.putArticles(toSave);
  }
}

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== "rm:dwell" || !sender.tab) return;
  const { url, dwellMs, scrollDepth } = msg as { url: string; dwellMs: number; scrollDepth: number };
  (async () => {
    const s = await store();
    const settings = await loadSettings(s);
    if (!isAllowed(url, settings.sites)) return;
    const a = await s.getArticle(articleId(url));
    if (!a) return;
    await s.putArticles([applyDwell(a, Number(dwellMs) || 0, Number(scrollDepth) || 0, settings)]);
  })().catch((e) => console.warn("[reading-map] dwell failed", e));
});
