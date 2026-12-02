import { describe, expect, it } from "vitest";
import { islandBox, islandPath, islandRadius, layoutIslands } from "../src/lib/layout";
import { pca2d } from "../src/lib/projection";
import { labelSizes, shownWidths } from "../src/map/chart";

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

  it("右下の方位記号の場所には、島も名前も置かない", () => {
    // 右下に寄りたがる島ばかりにして、押し出しが効くかを見る
    const crowd = items.map((it, i) => ({ ...it, centroid: [1, 1, i * 0.01, 0] }));
    const avoid = { x0: 960 - 100, y0: 600 - 122, x1: 960, y1: 600 };
    const places = layoutIslands(crowd, 960, 600, { labelHeight: 45, avoid: [avoid] });
    for (const p of places) {
      const b = islandBox(p, Math.max(p.r, 60), 45);
      const overlap = b.x1 > avoid.x0 && b.x0 < avoid.x1 && b.y1 > avoid.y0 && b.y0 < avoid.y1;
      expect(overlap, p.id).toBe(false);
    }
  });

  it("名前の行を高くすると、そのぶん島を上に置く", () => {
    for (const p of layoutIslands(items, 960, 600, { labelHeight: 70 })) {
      expect(p.y + p.r + 70).toBeLessThanOrEqual(600);
    }
  });

  it("狭い画面で縮んで表示されても、島の名前と本数の字は画面の上で 12px 以上", () => {
    for (const vw of [320, 390, 700, 901, 1000, 1440]) {
      const W = vw < 700 ? 560 : 960;
      const scale = shownWidths(vw).chart / W;
      const size = labelSizes(scale);
      expect(size.meta * scale, `${vw}px`).toBeGreaterThanOrEqual(12 - 1e-9);
      expect(size.name * scale, `${vw}px`).toBeGreaterThanOrEqual(14 - 1e-9);
      expect(size.name).toBeGreaterThan(size.meta);
    }
    // 広い画面では元の大きさのまま
    expect(labelSizes(1.2)).toEqual({ name: 19, meta: 12.5 });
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
