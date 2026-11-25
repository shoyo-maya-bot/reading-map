import { islandPath, layoutIslands } from "../lib/layout";
import { levelFor, levelTitle } from "../lib/level";
import type { Theme } from "../lib/types";
import { safeHue } from "../lib/validate";
import { s } from "./dom";

/** 横長の画面と縦長の画面（スマートフォン）で、地図の座標の広さを変える */
export function chartSize(viewportWidth: number): { W: number; H: number } {
  return viewportWidth < 700 ? { W: 560, H: 700 } : { W: 960, H: 600 };
}
const RECENT = 7 * 24 * 60 * 60 * 1000;

export interface ChartOptions {
  width: number;
  height: number;
  themes: Theme[];
  selectedId: string | null;
  now: number;
  onSelect: (id: string) => void;
}

/** テーマを島として描いた海図（SVG） */
export function renderChart(opts: ChartOptions): SVGSVGElement {
  const { themes, selectedId, now, onSelect, width: W, height: H } = opts;
  const svg = s("svg", {
    viewBox: `0 0 ${W} ${H}`,
    class: "chart",
    role: "group",
    "aria-label": `学習マップ。島が ${themes.length} つあります`,
  });
  svg.append(
    s(
      "defs",
      {},
      s(
        "pattern",
        { id: "hatch", width: 6, height: 6, patternUnits: "userSpaceOnUse", patternTransform: "rotate(35)" },
        s("line", { x1: 0, y1: 0, x2: 0, y2: 6, class: "hatch" }),
      ),
    ),
  );
  svg.append(s("rect", { x: 0, y: 0, width: W, height: H, class: "sea" }));
  // 経緯線
  const grid = s("g", { class: "graticule", "aria-hidden": "true" });
  for (let x = 80; x < W; x += 120) grid.append(s("line", { x1: x, y1: 0, x2: x, y2: H }));
  for (let y = 75; y < H; y += 120) grid.append(s("line", { x1: 0, y1: y, x2: W, y2: y }));
  svg.append(grid);
  svg.append(compass(W - 56, H - 60));

  if (themes.length === 0) {
    svg.append(
      s("text", { x: W / 2, y: H / 2 - 8, class: "empty-title", "text-anchor": "middle" }, "まだ島がありません"),
      s(
        "text",
        { x: W / 2, y: H / 2 + 22, class: "empty-sub", "text-anchor": "middle" },
        "許可したサイトで記事を読むと、ここに最初の島が現れます",
      ),
    );
    return svg;
  }

  const places = layoutIslands(
    themes.map((t) => ({
      id: t.id,
      centroid: t.centroid,
      count: t.memberIds.length,
      labelWidth: textWidth(t.name, 19),
    })),
    W,
    H,
  );
  // 等深線（島のまわりの浅瀬）を先に描いて、島を上に重ねる
  const shoals = s("g", { class: "shoals", "aria-hidden": "true" });
  for (const p of places) {
    shoals.append(s("path", { d: islandPath(p.x, p.y, p.r * 1.32, `${p.id}-shoal`), class: "shoal-outer" }));
    shoals.append(s("path", { d: islandPath(p.x, p.y, p.r * 1.14, `${p.id}-shoal2`), class: "shoal" }));
  }
  svg.append(shoals);

  for (const p of places) {
    const t = themes.find((x) => x.id === p.id) as Theme;
    const count = t.memberIds.length;
    const level = levelFor(count);
    const selected = t.id === selectedId;
    const g = s("g", {
      class: `island${selected ? " is-selected" : ""}`,
      tabindex: 0,
      role: "button",
      "aria-pressed": selected ? "true" : "false",
      "aria-label": `${t.name}、レベル ${level} ${levelTitle(level)}、読んだ記事 ${count} 本`,
      style: `--h:${safeHue(t.hue)}`,
      "data-theme-id": t.id,
    });
    g.addEventListener("click", () => onSelect(t.id));
    g.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onSelect(t.id);
      }
    });
    g.append(s("path", { d: islandPath(p.x, p.y, p.r, t.id), class: "land" }));
    // レベルの数だけ等高線を重ねる（高い島ほど山が多い）
    for (let i = 1; i < Math.min(level, 6); i++) {
      const k = 1 - i * 0.16;
      g.append(s("path", { d: islandPath(p.x, p.y + i * 1.5, p.r * k, `${t.id}-c${i}`), class: `contour c${i}` }));
    }
    if (level >= 6) g.append(s("path", { d: islandPath(p.x, p.y, p.r * 0.14, `${t.id}-peak`), class: "peak" }));
    if (now - t.discoveredAt < RECENT) {
      // 最近見つけた島には朱色の旗
      const fx = p.x + p.r * 0.55;
      const fy = p.y - p.r * 0.75;
      g.append(
        s(
          "g",
          { class: "flag", "aria-hidden": "true" },
          s("line", { x1: fx, y1: fy, x2: fx, y2: fy + 26 }),
          s("path", { d: `M${fx},${fy} l17,5 l-17,6 z` }),
        ),
      );
    }
    const labelY = p.y + p.r + 22;
    // 名前が地図の端からはみ出さないように、文字の幅を見積もって寄せる
    const half = textWidth(t.name, 19) / 2 + 10;
    const lx = Math.min(W - half, Math.max(half, p.x));
    g.append(s("text", { x: lx, y: labelY, class: "island-name", "text-anchor": "middle" }, t.name));
    g.append(
      s(
        "text",
        { x: lx, y: labelY + 19, class: "island-meta", "text-anchor": "middle" },
        `Lv.${level} ${levelTitle(level)}　${count} 本`,
      ),
    );
    svg.append(g);
  }
  return svg;
}

/** 全角は 1 文字ぶん、半角は 0.55 文字ぶんとして幅を見積もる */
export function textWidth(text: string, fontSize: number): number {
  let w = 0;
  for (const ch of text) w += ch.charCodeAt(0) > 0xff ? 1 : 0.55;
  return w * fontSize * 1.04;
}

function compass(cx: number, cy: number): SVGGElement {
  const g = s("g", { class: "compass", "aria-hidden": "true", transform: `translate(${cx},${cy})` });
  g.append(s("circle", { r: 34, class: "compass-ring" }));
  g.append(s("circle", { r: 27, class: "compass-ring thin" }));
  g.append(s("path", { d: "M0,-40 L6,0 L0,40 L-6,0 Z", class: "compass-needle" }));
  g.append(s("path", { d: "M-40,0 L0,5 L40,0 L0,-5 Z", class: "compass-needle soft" }));
  g.append(s("path", { d: "M0,-40 L6,0 L-6,0 Z", class: "compass-north" }));
  g.append(s("text", { y: -46, "text-anchor": "middle", class: "compass-n" }, "N"));
  return g;
}
