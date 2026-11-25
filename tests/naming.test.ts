import { describe, expect, it } from "vitest";
import { nameClusters } from "../src/lib/naming";

describe("nameClusters（テーマ名の自動付け）", () => {
  it("各クラスタで多く、ほかのクラスタに少ない見出し語を名前にする", () => {
    const names = nameClusters([
      [
        { title: "React の状態管理", headings: ["useState", "状態管理"] },
        { title: "React Hooks 入門", headings: ["useReducer", "状態管理"] },
        { title: "React Context", headings: ["状態管理", "再描画"] },
      ],
      [
        { title: "Rust の所有権", headings: ["借用", "ライフタイム"] },
        { title: "Rust のトレイト", headings: ["借用", "ジェネリクス"] },
      ],
    ]);
    expect(names[0].name).toBe("React・状態管理");
    expect(names[1].name).toBe("Rust・借用");
    expect(names[0].terms.length).toBeGreaterThanOrEqual(3);
  });

  it("部分文字列どうしは片方だけ使い、よく出る複合語を優先する", () => {
    const [n] = nameClusters([
      [
        { title: "状態管理の基本", headings: ["状態管理"] },
        { title: "状態管理ライブラリ比較", headings: ["状態管理"] },
        { title: "状態の持ち上げ", headings: ["状態"] },
      ],
      [{ title: "Docker", headings: ["コンテナ"] }],
    ]);
    expect(n.terms).toContain("状態管理");
    expect(n.terms).not.toContain("状態");
  });

  it("同じ名前になったクラスタは 3 語目まで使って区別する", () => {
    const docs = (extra: string) => [
      { title: `React テスト ${extra}`, headings: [extra] },
      { title: `React テスト ${extra}`, headings: [extra] },
    ];
    const names = nameClusters([docs("Vitest"), docs("Playwright")]);
    expect(names[0].name).not.toBe(names[1].name);
  });

  it("語が取れないクラスタには仮の名前を付ける", () => {
    expect(nameClusters([[{ title: "これは", headings: [] }]])[0].name).toBe("名もなき島");
  });
});
