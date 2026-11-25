export type Vec = ArrayLike<number>;

export function dot(a: Vec, b: Vec): number {
  let s = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) s += a[i] * b[i];
  return s;
}

export function norm(a: Vec): number {
  return Math.sqrt(dot(a, a));
}

export function normalize(a: Vec): number[] {
  const n = norm(a);
  const out = new Array<number>(a.length);
  for (let i = 0; i < a.length; i++) out[i] = n === 0 ? 0 : a[i] / n;
  return out;
}

export function cosine(a: Vec, b: Vec): number {
  const na = norm(a);
  const nb = norm(b);
  if (na === 0 || nb === 0) return 0;
  return dot(a, b) / (na * nb);
}

/** ベクトルの平均を正規化して返す（クラスタの中心） */
export function centroid(vectors: Vec[]): number[] {
  if (vectors.length === 0) return [];
  const dim = vectors[0].length;
  const sum = new Array<number>(dim).fill(0);
  for (const v of vectors) for (let i = 0; i < dim; i++) sum[i] += v[i];
  return normalize(sum);
}

/** 保存用に小数点以下を丸める（エクスポートの大きさを抑える） */
export function roundVector(a: Vec, digits = 5): number[] {
  const f = 10 ** digits;
  return Array.from(a, (x) => Math.round(x * f) / f);
}
