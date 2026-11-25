// デモ用の架空の記事を、本物のモデル（multilingual-e5-small）でベクトルにして保存する。
// 出力: src/demo/vectors.json（デモ画面とスクリーンショットで使う）
// 使い方: npm run demo:vectors   （初回はモデルを Hugging Face から取得する。約 118MB）
import { readFile, writeFile } from "node:fs/promises";
import { pipeline } from "@huggingface/transformers";

const MODEL_ID = "Xenova/multilingual-e5-small";
// src/lib/embedder.ts の MODEL_REVISION と同じ版
const MODEL_REVISION = "761b726dd34fb83930e26aab4e9ac3899aa1fa78";
const root = new URL("../", import.meta.url);
const data = JSON.parse(await readFile(new URL("src/demo/articles.json", root), "utf8"));

// src/lib/capture.ts の embeddingText と同じ組み立て方
const textOf = (a) =>
  `query: ${[a.title, a.headings.slice(0, 12).join(" / "), a.summary.slice(0, 400)].filter(Boolean).join("\n")}`;

const extractor = await pipeline("feature-extraction", MODEL_ID, { dtype: "q8", revision: MODEL_REVISION });
const vectors = {};
for (const a of data.articles) {
  const out = await extractor([textOf(a)], { pooling: "mean", normalize: true });
  vectors[a.path] = out.tolist()[0].map((x) => Math.round(x * 1e4) / 1e4);
}
await writeFile(
  new URL("src/demo/vectors.json", root),
  `${JSON.stringify({ model: `${MODEL_ID}@${MODEL_REVISION}`, dtype: "q8", vectors })}\n`,
);
console.log(`wrote ${Object.keys(vectors).length} vectors`);
