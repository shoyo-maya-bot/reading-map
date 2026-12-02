import type { Theme } from "../lib/types";
import { safeHue } from "../lib/validate";
import { formatWeek, type WeekBucket } from "../lib/weekly";
import { s } from "./dom";

/**
 * 週ごとに、どの島の記事を何本読んだかの積み上げ棒。
 * shownWidth（画面の上での表示の幅）に合わせて座標の幅を決め、狭い画面でも目盛りの字が小さくなりすぎないようにする。
 */
export function renderWeekly(
  buckets: WeekBucket[],
  themes: Theme[],
  selectedId: string | null,
  shownWidth = 640,
): SVGSVGElement {
  const w = Math.round(Math.min(640, Math.max(300, shownWidth)));
  // .weekly の max-width（style.css）は 760px
  const scale = Math.min(760, Math.max(1, shownWidth)) / w;
  const tickSize = Math.max(11, 12 / scale).toFixed(1);
  const hgt = 190;
  const left = 30;
  const bottom = 26;
  const top = 12;
  const max = Math.max(4, ...buckets.map((b) => b.total));
  const step = (w - left - 8) / buckets.length;
  const barW = Math.min(46, step * 0.62);
  const y = (v: number) => hgt - bottom - (v / max) * (hgt - bottom - top);
  const svg = s("svg", {
    viewBox: `0 0 ${w} ${hgt}`,
    class: "weekly",
    role: "img",
    "aria-label": `直近 ${buckets.length} 週に読んだ記事の数。${buckets.map((b) => `${formatWeek(b.start)}の週 ${b.total} 本`).join("、")}`,
  });
  // 目盛り
  const ticks = max <= 6 ? [0, Math.ceil(max / 2), max] : [0, Math.round(max / 2), max];
  for (const t of ticks) {
    svg.append(s("line", { x1: left, x2: w - 4, y1: y(t), y2: y(t), class: t === 0 ? "axis" : "gridline" }));
    svg.append(s("text", { x: left - 6, y: y(t) + 4, "text-anchor": "end", class: "tick", "font-size": tickSize }, t));
  }
  const order = themes.map((t) => t.id);
  buckets.forEach((b, i) => {
    const x = left + step * i + (step - barW) / 2;
    let acc = 0;
    const ids = [...b.counts.keys()].sort((a, c) => order.indexOf(a) - order.indexOf(c));
    for (const id of ids) {
      const n = b.counts.get(id) ?? 0;
      const theme = themes.find((t) => t.id === id);
      const y0 = y(acc);
      const y1 = y(acc + n);
      const dim = selectedId !== null && id !== selectedId;
      const rect = s("rect", {
        x,
        y: y1 + 1,
        width: barW,
        height: Math.max(0, y0 - y1 - 1),
        class: `seg${dim ? " is-dim" : ""}`,
        style: theme ? `--h:${safeHue(theme.hue)}` : "--h:200",
      });
      rect.append(s("title", {}, `${formatWeek(b.start)}の週　${theme?.name ?? "未分類"}　${n} 本`));
      svg.append(rect);
      acc += n;
    }
    svg.append(
      s(
        "text",
        { x: x + barW / 2, y: hgt - 8, "text-anchor": "middle", class: "tick", "font-size": tickSize },
        formatWeek(b.start),
      ),
    );
  });
  return svg;
}
