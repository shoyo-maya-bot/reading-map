import { extractPage } from "./extract";
import { IdbStore } from "./lib/db";
import { handleDwell, type RecorderDeps, recordable, saveCapture } from "./lib/recorder";

/*
 * 拡張の裏側（service worker）。
 * 許可したサイトのページが開かれたら、中身を取り出して IndexedDB に保存するだけ。
 * 外部への送信は一切しない。埋め込みとテーマ作りは「学習マップ」のページを開いたときに行う。
 * 記録してよいかの判断は src/lib/recorder.ts にまとめてある。
 */

let depsPromise: Promise<RecorderDeps> | null = null;
function deps(): Promise<RecorderDeps> {
  depsPromise ??= IdbStore.open().then((store) => ({
    store,
    hasOrigin: (origin: string) => chrome.permissions.contains({ origins: [origin] }),
  }));
  return depsPromise;
}

function openMap() {
  chrome.tabs.create({ url: chrome.runtime.getURL("map.html") });
}

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") openMap();
});

chrome.action.onClicked.addListener(() => openMap());

const timers = new Map<number, ReturnType<typeof setTimeout>>();
const lastCaptured = new Map<number, { url: string; at: number }>();

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status !== "complete" && !info.url) return;
  const url = tab.url;
  // シークレットウィンドウは記録しない（manifest でも not_allowed にしている）
  if (!url?.startsWith("https://") || tab.incognito) return;
  clearTimeout(timers.get(tabId));
  // ページ内遷移（SPA）は描画を待ってから取り出す
  const delay = info.status === "complete" ? 800 : 2500;
  timers.set(
    tabId,
    setTimeout(() => {
      timers.delete(tabId);
      capture(tabId, url, tab.incognito).catch((e) => console.warn("[reading-map] capture failed", e));
    }, delay),
  );
});

chrome.tabs.onRemoved.addListener((tabId) => {
  clearTimeout(timers.get(tabId));
  timers.delete(tabId);
  lastCaptured.delete(tabId);
});

async function capture(tabId: number, url: string, incognito: boolean): Promise<void> {
  const d = await deps();
  if (!(await recordable(url, { url, incognito }, d))) return;
  const prev = lastCaptured.get(tabId);
  const now = Date.now();
  if (prev && prev.url === url && now - prev.at < 60_000) return;
  lastCaptured.set(tabId, { url, at: now });
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: extractPage });
  // 取り出している間にタブが別のページへ移っていたら、いまのタブの URL で判断し直す
  const tab = await chrome.tabs.get(tabId).catch(() => undefined);
  if (!tab) return;
  await saveCapture(res?.result, { url: tab.url, incognito: tab.incognito }, d, now);
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if ((msg as { type?: unknown } | null)?.type !== "rm:dwell") return;
  deps()
    .then((d) => handleDwell(msg, sender.tab ? { url: sender.tab.url, incognito: sender.tab.incognito } : undefined, d))
    .then(sendResponse, (e) => {
      console.warn("[reading-map] dwell failed", e);
      sendResponse({ stop: false });
    });
  return true; // 返事を非同期で返す
});
