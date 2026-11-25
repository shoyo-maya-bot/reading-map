import { describe, expect, it } from "vitest";
import { formatWeek, weeklyTrend, weekStart } from "../src/lib/weekly";
import { DAY, makeArticle, NOW } from "./helpers";

describe("weekly", () => {
  it("週の始まりは月曜 0 時", () => {
    const ws = new Date(weekStart(NOW));
    expect(ws.getDay()).toBe(1);
    expect(ws.getHours()).toBe(0);
    expect(weekStart(NOW)).toBeLessThanOrEqual(NOW);
    expect(NOW - weekStart(NOW)).toBeLessThan(7 * DAY);
  });

  it("直近の週ごとに、テーマ別の読んだ本数を数える（未読と範囲外は数えない）", () => {
    const a = makeArticle("a", [], { lastVisitAt: NOW });
    const b = makeArticle("b", [], { lastVisitAt: NOW - 7 * DAY });
    const c = makeArticle("c", [], { lastVisitAt: NOW - 7 * DAY });
    const old = makeArticle("old", [], { lastVisitAt: NOW - 100 * DAY });
    const unread = makeArticle("u", [], { status: "skimmed", lastVisitAt: NOW });
    const assign = new Map([
      [a.id, "t1"],
      [b.id, "t1"],
      [c.id, "t2"],
    ]);
    const buckets = weeklyTrend([a, b, c, old, unread], assign, NOW, 4);
    expect(buckets).toHaveLength(4);
    expect(buckets[3].total).toBe(1);
    expect(buckets[2].counts.get("t1")).toBe(1);
    expect(buckets[2].counts.get("t2")).toBe(1);
    expect(buckets.reduce((s, x) => s + x.total, 0)).toBe(3);
    expect(formatWeek(buckets[3].start)).toMatch(/^\d+\/\d+$/);
  });
});
