/**
 * テーマのレベル。読んだ記事の数で決まる。
 * Lv.n に必要な記事数は 1, 3, 6, 10, 15 ...（三角数）。最初はすぐ上がり、だんだん上がりにくくなる。
 */
const TITLES = ["", "上陸", "探検", "開拓", "定住", "港町", "城下町", "都", "王都"];

export function required(level: number): number {
  return (level * (level + 1)) / 2;
}

export function levelFor(count: number): number {
  if (count <= 0) return 0;
  let lv = 1;
  while (required(lv + 1) <= count) lv++;
  return lv;
}

export function levelTitle(level: number): string {
  if (level <= 0) return "未踏";
  return TITLES[Math.min(level, TITLES.length - 1)];
}

/** 次のレベルまでの進み具合 */
export function progress(count: number): { level: number; current: number; next: number; ratio: number } {
  const level = levelFor(count);
  const base = level === 0 ? 0 : required(level);
  const next = required(level + 1);
  const ratio = (count - base) / (next - base);
  return { level, current: count, next, ratio: Math.max(0, Math.min(1, ratio)) };
}
