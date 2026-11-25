import { hashString } from "./rng";
import type { Settings } from "./types";

export const DEFAULT_SITES = ["zenn.dev", "qiita.com", "developer.mozilla.org", "docs.github.com"];

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  sites: DEFAULT_SITES,
  minDwellSec: 30,
  minScrollDepth: 0.6,
  collectLinks: true,
};

/** 入力されたホスト名を整える（https:// や末尾のパスを外す）。不正なら null */
export function normalizeHost(input: string): string | null {
  let s = input.trim().toLowerCase();
  if (!s) return null;
  s = s.replace(/^[a-z]+:\/\//, "").replace(/[/?#].*$/, "");
  s = s.replace(/:\d+$/, "");
  if (!/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(s)) return null;
  return s;
}

/** 許可パターン（chrome.permissions に渡す形）。https のみ */
export function originPattern(host: string): string {
  return `https://${host}/*`;
}

export function hostOf(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return null;
    return u.hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** URL が許可したサイトのものか（ホスト名の完全一致） */
export function isAllowed(url: string, sites: string[]): boolean {
  const host = hostOf(url);
  return host !== null && sites.includes(host);
}

const TRACKING = /^(utm_|fbclid$|gclid$|mc_|ref$|ref_src$)/;

/** 同じ記事を同じ URL として扱うために整える */
export function normalizeUrl(url: string): string {
  const u = new URL(url);
  u.hash = "";
  for (const key of [...u.searchParams.keys()]) if (TRACKING.test(key)) u.searchParams.delete(key);
  if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, "");
  return u.toString();
}

export function articleId(url: string): string {
  const n = normalizeUrl(url);
  return `a-${hashString(n).toString(36)}-${n.length.toString(36)}`;
}

const NAV_WORDS = new Set([
  "tags",
  "tag",
  "topics",
  "users",
  "user",
  "search",
  "login",
  "signup",
  "settings",
  "notifications",
  "trend",
  "trends",
  "about",
  "terms",
  "privacy",
  "dashboard",
  "organizations",
  "followers",
  "following",
  "likes",
]);

/**
 * リンク先が「記事らしい」か。読んだページの中のリンクを候補として覚えるときに使う。
 * よく使うサイトは URL の形で、それ以外は「2 階層以上で、一覧やログインのページではない」で判断する。
 */
export function isArticleLikeUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  const segs = u.pathname.split("/").filter(Boolean);
  switch (u.hostname) {
    case "zenn.dev":
      return segs.length === 3 && (segs[1] === "articles" || segs[1] === "books");
    case "qiita.com":
      return segs.length === 3 && segs[1] === "items";
    case "developer.mozilla.org":
      return segs.length >= 3 && segs[1] === "docs";
    case "docs.github.com":
      return segs.length >= 3;
    default:
      if (segs.length < 2) return false;
      return !segs.some((s) => NAV_WORDS.has(s.toLowerCase()));
  }
}

/** 検索語の提案に付ける、サイト内検索の URL（拡張は開くだけ。送信は利用者がリンクを押したとき） */
export function searchUrl(host: string, query: string): string | null {
  const q = encodeURIComponent(query);
  switch (host) {
    case "zenn.dev":
      return `https://zenn.dev/search?q=${q}`;
    case "qiita.com":
      return `https://qiita.com/search?q=${q}`;
    case "developer.mozilla.org":
      return `https://developer.mozilla.org/ja/search?q=${q}`;
    case "docs.github.com":
      return `https://docs.github.com/ja/search?query=${q}`;
    default:
      return null;
  }
}

export function mergeSettings(partial: Partial<Settings> | undefined): Settings {
  const s = { ...DEFAULT_SETTINGS, ...(partial ?? {}) };
  s.sites = Array.from(
    new Set(
      (Array.isArray(s.sites) ? s.sites : DEFAULT_SITES)
        .slice(0, 200)
        .map((h) => normalizeHost(String(h).slice(0, 300)))
        .filter(Boolean),
    ),
  ) as string[];
  s.minDwellSec = clampNumber(s.minDwellSec, 0, 600, DEFAULT_SETTINGS.minDwellSec);
  s.minScrollDepth = clampNumber(s.minScrollDepth, 0, 1, DEFAULT_SETTINGS.minScrollDepth);
  s.enabled = Boolean(s.enabled);
  s.collectLinks = Boolean(s.collectLinks);
  return s;
}

function clampNumber(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
