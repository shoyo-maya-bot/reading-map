import { describe, expect, it } from "vitest";
import { autoKMeans, kmeans, nearest, silhouette } from "../src/lib/kmeans";
import { createRng } from "../src/lib/rng";

/** 3 つのはっきり分かれた塊（各 10 点）を作る */
function blobs(seed = 1): { points: number[][]; truth: number[] } {
  const rng = createRng(seed);
  const centers = [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
  ];
  const points: number[][] = [];
  const truth: number[] = [];
  centers.forEach((c, ci) => {
    for (let i = 0; i < 10; i++) {
      points.push(c.map((x) => x + (rng() - 0.5) * 0.3));
      truth.push(ci);
    }
  });
  return { points, truth };
}

describe("kmeans", () => {
  it("はっきり分かれた 3 つの塊を、正しく 3 つに分ける", () => {
    const { points, truth } = blobs();
    const res = kmeans(points, 3);
    // 同じ塊の点は同じラベル、違う塊は違うラベル
    for (let i = 0; i < points.length; i++) {
      for (let j = 0; j < points.length; j++) {
        expect(res.labels[i] === res.labels[j]).toBe(truth[i] === truth[j]);
      }
    }
  });

  it("同じ入力なら毎回同じ結果になる（種が固定）", () => {
    const { points } = blobs(3);
    expect(kmeans(points, 3).labels).toEqual(kmeans(points, 3).labels);
  });

  it("点の数より大きい k でも落ちない", () => {
    const res = kmeans(
      [
        [1, 0],
        [0, 1],
      ],
      5,
    );
    expect(res.k).toBe(2);
    expect(new Set(res.labels).size).toBe(2);
  });

  it("空の入力では空を返す", () => {
    expect(kmeans([], 3)).toMatchObject({ k: 0, labels: [] });
  });

  it("nearest はいちばん近い中心を返す", () => {
    expect(
      nearest(
        [0.9, 0.1],
        [
          [1, 0],
          [0, 1],
        ],
      ).index,
    ).toBe(0);
  });
});

describe("silhouette / autoKMeans", () => {
  it("正しい分け方の方がシルエット係数が高い", () => {
    const { points, truth } = blobs();
    const wrong = truth.map((_, i) => i % 3);
    expect(silhouette(points, truth)).toBeGreaterThan(silhouette(points, wrong));
  });

  it("テーマ数 k を自動で 3 と選ぶ", () => {
    const { points } = blobs(5);
    expect(autoKMeans(points).k).toBe(3);
  });

  it("点が 3 つ以下なら 1 テーマにまとめる", () => {
    expect(
      autoKMeans([
        [1, 0],
        [0.9, 0.1],
        [0, 1],
      ]).k,
    ).toBe(1);
  });
});
