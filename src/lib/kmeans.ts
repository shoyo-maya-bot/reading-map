import { createRng } from "./rng";
import { centroid, dot, normalize, type Vec } from "./vector";

export interface KMeansResult {
  k: number;
  labels: number[];
  centroids: number[][];
  /** 各点から所属中心までの (1 - cos) の合計 */
  inertia: number;
}

export interface KMeansOptions {
  seed?: number;
  maxIter?: number;
  /** 初期値を変えて何回やり直すか（いちばん良い結果を使う） */
  restarts?: number;
}

/**
 * 球面 k-means（コサイン類似度）。入力は正規化しておく必要はない（中で正規化する）。
 * 初期値は k-means++。空のクラスタが出たら、いちばん遠い点で埋め直す。
 */
export function kmeans(input: Vec[], k: number, opts: KMeansOptions = {}): KMeansResult {
  const points = input.map((v) => normalize(v));
  const n = points.length;
  if (n === 0) return { k: 0, labels: [], centroids: [], inertia: 0 };
  const kk = Math.max(1, Math.min(k, n));
  // 点が少ないうちは何度もやり直して、偶然の悪い分け方を避ける
  const restarts = opts.restarts ?? (n <= 200 ? 10 : n <= 1000 ? 4 : 2);
  const rng = createRng(opts.seed ?? 42);
  let best: KMeansResult | null = null;
  for (let r = 0; r < restarts; r++) {
    const res = runOnce(points, kk, rng, opts.maxIter ?? 50);
    if (!best || res.inertia < best.inertia - 1e-12) best = res;
  }
  return best as KMeansResult;
}

function runOnce(points: number[][], k: number, rng: () => number, maxIter: number): KMeansResult {
  const n = points.length;
  const centroids = initPlusPlus(points, k, rng);
  const labels = new Array<number>(n).fill(-1);
  for (let iter = 0; iter < maxIter; iter++) {
    let changed = false;
    for (let i = 0; i < n; i++) {
      const c = nearest(points[i], centroids).index;
      if (c !== labels[i]) {
        labels[i] = c;
        changed = true;
      }
    }
    // 中心を作り直す
    for (let c = 0; c < k; c++) {
      const members = points.filter((_, i) => labels[i] === c);
      if (members.length === 0) {
        // 空のクラスタ: いま一番中心から遠い点を新しい中心にする
        let far = 0;
        let farDist = -1;
        for (let i = 0; i < n; i++) {
          const d = 1 - dot(points[i], centroids[labels[i]]);
          if (d > farDist) {
            farDist = d;
            far = i;
          }
        }
        centroids[c] = points[far].slice();
        labels[far] = c;
        changed = true;
      } else {
        centroids[c] = centroid(members);
      }
    }
    if (!changed) break;
  }
  let inertia = 0;
  for (let i = 0; i < n; i++) inertia += 1 - dot(points[i], centroids[labels[i]]);
  return { k, labels, centroids, inertia };
}

function initPlusPlus(points: number[][], k: number, rng: () => number): number[][] {
  const n = points.length;
  const centroids: number[][] = [points[Math.floor(rng() * n)].slice()];
  const d2 = new Array<number>(n).fill(Number.POSITIVE_INFINITY);
  while (centroids.length < k) {
    const last = centroids[centroids.length - 1];
    let total = 0;
    for (let i = 0; i < n; i++) {
      const d = Math.max(0, 1 - dot(points[i], last));
      if (d * d < d2[i]) d2[i] = d * d;
      total += d2[i];
    }
    if (total === 0) {
      centroids.push(points[Math.floor(rng() * n)].slice());
      continue;
    }
    let target = rng() * total;
    let pick = n - 1;
    for (let i = 0; i < n; i++) {
      target -= d2[i];
      if (target <= 0) {
        pick = i;
        break;
      }
    }
    centroids.push(points[pick].slice());
  }
  return centroids;
}

export function nearest(p: Vec, centroids: Vec[]): { index: number; similarity: number } {
  let index = 0;
  let similarity = Number.NEGATIVE_INFINITY;
  for (let c = 0; c < centroids.length; c++) {
    const s = dot(p, centroids[c]);
    if (s > similarity) {
      similarity = s;
      index = c;
    }
  }
  return { index, similarity };
}

/**
 * シルエット係数（コサイン距離）。-1〜1、大きいほどまとまりが良い。
 * 点が多いときは先頭から sampleSize 件だけで見積もる。
 */
export function silhouette(input: Vec[], labels: number[], sampleSize = 500): number {
  const points = input.map((v) => normalize(v));
  const n = points.length;
  const k = new Set(labels).size;
  if (k < 2 || n < 3) return 0;
  const idx = n > sampleSize ? evenlySpaced(n, sampleSize) : [...Array(n).keys()];
  let total = 0;
  for (const i of idx) {
    const sums = new Map<number, { sum: number; count: number }>();
    for (const j of idx) {
      if (i === j) continue;
      const d = 1 - dot(points[i], points[j]);
      const e = sums.get(labels[j]) ?? { sum: 0, count: 0 };
      e.sum += d;
      e.count += 1;
      sums.set(labels[j], e);
    }
    const own = sums.get(labels[i]);
    if (!own || own.count === 0) continue; // 1 点だけのクラスタは 0 とみなす
    const a = own.sum / own.count;
    let b = Number.POSITIVE_INFINITY;
    for (const [label, e] of sums) {
      if (label === labels[i] || e.count === 0) continue;
      b = Math.min(b, e.sum / e.count);
    }
    if (!Number.isFinite(b)) continue;
    const s = (b - a) / Math.max(a, b, 1e-12);
    total += s;
  }
  return total / idx.length;
}

function evenlySpaced(n: number, m: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < m; i++) out.push(Math.floor((i * n) / m));
  return out;
}

export interface AutoKOptions extends KMeansOptions {
  minK?: number;
  maxK?: number;
  /** 一番よいシルエットからこの差以内なら、より多いテーマ数を選ぶ（地図を細かくするため） */
  tolerance?: number;
  /** これより小さいクラスタが出る k は選ばない */
  minClusterSize?: number;
}

/**
 * テーマ数 k を自動で選ぶ。k = minK..maxK を試してシルエット係数で比べる。
 */
export function autoKMeans(input: Vec[], opts: AutoKOptions = {}): KMeansResult & { score: number } {
  const n = input.length;
  if (n === 0) return { k: 0, labels: [], centroids: [], inertia: 0, score: 0 };
  if (n < 4) {
    const one = kmeans(input, 1, opts);
    return { ...one, score: 0 };
  }
  const minK = Math.max(2, opts.minK ?? 2);
  const maxK = Math.min(opts.maxK ?? 12, Math.floor(n / 2));
  const minSize = opts.minClusterSize ?? 2;
  const tolerance = opts.tolerance ?? 0;
  const tried: (KMeansResult & { score: number })[] = [];
  for (let k = minK; k <= maxK; k++) {
    const res = kmeans(input, k, opts);
    const sizes = new Array<number>(k).fill(0);
    for (const l of res.labels) sizes[l]++;
    if (Math.min(...sizes) < minSize) continue;
    tried.push({ ...res, score: silhouette(input, res.labels, 500) });
  }
  if (tried.length === 0) {
    const one = kmeans(input, 1, opts);
    return { ...one, score: 0 };
  }
  const bestScore = Math.max(...tried.map((t) => t.score));
  // 1 つにまとめた方が自然なほど、ばらばらなときは 1 テーマ
  if (bestScore < 0.02) {
    const one = kmeans(input, 1, opts);
    return { ...one, score: bestScore };
  }
  const ok = tried.filter((t) => t.score >= bestScore - tolerance);
  return ok[ok.length - 1];
}
