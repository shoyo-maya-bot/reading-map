// Chrome ウェブストアに上げる zip を作る（dist/ の中身をそのまま、追加の依存なしで固める）。
// 使い方: npm run build && npm run zip  →  reading-map-<version>.zip
// dist/models/（同梱モデル）がある場合は、既定では入れない。入れたいときは ZIP_WITH_MODEL=1。
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = join(root, "dist");
const withModel = Boolean(process.env.ZIP_WITH_MODEL);
const manifest = JSON.parse(await readFile(join(dist, "manifest.json"), "utf8"));

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else out.push(p);
  }
  return out;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// 1980-01-01 00:00
const DOS_DATE = (1 << 5) | 1;
const files = (await walk(dist))
  .map((p) => relative(dist, p).split(sep).join("/"))
  .filter((p) => withModel || !p.startsWith("models/"))
  .sort();
const locals = [];
const centrals = [];
let offset = 0;
for (const name of files) {
  const data = await readFile(join(dist, name));
  const deflated = deflateRawSync(data, { level: 9 });
  const crc = crc32(data);
  const nameBuf = Buffer.from(name, "utf8");
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0x0800, 6); // UTF-8 のファイル名
  local.writeUInt16LE(8, 8); // deflate
  local.writeUInt32LE(DOS_DATE << 16, 10); // 日時は固定（毎回同じ zip になるように）
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(deflated.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  local.writeUInt16LE(0, 28);
  locals.push(local, nameBuf, deflated);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0x0800, 8);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(DOS_DATE << 16, 12);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(deflated.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBuf.length, 28);
  central.writeUInt32LE(offset, 42);
  centrals.push(central, nameBuf);
  offset += local.length + nameBuf.length + deflated.length;
}
const centralSize = centrals.reduce((s, b) => s + b.length, 0);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(files.length, 8);
end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(centralSize, 12);
end.writeUInt32LE(offset, 16);
const out = join(root, `reading-map-${manifest.version}.zip`);
const zip = Buffer.concat([...locals, ...centrals, end]);
await writeFile(out, zip);
console.log(`${relative(root, out)}  ${files.length} files  ${(zip.length / 1e6).toFixed(1)} MB`);
