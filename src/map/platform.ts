import { originPattern } from "../lib/sites";

/**
 * 画面が使う、ブラウザ（chrome.*）に頼る操作。
 * 拡張では chromePlatform、お試しページ（src/demo/）では chrome.* を使わない版に差し替える。
 */
export interface Platform {
  /** 拡張のページとして動いているか（サイトの許可・履歴の取り込みが使えるか） */
  readonly isExtension: boolean;
  /** 同梱したファイル（モデルなど）の URL */
  assetUrl(path: string): string;
  hasSitePermission(host: string): Promise<boolean>;
  /** サイトの読み取りを利用者に許可してもらう（ボタンを押したときに呼ぶ） */
  requestSites(hosts: string[]): Promise<boolean>;
  removeSite(host: string): Promise<void>;
  requestHistory(): Promise<boolean>;
  releaseHistory(): Promise<void>;
  searchHistory(days: number): Promise<chrome.history.HistoryItem[]>;
}

/** 拡張のページとして開かれているか（ビルド済みの HTML を普通のページとして開いたときは false） */
const inExtension = () => typeof chrome !== "undefined" && Boolean(chrome.runtime?.id);

export function chromePlatform(): Platform {
  const isExtension = inExtension();
  return {
    isExtension,
    assetUrl: (path) => (isExtension ? chrome.runtime.getURL(path) : new URL(path, location.href).href),
    async hasSitePermission(host) {
      if (!isExtension) return false;
      return chrome.permissions.contains({ origins: [originPattern(host)] });
    },
    async requestSites(hosts) {
      if (!isExtension) return false;
      return chrome.permissions.request({ origins: hosts.map(originPattern) });
    },
    async removeSite(host) {
      if (!isExtension) return;
      await chrome.permissions.remove({ origins: [originPattern(host)] }).catch(() => false);
    },
    async requestHistory() {
      if (!isExtension) return false;
      return chrome.permissions.request({ permissions: ["history"] });
    },
    async releaseHistory() {
      if (!isExtension) return;
      await chrome.permissions.remove({ permissions: ["history"] }).catch(() => false);
    },
    async searchHistory(days) {
      return chrome.history.search({ text: "", startTime: Date.now() - days * 86_400_000, maxResults: 5000 });
    },
  };
}
