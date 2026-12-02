// お試しページ（src/demo/index.html）のビルド。dist-demo/ にでき、GitHub Pages にそのまま出せる。
// 公開先が https://<user>.github.io/reading-map/ のようにパスの下でも動くよう、相対パス（base: "./"）で作る。
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { isReservedExampleUrl } from "./src/demo/platform";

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

/** お試しページの中に書かれていてよい URL（どれも、ページが自分から読みに行くものではない） */
const REPO_URL = "https://github.com/shoyo-maya-bot/reading-map";
const ALLOWED_EXACT = new Set([
  // SVG の名前空間（dom.ts の createElementNS）。通信はしない
  "http://www.w3.org/2000/svg",
]);
const ALLOWED_PREFIX = [
  // 帯のリポジトリへのリンク
  REPO_URL,
  // 「次に読む」の検索語のリンク（src/lib/sites.ts の searchUrl）。利用者が押したときに開くだけで、
  // 記録するサイトにそのサイトを足したときにしか出ない
  "https://zenn.dev/search?",
  "https://qiita.com/search?",
  "https://developer.mozilla.org/ja/search?",
  "https://docs.github.com/ja/search?",
];

/**
 * 出力（HTML・CSS・JS）の中の URL のうち、許可リストにないものを返す。
 * 許可するのは、リポジトリの URL・例示用ドメイン（架空の記事）・SVG の名前空間・サイト内検索のリンクと、
 * 架空の記事の URL を組み立てる `https://${...}` だけ（組み立てに使う値はテストで例示用ドメインと確かめている）。
 */
export function findDisallowedUrls(text: string): string[] {
  const found = text.match(/https?:\/\/[^\s"'`<>()\\]+/g) ?? [];
  return found.filter((u) => {
    if (ALLOWED_EXACT.has(u)) return false;
    if (u === REPO_URL || ALLOWED_PREFIX.some((p) => u.startsWith(p))) return false;
    if (u.startsWith("https://${")) return false;
    return !isReservedExampleUrl(u);
  });
}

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
    // HTML ができあがったあとに見るため、ほかのプラグインより後に動かす
    generateBundle: {
      order: "post",
      handler(_, bundle) {
        if (!bundle["index.html"]) this.error("index.html が見つからないので、中身を確かめられません");
        for (const [name, chunk] of Object.entries(bundle)) {
          // モデル（transformers.js・ONNX Runtime）を読み込まないことを、できあがりの中身で確かめる
          if (/\.(wasm|onnx)$/.test(name) || /transformers|ort-wasm/i.test(name))
            this.error(`お試しページに ${name} が入っています（モデルは読み込まない決まり）`);
          const text =
            chunk.type === "chunk"
              ? chunk.code
              : typeof chunk.source === "string"
                ? chunk.source
                : /\.(html|css|js|svg|json)$/.test(name)
                  ? new TextDecoder().decode(chunk.source)
                  : "";
          for (const bad of ["huggingface", "jsdelivr", "onnxruntime"]) {
            if (text.includes(bad)) this.error(`${name} に ${bad} が入っています（お試しページは外部につながない）`);
          }
          const urls = findDisallowedUrls(text);
          if (urls.length > 0)
            this.error(`${name} に、許可していない URL があります: ${[...new Set(urls)].join(", ")}`);
        }
      },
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
