// お試しページ（src/demo/index.html）のビルド。dist-demo/ にでき、GitHub Pages にそのまま出せる。
// 公開先が https://<user>.github.io/reading-map/ のようにパスの下でも動くよう、相対パス（base: "./"）で作る。
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

/**
 * お試しページの CSP。外部には一切つながない（connect-src 'none'）。
 * style-src の 'unsafe-inline' は、島の色（検査済みの色相）を style 属性で渡すため。拡張の CSP と同じ考え方。
 */
export const DEMO_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

function demoGuard(): Plugin {
  return {
    name: "demo-guard",
    apply: "build",
    // 開発サーバーの HMR（WebSocket）を止めないよう、CSP はビルドのときだけ入れる
    transformIndexHtml: {
      order: "post",
      handler: () => [
        {
          tag: "meta",
          attrs: { "http-equiv": "Content-Security-Policy", content: DEMO_CSP },
          injectTo: "head-prepend",
        },
      ],
    },
    generateBundle(_, bundle) {
      for (const [name, chunk] of Object.entries(bundle)) {
        // モデル（transformers.js・ONNX Runtime）を読み込まないことを、できあがりの中身で確かめる
        if (/\.(wasm|onnx)$/.test(name) || /transformers|ort-wasm/i.test(name))
          this.error(`お試しページに ${name} が入っています（モデルは読み込まない決まり）`);
        const text = chunk.type === "chunk" ? chunk.code : "";
        for (const bad of ["huggingface.co", "cdn.jsdelivr.net", "onnxruntime"]) {
          if (text.includes(bad)) this.error(`${name} に ${bad} が入っています（お試しページは外部につながない）`);
        }
      }
    },
  };
}

export default defineConfig({
  root: "src/demo",
  base: "./",
  publicDir: false,
  plugins: [demoGuard()],
  build: {
    outDir: "../../dist-demo",
    emptyOutDir: true,
    target: "es2022",
    modulePreload: false,
    rollupOptions: {
      input: fileURLToPath(new URL("./src/demo/index.html", import.meta.url)),
    },
  },
});
