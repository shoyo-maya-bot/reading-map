import type { Article } from "./types";

const DAY = 24 * 60 * 60 * 1000;

/** その時刻を含む週の月曜 0 時（端末の時刻で） */
export function weekStart(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  const dow = (d.getDay() + 6) % 7; // 月曜 = 0
  d.setDate(d.getDate() - dow);
  return d.getTime();
}

export interface WeekBucket {
  start: number;
  /** テーマ ID → 読んだ記事数 */
  counts: Map<string, number>;
  total: number;
}

/** 直近 weeks 週ぶんの「どのテーマを何本読んだか」 */
export function weeklyTrend(
  articles: Article[],
  assignments: Map<string, string>,
  now: number,
  weeks = 8,
): WeekBucket[] {
  const thisWeek = weekStart(now);
  const buckets: WeekBucket[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    // 夏時間のずれを避けるため、7 日前の時刻から週の頭を出し直す
    buckets.push({ start: weekStart(thisWeek - i * 7 * DAY + DAY / 2), counts: new Map(), total: 0 });
  }
  const first = buckets[0].start;
  for (const a of articles) {
    if (a.status !== "read" || a.lastVisitAt === undefined) continue;
    if (a.lastVisitAt < first) continue;
    const ws = weekStart(a.lastVisitAt);
    const b = buckets.find((x) => x.start === ws);
    if (!b) continue;
    const theme = assignments.get(a.id) ?? "unassigned";
    b.counts.set(theme, (b.counts.get(theme) ?? 0) + 1);
    b.total++;
  }
  return buckets;
}

export function formatWeek(start: number): string {
  const d = new Date(start);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}
