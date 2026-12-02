import type { Platform } from "../map/platform";

/**
 * お試しページ用の Platform。chrome.* は使わず、サイトの許可・履歴の取り込みは「使えない」と答えるだけ。
 * 外部への通信もしない。
 */
export function demoPlatform(baseUrl: string = location.href): Platform {
  return {
    isExtension: false,
    assetUrl: (path) => new URL(path, baseUrl).href,
    hasSitePermission: async () => false,
    requestSites: async () => false,
    removeSite: async () => {},
    requestHistory: async () => false,
    releaseHistory: async () => {},
    searchHistory: async () => [],
  };
}

/** 架空の記事の URL か（例示用に予約されたドメイン。RFC 2606 / RFC 6761） */
export function isReservedExampleUrl(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return /(^|\.)example\.(com|org|net)$/.test(host) || /\.(example|test|invalid)$/.test(host);
}
