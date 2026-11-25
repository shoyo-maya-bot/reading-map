import { islandPath } from "../lib/layout";
import { levelTitle } from "../lib/level";
import type { Discovery, Theme } from "../lib/types";
import { safeHue } from "../lib/validate";
import { h, prefersReducedMotion, s } from "./dom";

/**
 * 「新大陸発見」の演出。新しい島があれば大きく 1 枚、レベルアップだけなら小さな知らせを出す。
 * 戻り値は、閉じたあと地図で選ぶ島の ID。
 */
export function showDiscoveries(queue: Discovery[], themes: Theme[]): Promise<string | null> {
  const newOnes = queue.filter((d) => d.kind === "new-theme");
  const ups = queue.filter((d) => d.kind === "level-up");
  if (newOnes.length === 0) {
    toastLevelUps(ups);
    return Promise.resolve(null);
  }
  const main = newOnes[0];
  const theme = themes.find((t) => t.id === main.themeId);
  const others = newOnes.length - 1;
  return new Promise((resolve) => {
    const close = (select: boolean) => {
      dialog.close();
      dialog.remove();
      toastLevelUps(ups);
      resolve(select ? main.themeId : null);
    };
    const island = s(
      "svg",
      {
        viewBox: "0 0 240 180",
        class: "disc-island",
        "aria-hidden": "true",
        style: `--h:${safeHue(theme?.hue ?? 160)}`,
      },
      s("rect", { x: 0, y: 0, width: 240, height: 180, class: "sea" }),
      s("path", { d: islandPath(120, 92, 74, `${main.themeId}-shoal`), class: "shoal" }),
      s("path", { d: islandPath(120, 92, 58, main.themeId), class: "land draw", pathLength: 1 }),
      s("path", { d: islandPath(120, 94, 40, `${main.themeId}-c1`), class: "contour c1" }),
    );
    const count = theme?.memberIds.length ?? 0;
    const dialog = h(
      "dialog",
      { class: `discovery${prefersReducedMotion() ? " still" : ""}`, "aria-labelledby": "disc-title" },
      h("div", { class: "seal", "aria-hidden": "true" }, "発見"),
      island,
      h("p", { class: "disc-kicker", id: "disc-title" }, "新大陸を発見しました"),
      h("p", { class: "disc-name" }, main.themeName),
      h(
        "p",
        { class: "disc-text" },
        `読んだ記事 ${count} 本が集まって、新しい島になりました。いまは Lv.${main.level} ${levelTitle(main.level)}です。`,
      ),
      others > 0 ? h("p", { class: "disc-text" }, `ほかにも ${others} つの島が見つかっています。`) : null,
      h(
        "div",
        { class: "disc-actions" },
        h("button", { class: "btn primary", onclick: () => close(true) }, "島を見に行く"),
        h("button", { class: "btn quiet", onclick: () => close(false) }, "閉じる"),
      ),
    );
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      close(false);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

function toastLevelUps(ups: Discovery[]) {
  if (ups.length === 0) return;
  const box = h(
    "div",
    { class: "toast", role: "status" },
    ...ups.slice(0, 3).map((u) => h("p", {}, `「${u.themeName}」が Lv.${u.level} ${levelTitle(u.level)}になりました`)),
  );
  document.body.append(box);
  setTimeout(() => box.classList.add("out"), 5000);
  setTimeout(() => box.remove(), 5600);
}
