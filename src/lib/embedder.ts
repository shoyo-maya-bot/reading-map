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

/**
 * transformers.js でブラウザの中だけで埋め込みを作る。
 * - モデルは初回だけ Hugging Face から取得し、ブラウザのキャッシュ（Cache Storage）に置く
 * - 拡張に models/ を同梱していれば、そちらを使ってネットワークに出ない
 * - ONNX Runtime の wasm と読み込み部品（mjs）は拡張に同梱したものを使う（CDN からは読まない）
 */
export class TransformersEmbedder implements Embedder {
  readonly model = MODEL_KEY;
  private extractor: Promise<(texts: string[], opts: object) => Promise<{ tolist(): number[][] }>> | null = null;

  constructor(
    private assetUrl: (path: string) => string,
    private onProgress?: (p: EmbedProgress) => void,
  ) {}

  private load() {
    if (this.extractor) return this.extractor;
    this.extractor = (async () => {
      const t = await import("@huggingface/transformers");
      const localConfig = this.assetUrl(`models/${MODEL_ID}/config.json`);
      const hasLocal = await fetch(localConfig)
        .then((r) => r.ok)
        .catch(() => false);
      t.env.allowLocalModels = hasLocal;
      t.env.localModelPath = this.assetUrl("models/");
      t.env.allowRemoteModels = !hasLocal;
      t.env.useBrowserCache = true;
      // blob: URL から wasm の読み込み部品を import しない（拡張の CSP に合わせる）
      t.env.useWasmCache = false;
      const wasm = t.env.backends.onnx.wasm as { wasmPaths?: unknown; numThreads?: number } | undefined;
      if (wasm) {
        // wasm と読み込み部品（mjs）の両方を、拡張に同梱したものから読む
        const [{ default: wasmUrl }, { default: mjsUrl }] = await Promise.all([
          import("../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm?url"),
          import("../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs?url"),
        ]);
        wasm.wasmPaths = {
          wasm: new URL(wasmUrl, location.href).href,
          mjs: new URL(mjsUrl, location.href).href,
        };
        wasm.numThreads = 1;
      }
      const totals = new Map<string, { loaded: number; total: number }>();
      const pipe = await t.pipeline("feature-extraction", MODEL_ID, {
        revision: MODEL_REVISION,
        dtype: "q8",
        device: "wasm",
        progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
          if (p.status !== "progress" || !p.file) return;
          totals.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 });
          let loaded = 0;
          let total = 0;
          for (const v of totals.values()) {
            loaded += v.loaded;
            total += v.total;
          }
          this.onProgress?.({ loaded: total > 0 ? loaded / total : 0, file: p.file });
        },
      });
      return pipe as unknown as (texts: string[], opts: object) => Promise<{ tolist(): number[][] }>;
    })();
    this.extractor.catch(() => {
      this.extractor = null;
    });
    return this.extractor;
  }

  async embed(texts: string[]): Promise<number[][]> {
    const extractor = await this.load();
    const out = await extractor(texts, { pooling: "mean", normalize: true });
    return out.tolist();
  }
}
