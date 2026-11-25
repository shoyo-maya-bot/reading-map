import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

/**
 * transformers.js は、wasm の場所が未指定のときの既定値として CDN（jsdelivr）の URL を組み立てる。
 * 拡張では同梱の wasm を指定するので使われないが、外部のコードを読む URL を同梱物に残さないよう、ビルド時に消す。
 * 置き換える文字列が見つからなければ（transformers.js の更新で形が変わったら）ビルドを止める。
 */
function stripOrtCdn(): Plugin {
  // transformers.js の中のテンプレート文字列そのもの（ここでは置き換えずに文字として探す）
  const CDN = ["`https://cdn.jsdelivr.net/npm/onnxruntime-web@", "$", "{ONNX_ENV.versions.web}/dist/`"].join("");
  return {
    name: "strip-ort-cdn",
    apply: "build",
    transform(code, id) {
      if (!id.includes("@huggingface/transformers/dist/transformers.web")) return null;
      if (!code.includes(CDN))
        this.error("transformers.js の CDN の既定値が見つかりません。vite.config.ts を見直してください");
      return { code: code.replaceAll(CDN, '"./"'), map: null };
    },
    generateBundle(_, bundle) {
      for (const [name, chunk] of Object.entries(bundle)) {
        const text = chunk.type === "chunk" ? chunk.code : "";
        if (text.includes("cdn.jsdelivr.net")) this.error(`${name} に CDN の URL が残っています`);
      }
    },
  };
}

export default defineConfig({
  root: "src",
  publicDir: "../public",
  base: "./",
  plugins: [stripOrtCdn()],
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    target: "chrome120",
    modulePreload: false,
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      input: {
        map: fileURLToPath(new URL("./src/map.html", import.meta.url)),
        background: fileURLToPath(new URL("./src/background.ts", import.meta.url)),
      },
      output: {
        entryFileNames: (chunk) => (chunk.name === "background" ? "background.js" : "assets/[name]-[hash].js"),
      },
    },
  },
});
