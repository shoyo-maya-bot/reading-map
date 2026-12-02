import { type Embedder, type EmbedProgress, MODEL_ID, MODEL_KEY, MODEL_REVISION } from "./embedder";

// transformers.js と ONNX Runtime の wasm に頼る部分は、このファイルだけに置く。
// お試しページ（src/demo/）はこのファイルを読み込まないので、モデルも wasm も入らない。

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
