import { type AutoKOptions, autoKMeans, nearest } from "./kmeans";
import { levelFor } from "./level";
import { nameClusters } from "./naming";
import type { Article, Discovery, Theme } from "./types";
import { isValidVector } from "./validate";
import { centroid, normalize } from "./vector";

export interface BuildResult {
  themes: Theme[];
  /** 記事 ID → テーマ ID（読んだ記事と、候補の記事の両方） */
  assignments: Map<string, string>;
  discoveries: Discovery[];
}

export interface BuildOptions extends AutoKOptions {
  now?: number;
  /** このモデルで作ったベクトルだけを使う（未指定なら全部） */
  model?: string;
}

/**
 * 読んだ記事のベクトルからテーマ（島）を作り直す。
 * 前回のテーマとは「同じ記事をどれだけ含むか」で対応づけ、ID・発見日・色を引き継ぐ。
 * 対応する前回のテーマがないクラスタは「新大陸」として発見の知らせを出す。
 */
export function buildThemes(articles: Article[], previous: Theme[], opts: BuildOptions = {}): BuildResult {
  const now = opts.now ?? Date.now();
  // 使うのは、指定したモデルで作った（次元のそろった）ベクトルだけ
  const usable = (a: Article) =>
    isValidVector(a.vector, a.vectorModel) && (opts.model === undefined || a.vectorModel === opts.model);
  const withVec = articles.filter(usable);
  const dim = withVec[0]?.vector?.length ?? 0;
  const ok = (a: Article) => usable(a) && a.vector?.length === dim;
  const read = articles.filter((a) => a.status === "read" && ok(a));
  const assignments = new Map<string, string>();
  if (read.length === 0) return { themes: [], assignments, discoveries: [] };

  const km = autoKMeans(centerVectors(read.map((a) => a.vector as number[])), opts);
  const groups: Article[][] = Array.from({ length: km.k }, () => []);
  km.labels.forEach((label, i) => {
    groups[label].push(read[i]);
  });
  const names = nameClusters(groups.map((g) => g.map((a) => ({ title: a.title, headings: a.headings }))));

  // 前回のテーマとの対応づけ
  const prevMemberOf = new Map<string, string>();
  for (const t of previous) for (const id of t.memberIds) prevMemberOf.set(id, t.id);
  const pairs: { c: number; prev: Theme; overlap: number; share: number }[] = [];
  groups.forEach((g, c) => {
    const counts = new Map<string, number>();
    let known = 0;
    for (const a of g) {
      const p = prevMemberOf.get(a.id);
      if (!p) continue;
      known++;
      counts.set(p, (counts.get(p) ?? 0) + 1);
    }
    for (const [pid, overlap] of counts) {
      const prev = previous.find((t) => t.id === pid) as Theme;
      const share = Math.max(overlap / known, overlap / Math.max(1, prev.memberIds.length));
      if (share >= 0.5) pairs.push({ c, prev, overlap, share });
    }
  });
  pairs.sort((a, b) => b.overlap - a.overlap || b.share - a.share);
  const matched = new Map<number, Theme>();
  const usedPrev = new Set<string>();
  for (const p of pairs) {
    if (matched.has(p.c) || usedPrev.has(p.prev.id)) continue;
    matched.set(p.c, p.prev);
    usedPrev.add(p.prev.id);
  }

  const usedHues = previous.filter((t) => usedPrev.has(t.id)).map((t) => t.hue);
  const discoveries: Discovery[] = [];
  const themes: Theme[] = groups.map((g, c) => {
    const prev = matched.get(c);
    const memberIds = g.map((a) => a.id).sort();
    const base = {
      name: names[c].name,
      terms: names[c].terms,
      // 中心は元のベクトルの空間で持つ（候補の記事との近さを測るため）
      centroid: centroid(g.map((a) => a.vector as number[])),
      memberIds,
    };
    if (prev) {
      const before = levelFor(prev.memberIds.length);
      const after = levelFor(memberIds.length);
      if (after > before) {
        discoveries.push({ kind: "level-up", themeId: prev.id, themeName: base.name, level: after, at: now });
      }
      return { ...base, id: prev.id, discoveredAt: prev.discoveredAt, hue: prev.hue };
    }
    const hue = pickHue(usedHues);
    usedHues.push(hue);
    const id = `theme-${now.toString(36)}-${c}`;
    discoveries.push({
      kind: "new-theme",
      themeId: id,
      themeName: base.name,
      level: levelFor(memberIds.length),
      at: now,
    });
    return { ...base, id, discoveredAt: now, hue };
  });

  for (const t of themes) for (const id of t.memberIds) assignments.set(id, t.id);
  // 候補（まだ読んでいない記事）は、いちばん近いテーマに置く
  const centroids = themes.map((t) => t.centroid);
  for (const a of articles) {
    if (a.status === "read" || !ok(a)) continue;
    const { index } = nearest(a.vector as number[], centroids);
    assignments.set(a.id, themes[index].id);
  }
  // 新大陸を先に、大きい島から
  discoveries.sort((a, b) => (a.kind === b.kind ? b.level - a.level : a.kind === "new-theme" ? -1 : 1));
  return { themes, assignments, discoveries };
}

/**
 * 全体の平均を引いてから正規化する。e5 系の埋め込みはどの文にも共通する成分が大きく、
 * そのままだとコサイン類似度がどれも 0.8 前後に固まって分けにくい。平均を引くと差が出やすくなる。
 */
export function centerVectors(vectors: number[][]): number[][] {
  if (vectors.length < 2) return vectors.map((v) => normalize(v));
  const dim = vectors[0].length;
  const mean = new Array<number>(dim).fill(0);
  for (const v of vectors) for (let i = 0; i < dim; i++) mean[i] += v[i] / vectors.length;
  return vectors.map((v) => normalize(v.map((x, i) => x - mean[i])));
}

/** すでに使っている色相から、いちばん離れた色相を選ぶ */
export function pickHue(used: number[]): number {
  if (used.length === 0) return 168;
  let best = 0;
  let bestDist = -1;
  for (let h = 0; h < 360; h += 7) {
    const d = Math.min(...used.map((u) => Math.min(Math.abs(h - u), 360 - Math.abs(h - u))));
    if (d > bestDist) {
      bestDist = d;
      best = h;
    }
  }
  return best;
}
