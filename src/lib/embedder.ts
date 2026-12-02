import { hashString } from "./rng";
import { termSet } from "./tokenize";
import { normalize } from "./vector";

/** 文をベクトルにするもの。本番は transformers.js、テストとデモの予備は HashEmbedder */
export interface Embedder {
  readonly model: string;
  embed(texts: string[]): Promise<number[][]>;
}

export interface EmbedProgress {
  /** 0〜1。モデルのダウンロードの進み具合 */
  loaded: number;
  file?: string;
}

/**
 * 語のハッシュを足し合わせるだけの軽い埋め込み（意味は分からない）。
 * テストで本物のモデルの代わりに使う。モデルが読めない環境での予備にもなる。
 */
export class HashEmbedder implements Embedder {
  readonly model: string;
  constructor(private dim = 256) {
    this.model = `hash-${dim}`;
  }
  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((t) => {
      const v = new Array<number>(this.dim).fill(0);
      for (const key of termSet([t.replace(/^query:\s*/, "")]).keys()) {
        const h = hashString(key);
        v[h % this.dim] += h & 0x100 ? 1 : -1;
        // 1 語で 2 か所に立てて、ぶつかりを減らす
        const h2 = hashString(`${key}#`);
        v[h2 % this.dim] += h2 & 0x100 ? 0.5 : -0.5;
      }
      return normalize(v);
    });
  }
}

export const MODEL_ID = "Xenova/multilingual-e5-small";
/** 取得するモデルの版（Hugging Face のコミット）。scripts/fetch-model.mjs と同じ */
export const MODEL_REVISION = "761b726dd34fb83930e26aab4e9ac3899aa1fa78";
/** 記事に保存する「どのモデルで作ったベクトルか」。版を変えたら作り直しになる */
export const MODEL_KEY = `${MODEL_ID}@${MODEL_REVISION}`;
/** このモデルのベクトルの次元 */
export const MODEL_DIM = 384;
