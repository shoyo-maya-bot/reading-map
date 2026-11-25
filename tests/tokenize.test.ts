import { describe, expect, it } from "vitest";
import { termSet, tokenize } from "../src/lib/tokenize";

const keys = (s: string) => tokenize(s).map((t) => t.key);

describe("tokenize", () => {
  it("英字の技術語はひとかたまりで取り出す（小文字で比べ、表示は元の形）", () => {
    const toks = tokenize("Next.js と C# と GitHub Actions の入門");
    expect(toks.map((t) => t.key)).toEqual(expect.arrayContaining(["next.js", "c#", "github", "actions"]));
    expect(toks.find((t) => t.key === "github")?.surface).toBe("GitHub");
  });

  it("漢字・カタカナが続く部分は複合語にもする（状態管理）", () => {
    expect(keys("フォームの状態管理を整理する")).toEqual(
      expect.arrayContaining(["状態管理", "状態", "管理", "フォーム"]),
    );
  });

  it("区切られたカタカナの外来語はつなぎ直す（ライフタイム）", () => {
    const k = keys("ライフタイムのエラー");
    expect(k).toContain("ライフタイム");
    expect(k).not.toContain("タイム");
  });

  it("ありふれた語・ひらがなを含む語・数字は捨てる", () => {
    const k = keys("初心者向け入門まとめ：5 つの方法を徹底解説して試してみた the guide");
    for (const w of ["入門", "まとめ", "方法", "徹底", "解説", "してみた", "5", "the", "guide"])
      expect(k).not.toContain(w);
  });

  it("termSet は 1 文書で同じ語を 1 回だけ数える", () => {
    const set = termSet(["React と React", "React Hooks"]);
    expect([...set.keys()].filter((k) => k === "react")).toHaveLength(1);
  });
});
