import { createRng } from "./rng";
import { dot, type Vec } from "./vector";

/**
 * 主成分分析で 2 次元に落とす（べき乗法で上位 2 成分だけ求める）。
 * テーマの中心を地図の上に並べるときの「だいたいの位置」に使う。
 * 戻り値は -1〜1 に収めた座標。
 */
export function pca2d(vectors: Vec[], seed = 7): [number, number][] {
  const n = vectors.length;
  if (n === 0) return [];
  if (n === 1) return [[0, 0]];
  const dim = vectors[0].length;
  const mean = new Array<number>(dim).fill(0);
  for (const v of vectors) for (let i = 0; i < dim; i++) mean[i] += v[i] / n;
  const X = vectors.map((v) => Array.from(v, (x, i) => x - mean[i]));
  const rng = createRng(seed);
  const comps: number[][] = [];
  for (let c = 0; c < 2; c++) {
    let w = Array.from({ length: dim }, () => rng() - 0.5);
    for (let iter = 0; iter < 60; iter++) {
      // w ← Xᵀ X w （前の成分を取り除く）
      const proj = X.map((row) => dot(row, w));
      const next = new Array<number>(dim).fill(0);
      X.forEach((row, r) => {
        for (let i = 0; i < dim; i++) next[i] += row[i] * proj[r];
      });
      for (const prev of comps) {
        const d = dot(next, prev);
        for (let i = 0; i < dim; i++) next[i] -= d * prev[i];
      }
      const len = Math.sqrt(dot(next, next));
      if (len < 1e-12) break;
      w = next.map((x) => x / len);
    }
    comps.push(w);
  }
  const pts = X.map((row) => [dot(row, comps[0]), dot(row, comps[1])] as [number, number]);
  const maxAbs = Math.max(1e-9, ...pts.flatMap(([x, y]) => [Math.abs(x), Math.abs(y)]));
  return pts.map(([x, y]) => [x / maxAbs, y / maxAbs]);
}
