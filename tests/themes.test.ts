import { describe, expect, it } from "vitest";
import { buildThemes, centerVectors, pickHue } from "../src/lib/themes";
import { DAY, makeArticle, NOW, threeTopics, withVectors } from "./helpers";

describe("buildThemes（偽の埋め込みで）", () => {
  it("3 つの話題を 3 つの島に分け、見出し語から名前を付ける", async () => {
    const articles = await withVectors(threeTopics());
    const res = buildThemes(articles, [], { now: NOW });
    expect(res.themes).toHaveLength(3);
    const names = res.themes.map((t) => t.name).join(" / ");
    expect(names).toContain("React");
    expect(names).toContain("Rust");
    expect(names).toContain("Docker");
    // 同じ話題の記事は同じ島に入る
    for (const t of res.themes) {
      const titles = articles.filter((a) => t.memberIds.includes(a.id)).map((a) => a.title);
      const topic = ["React", "Rust", "Docker"].find((w) => t.name.includes(w)) as string;
      expect(titles.filter((x) => !x.includes(topic) && !x.includes("コンテナ"))).toEqual([]);
    }
    // 最初に作ったときは、すべてが新大陸
    expect(res.discoveries.filter((d) => d.kind === "new-theme")).toHaveLength(3);
  });

  it("作り直しても同じ島は同じ ID・発見日・色のまま。知らせは出ない", async () => {
    const articles = await withVectors(threeTopics());
    const first = buildThemes(articles, [], { now: NOW });
    const second = buildThemes(articles, first.themes, { now: NOW + DAY });
    expect(second.themes.map((t) => t.id).sort()).toEqual(first.themes.map((t) => t.id).sort());
    for (const t of second.themes) {
      const prev = first.themes.find((p) => p.id === t.id);
      expect(t.discoveredAt).toBe(prev?.discoveredAt);
      expect(t.hue).toBe(prev?.hue);
    }
    expect(second.discoveries).toEqual([]);
  });

  it("新しい話題を読むと「新大陸発見」、同じ島に記事が増えるとレベルアップ", async () => {
    const base = await withVectors(threeTopics());
    const first = buildThemes(base, [], { now: NOW });
    const more = await withVectors([
      makeArticle("Kubernetes の Pod 設計", ["Kubernetes", "Pod", "マニフェスト"]),
      makeArticle("Kubernetes の Service", ["Kubernetes", "Service", "Pod"]),
      makeArticle("Kubernetes の Deployment", ["Kubernetes", "Deployment", "マニフェスト"]),
      makeArticle("React のテスト", ["React", "状態管理", "テスト"]),
      makeArticle("React Server Components", ["React", "状態管理", "サーバー"]),
    ]);
    const second = buildThemes([...base, ...more], first.themes, { now: NOW + DAY });
    const found = second.discoveries.filter((d) => d.kind === "new-theme");
    expect(found).toHaveLength(1);
    expect(found[0].themeName).toContain("Kubernetes");
    expect(found[0].at).toBe(NOW + DAY);
    const up = second.discoveries.find((d) => d.kind === "level-up");
    expect(up?.themeName).toContain("React");
    expect(up?.level).toBe(3); // 4 本（Lv.2）→ 6 本（Lv.3）
  });

  it("まだ読んでいない記事は、いちばん近い島に置く（読んだ記事の島づくりには使わない）", async () => {
    const articles = await withVectors([
      ...threeTopics(),
      makeArticle("Rust の非同期処理", ["Rust", "借用", "async"], { status: "seen" }),
    ]);
    const res = buildThemes(articles, [], { now: NOW });
    const seen = articles[articles.length - 1];
    const theme = res.themes.find((t) => t.id === res.assignments.get(seen.id));
    expect(theme?.name).toContain("Rust");
    expect(theme?.memberIds).not.toContain(seen.id);
  });

  it("読んだ記事がなければ島はない", () => {
    expect(buildThemes([], [], { now: NOW }).themes).toEqual([]);
  });
});

describe("centerVectors / pickHue", () => {
  it("平均を引いて正規化する", () => {
    const out = centerVectors([
      [1, 1],
      [1, 3],
    ]);
    expect(out[0][1]).toBeCloseTo(-1);
    expect(out[1][1]).toBeCloseTo(1);
  });
  it("使っている色相からいちばん離れた色相を選ぶ", () => {
    const h = pickHue([0]);
    expect(Math.abs(h - 180)).toBeLessThanOrEqual(7);
  });
});
