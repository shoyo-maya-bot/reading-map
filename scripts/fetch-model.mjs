// 埋め込みモデルを拡張に同梱したいときに使う（任意）。
// public/models/ に置くと、ビルドした拡張はモデルを Hugging Face から取得せず、同梱のファイルを使う。
// 使い方: npm run fetch-model && npm run build
//   プロキシの内側では NODE_USE_ENV_PROXY=1 を付けて実行する（Node 22.21 以降）。
import { mkdir, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const MODEL_ID = "Xenova/multilingual-e5-small";
// 取得するファイルの版を固定する（Hugging Face のコミット）
const REVISION = "761b726dd34fb83930e26aab4e9ac3899aa1fa78";
const FILES = ["config.json", "tokenizer.json", "tokenizer_config.json", "onnx/model_quantized.onnx"];

const outDir = join(fileURLToPath(new URL("../public/models/", import.meta.url)), MODEL_ID);

for (const file of FILES) {
  const dest = join(outDir, file);
  const exists = await stat(dest).then(
    (s) => s.size > 0,
    () => false,
  );
  if (exists) {
    console.log(`skip ${file}`);
    continue;
  }
  const url = `https://huggingface.co/${MODEL_ID}/resolve/${REVISION}/${file}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} を取得できませんでした（${res.status}）`);
  const buf = Buffer.from(await res.arrayBuffer());
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, buf);
  console.log(`${file}  ${(buf.length / 1e6).toFixed(1)} MB`);
}
console.log(`saved to ${outDir}`);
