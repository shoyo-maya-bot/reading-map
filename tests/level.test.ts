import { describe, expect, it } from "vitest";
import { levelFor, levelTitle, progress, required } from "../src/lib/level";

describe("level", () => {
  it("必要な記事数は 1, 3, 6, 10, 15（三角数）", () => {
    expect([1, 2, 3, 4, 5].map(required)).toEqual([1, 3, 6, 10, 15]);
  });
  it("記事数からレベルを出す", () => {
    expect([0, 1, 2, 3, 5, 6, 9, 10].map(levelFor)).toEqual([0, 1, 1, 2, 2, 3, 3, 4]);
  });
  it("称号", () => {
    expect(levelTitle(0)).toBe("未踏");
    expect(levelTitle(1)).toBe("上陸");
    expect(levelTitle(99)).toBe("王都");
  });
  it("次のレベルまでの進み具合", () => {
    expect(progress(4)).toEqual({ level: 2, current: 4, next: 6, ratio: 1 / 3 });
    expect(progress(0).ratio).toBe(0);
  });
});
