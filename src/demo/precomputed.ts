import { embeddingText } from "../lib/capture";
import { type Embedder, MODEL_KEY } from "../lib/embedder";
import type { Article } from "../lib/types";

/**
 * 前もって作ったベクトルを、文から引くだけの埋め込み（お試しページ用）。
 * ベクトルは本物のモデル（multilingual-e5-small）で `npm run demo:vectors` が作ったもの（src/demo/vectors.json）。
 * 画面は拡張と同じ流れ（embedPending → rebuild）で、この表から埋め込みを受け取る。モデルは読み込まない。
 */
export class PrecomputedEmbedder implements Embedder {
  private table: Map<string, number[]>;

  constructor(
    entries: Iterable<[text: string, vector: number[]]>,
    readonly model: string = MODEL_KEY,
  ) {
    this.table = new Map(entries);
  }

  /** 記事と、記事ごとのベクトル（キーは keyOf の戻り値）から表を作る。キーは拡張と同じ embeddingText の文 */
  static fromArticles(
    articles: Article[],
    vectors: Record<string, number[]>,
    keyOf: (a: Article) => string,
    model?: string,
  ): PrecomputedEmbedder {
    const entries: [string, number[]][] = [];
    for (const a of articles) {
      const v = vectors[keyOf(a)];
      if (v) entries.push([embeddingText(a), v]);
    }
    return new PrecomputedEmbedder(entries, model);
  }

  get size(): number {
    return this.table.size;
  }

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((t) => {
      const v = this.table.get(t);
      if (!v) throw new Error("お試し版に用意していない記事です（ベクトルは前もって作った架空の記事の分だけあります）");
      return v.slice();
    });
  }
}
