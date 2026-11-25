import { MODEL_DIM, MODEL_KEY } from "./embedder";
import type { Theme } from "./types";

/** 読み込める JSON の大きさと件数の上限 */
export const LIMITS = {
  fileBytes: 50 * 1024 * 1024,
  articles: 20_000,
  urlLength: 2048,
  title: 200,
  headings: 30,
  headingLength: 80,
  excerpt: 1000,
  vectorLength: 4096,
  modelName: 200,
} as const;

const ID_RE = /^[\w-]{1,64}$/;

export function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/**
 * ベクトルとして使ってよいか。すべて有限の数で、いまのモデルのものなら次元も合っていること。
 */
export function isValidVector(v: unknown, model: unknown): v is number[] {
  if (!Array.isArray(v) || v.length === 0 || v.length > LIMITS.vectorLength) return false;
  if (model === MODEL_KEY && v.length !== MODEL_DIM) return false;
  return v.every(isFiniteNumber);
}

/** 保存されていた島 1 つを検査する。形が違えば null */
export function sanitizeTheme(raw: unknown): Theme | null {
  if (!raw || typeof raw !== "object") return null;
  const t = raw as Record<string, unknown>;
  if (typeof t.id !== "string" || !ID_RE.test(t.id)) return null;
  if (typeof t.name !== "string" || t.name.length === 0 || t.name.length > 80) return null;
  if (!Array.isArray(t.terms) || t.terms.length > 10) return null;
  if (!t.terms.every((x) => typeof x === "string" && x.length <= 40)) return null;
  if (!Array.isArray(t.memberIds) || t.memberIds.length > LIMITS.articles) return null;
  if (!t.memberIds.every((x) => typeof x === "string" && ID_RE.test(x))) return null;
  if (!isValidVector(t.centroid, undefined)) return null;
  if (!Number.isInteger(t.hue) || (t.hue as number) < 0 || (t.hue as number) > 359) return null;
  if (!isFiniteNumber(t.discoveredAt) || t.discoveredAt < 0) return null;
  return {
    id: t.id,
    name: t.name,
    terms: [...(t.terms as string[])],
    centroid: [...(t.centroid as number[])],
    memberIds: [...(t.memberIds as string[])],
    discoveredAt: t.discoveredAt,
    hue: t.hue as number,
  };
}

/** 島の一覧を検査する。1 つでも壊れていれば全部捨てる（呼び出し側で作り直す） */
export function sanitizeThemes(raw: unknown): Theme[] {
  if (!Array.isArray(raw)) return [];
  const out: Theme[] = [];
  for (const r of raw) {
    const t = sanitizeTheme(r);
    if (!t) return [];
    out.push(t);
  }
  return out;
}

/** 色相を 0〜359 の整数にする（CSS に入れる前に必ず通す） */
export function safeHue(h: unknown): number {
  const n = Math.round(Number(h));
  return Number.isFinite(n) ? ((n % 360) + 360) % 360 : 0;
}
