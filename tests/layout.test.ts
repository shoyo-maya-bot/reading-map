import { describe, expect, it } from "vitest";
import { islandPath, islandRadius, layoutIslands } from "../src/lib/layout";
import { pca2d } from "../src/lib/projection";

describe("layout", () => {
  const items = Array.from({ length: 7 }, (_, i) => ({
    id: `t${i}`,
    centroid: [Math.cos(i), Math.sin(i), i % 2, (i * 7) % 3],
    count: 1 + i * 2,
    labelWidth: 120,
  }));

  it("島は地図の中に収まり、重ならない", () => {
    const places = layoutIslands(items, 960, 600);
    for (const p of places) {
      expect(p.x - p.r).toBeGreaterThanOrEqual(0);
      expect(p.x + p.r).toBeLessThanOrEqual(960);
      expect(p.y - p.r).toBeGreaterThanOrEqual(0);
      expect(p.y + p.r).toBeLessThanOrEqual(600);
    }
    for (let i = 0; i < places.length; i++) {
      for (let j = i + 1; j < places.length; j++) {
        const a = places[i];
        const b = places[j];
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r);
      }
    }
  });

  it("同じ入力なら同じ配置・同じ海岸線", () => {
    expect(layoutIslands(items, 960, 600)).toEqual(layoutIslands(items, 960, 600));
    expect(islandPath(10, 10, 5, "x")).toBe(islandPath(10, 10, 5, "x"));
    expect(islandPath(10, 10, 5, "x")).not.toBe(islandPath(10, 10, 5, "y"));
    expect(islandPath(10, 10, 5, "x")).toMatch(/^M.*Z$/);
  });

  it("読んだ記事が多い島ほど大きい", () => {
    expect(islandRadius(9)).toBeGreaterThan(islandRadius(1));
  });

  it("主成分分析の座標は -1〜1 に収まる", () => {
    const pts = pca2d(items.map((i) => i.centroid));
    for (const [x, y] of pts) {
      expect(Math.abs(x)).toBeLessThanOrEqual(1);
      expect(Math.abs(y)).toBeLessThanOrEqual(1);
    }
    expect(pca2d([[1, 2]])).toEqual([[0, 0]]);
  });
});
