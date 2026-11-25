import { termSet } from "./tokenize";

export interface NamingDoc {
  title: string;
  headings: string[];
}

export interface ClusterName {
  name: string;
  terms: string[];
}

/**
 * 各クラスタに名前を付ける（LLM は使わない）。
 * クラスタの中でよく出る見出し語ほど、ほかのクラスタに出ない語ほど高い点（クラスタ単位の TF-IDF）。
 * 語が出てくる文書の数で数え、タイトルに出てくる語は少しだけ重くする。
 */
export function nameClusters(clusters: NamingDoc[][], maxTerms = 5): ClusterName[] {
  const K = clusters.length;
  // 各クラスタで、その語を含む文書の重み付き数
  const perCluster: Map<string, number>[] = [];
  const surfaces = new Map<string, Map<string, number>>();
  const clusterHas = new Map<string, number>();
  for (const docs of clusters) {
    const counts = new Map<string, number>();
    for (const d of docs) {
      const inTitle = termSet([d.title]);
      const inHeadings = termSet(d.headings);
      const keys = new Set([...inTitle.keys(), ...inHeadings.keys()]);
      for (const key of keys) {
        // 出てくる文書の数を基本に、タイトルに出ていれば少し足す
        const w = 1 + (inTitle.has(key) ? 0.5 : 0);
        counts.set(key, (counts.get(key) ?? 0) + w);
        const surface = inTitle.get(key) ?? inHeadings.get(key) ?? key;
        const s = surfaces.get(key) ?? new Map<string, number>();
        s.set(surface, (s.get(surface) ?? 0) + 1);
        surfaces.set(key, s);
      }
    }
    perCluster.push(counts);
    for (const key of counts.keys()) clusterHas.set(key, (clusterHas.get(key) ?? 0) + 1);
  }

  const surfaceOf = (key: string) => {
    const s = surfaces.get(key);
    if (!s) return key;
    return [...s.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
  };

  const results: ClusterName[] = perCluster.map((counts, c) => {
    const size = Math.max(1, clusters[c].length);
    const scored = [...counts.entries()]
      .map(([key, count]) => {
        const tf = count / (1.5 * size);
        const idf = Math.log(1 + K / (clusterHas.get(key) ?? 1));
        // 1 文書にしか出ない語は、クラスタが大きいときは弱める
        const support = size >= 3 && count < 2 ? 0.5 : 1;
        // 複合語（長い語）を少しだけ優先
        const lengthBonus = 1 + Math.min(key.length, 8) * 0.02;
        return { key, score: tf * idf * support * lengthBonus };
      })
      .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
    const picked: string[] = [];
    for (const { key } of scored) {
      // 部分文字列どうし（「状態」と「状態管理」など）は片方だけ。
      // 複合語が短い語と同じくらい出てくるなら、複合語の方に置き換える（より具体的なので）
      const shorter = picked.findIndex((p) => key.includes(p));
      if (shorter >= 0) {
        const p = picked[shorter];
        if ((counts.get(key) ?? 0) >= 0.6 * (counts.get(p) ?? 0) && !picked.includes(key)) picked[shorter] = key;
        continue;
      }
      if (picked.some((p) => p.includes(key))) continue;
      if (picked.length >= maxTerms) break;
      picked.push(key);
    }
    const terms = picked.map(surfaceOf);
    return { name: makeName(terms, 2), terms };
  });

  // 同じ名前が重なったら 3 語目まで使って区別する
  const seen = new Map<string, number>();
  for (const r of results) seen.set(r.name, (seen.get(r.name) ?? 0) + 1);
  for (const r of results) {
    if ((seen.get(r.name) ?? 0) > 1 && r.terms.length > 2) r.name = makeName(r.terms, 3);
  }
  return results;
}

function makeName(terms: string[], n: number): string {
  if (terms.length === 0) return "名もなき島";
  return terms.slice(0, n).join("・");
}
