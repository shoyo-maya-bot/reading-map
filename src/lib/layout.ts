import { forceCollide, forceSimulation, forceX, forceY, type SimulationNodeDatum } from "d3-force";
import { pca2d } from "./projection";
import { createRng, hashString } from "./rng";

export interface IslandInput {
  id: string;
  centroid: number[];
  count: number;
  /** 島の下に出す名前の幅（px）。名前どうしが重ならないように使う */
  labelWidth?: number;
}

export interface IslandPlace {
  id: string;
  x: number;
  y: number;
  r: number;
}

export function islandRadius(count: number): number {
  return 26 + 13 * Math.sqrt(Math.max(1, count));
}

/**
 * 島の位置を決める。テーマの中心を主成分分析で 2 次元に落とした位置を目標に、
 * 力学シミュレーション（d3-force）で重ならないように押し広げる。決まった回数だけ回すので毎回同じ形になる。
 */
export function layoutIslands(items: IslandInput[], width: number, height: number, margin = 70): IslandPlace[] {
  if (items.length === 0) return [];
  const proj = pca2d(items.map((i) => i.centroid));
  const innerW = width - margin * 2;
  const innerH = height - margin * 2;
  type Node = SimulationNodeDatum & { id: string; r: number; hit: number; half: number; tx: number; ty: number };
  const nodes: Node[] = items.map((it, i) => {
    const [px, py] = proj[i];
    const tx = width / 2 + (px * innerW) / 2.1;
    const ty = height / 2 + (py * innerH) / 2.1;
    const r = islandRadius(it.count);
    // 当たり判定は島と、その下の名前の両方を覆う大きさにする
    const half = Math.max(r, (it.labelWidth ?? 0) / 2);
    const hit = Math.max(r + 40, half + 18);
    return { id: it.id, r, hit, half, tx, ty, x: tx, y: ty };
  });
  const sim = forceSimulation(nodes)
    .force("x", forceX<Node>((d) => d.tx).strength(0.12))
    .force("y", forceY<Node>((d) => d.ty).strength(0.12))
    .force("collide", forceCollide<Node>((d) => d.hit).iterations(3))
    .stop();
  for (let i = 0; i < 300; i++) {
    sim.tick();
    for (const n of nodes) {
      // 島も名前も地図の外に出ないように（名前は島の下に 2 行で出る）
      n.x = clamp(n.x ?? 0, n.half + 12, width - n.half - 12);
      n.y = clamp(n.y ?? 0, n.r + 24, height - n.r - 58);
    }
  }
  return nodes.map((n) => ({ id: n.id, x: n.x ?? 0, y: n.y ?? 0, r: n.r }));
}

function clamp(v: number, min: number, max: number) {
  if (min > max) return (min + max) / 2;
  return Math.min(max, Math.max(min, v));
}

/**
 * 島の海岸線。円に、テーマ ID から決まる波を重ねて、なめらかな閉じた曲線にする。
 */
export function islandPath(cx: number, cy: number, r: number, seed: string, points = 36): string {
  const rng = createRng(hashString(seed));
  const waves = [2, 3, 5, 7].map((f) => ({ f, a: (rng() * 0.09) / (f / 2), p: rng() * Math.PI * 2 }));
  const pts: [number, number][] = [];
  for (let i = 0; i < points; i++) {
    const t = (i / points) * Math.PI * 2;
    let k = 1;
    for (const w of waves) k += w.a * Math.sin(w.f * t + w.p);
    k += (rng() - 0.5) * 0.04;
    pts.push([cx + Math.cos(t) * r * k, cy + Math.sin(t) * r * k]);
  }
  // Catmull-Rom を 3 次ベジェに直して閉じる
  const n = pts.length;
  const f = (v: number) => v.toFixed(1);
  let d = `M${f(pts[0][0])},${f(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += `C${f(c1x)},${f(c1y)} ${f(c2x)},${f(c2y)} ${f(p2[0])},${f(p2[1])}`;
  }
  return `${d}Z`;
}
