import { originPattern } from "../lib/sites";

/** 拡張のページとして開かれているか（ビルド済みの HTML を普通のページとして開いたときは false） */
export const isExtension = typeof chrome !== "undefined" && Boolean(chrome.runtime?.id);

export function assetUrl(path: string): string {
  return isExtension ? chrome.runtime.getURL(path) : new URL(path, location.href).href;
}

export async function hasSitePermission(host: string): Promise<boolean> {
  if (!isExtension) return false;
  return chrome.permissions.contains({ origins: [originPattern(host)] });
}

/** サイトの読み取りを利用者に許可してもらう（ボタンを押したときに呼ぶ） */
export async function requestSites(hosts: string[]): Promise<boolean> {
  if (!isExtension) return false;
  return chrome.permissions.request({ origins: hosts.map(originPattern) });
}

export async function removeSite(host: string): Promise<void> {
  if (!isExtension) return;
  await chrome.permissions.remove({ origins: [originPattern(host)] }).catch(() => false);
}

export async function requestHistory(): Promise<boolean> {
  if (!isExtension) return false;
  return chrome.permissions.request({ permissions: ["history"] });
}

export async function releaseHistory(): Promise<void> {
  if (!isExtension) return;
  await chrome.permissions.remove({ permissions: ["history"] }).catch(() => false);
}

export async function searchHistory(days: number): Promise<chrome.history.HistoryItem[]> {
  return chrome.history.search({ text: "", startTime: Date.now() - days * 86_400_000, maxResults: 5000 });
}
