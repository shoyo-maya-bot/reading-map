import { describe, expect, it } from "vitest";
import { loadThemes, MemoryStore } from "../src/lib/db";
import { MODEL_DIM, MODEL_KEY } from "../src/lib/embedder";
import type { Theme } from "../src/lib/types";
import { isValidVector, safeHue, sanitizeTheme, sanitizeThemes } from "../src/lib/validate";

const good: Theme = {
  id: "theme-abc-0",
  name: "React・状態管理",
  terms: ["React", "状態管理"],
  centroid: [0.1, 0.2, 0.3],
  memberIds: ["a-1x-2y"],
  discoveredAt: 1,
  hue: 168,
};

describe("島の検査（壊れた・細工されたデータ）", () => {
  it("正しい島はそのまま通す", () => {
    expect(sanitizeTheme(good)).toEqual(good);
  });

  it.each([
    ["CSS を注入した色相", { hue: "0;background:url(https://attacker.example/x)" }],
    ["範囲外の色相", { hue: 360 }],
    ["小数の色相", { hue: 1.5 }],
    ["記号を含む ID", { id: 'x"]<img>' }],
    ["長すぎる名前", { name: "あ".repeat(81) }],
    ["文字列でない語", { terms: [1] }],
    ["数でない中心", { centroid: ["1"] }],
    ["NaN を含む中心", { centroid: [Number.NaN] }],
    ["空の中心", { centroid: [] }],
    ["文字列でない記事 ID", { memberIds: [{}] }],
    ["有限でない発見日", { discoveredAt: Number.POSITIVE_INFINITY }],
  ])("%s は捨てる", (_, patch) => {
    expect(sanitizeTheme({ ...good, ...patch })).toBeNull();
  });

  it("1 つでも壊れていれば一覧ごと捨てる（作り直させる）", () => {
    expect(sanitizeThemes([good, { ...good, hue: "red" }])).toEqual([]);
    expect(sanitizeThemes("not a list")).toEqual([]);
    expect(sanitizeThemes([good])).toHaveLength(1);
  });

  it("保存済みの島が壊れていたら、loadThemes は空を返す", async () => {
    const store = new MemoryStore();
    await store.setMeta("themes", [{ ...good, hue: "1;}" }]);
    expect(await loadThemes(store)).toEqual([]);
    await store.setMeta("themes", [good]);
    expect(await loadThemes(store)).toHaveLength(1);
  });

  it("色相は CSS に入れる前に 0〜359 の整数にする", () => {
    expect(safeHue(400)).toBe(40);
    expect(safeHue(-10)).toBe(350);
    expect(safeHue("0;color:red")).toBe(0);
  });

  it("いまのモデルのベクトルは次元が 384 で、すべて有限の数であること", () => {
    expect(isValidVector(new Array(MODEL_DIM).fill(0.1), MODEL_KEY)).toBe(true);
    expect(isValidVector(new Array(10).fill(0.1), MODEL_KEY)).toBe(false);
    expect(isValidVector([...new Array(MODEL_DIM - 1).fill(0.1), Number.NaN], MODEL_KEY)).toBe(false);
    expect(isValidVector(["1"], "other")).toBe(false);
    expect(isValidVector([0.1, 0.2], "hash-256")).toBe(true);
  });
});
