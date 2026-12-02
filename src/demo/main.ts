// お試しページ（拡張を入れずにブラウザで触れる版）の入口。
// 画面は拡張と同じ src/map/app.ts。chrome.* の部分と埋め込みのモデルだけを差し替える。
//   - Platform: demoPlatform（サイトの許可・履歴は使えないと答えるだけ）
//   - 記録: メモリの上（MemoryStore）。ページを閉じると消える
//   - 埋め込み: 本物のモデルで前もって作ったベクトル（vectors.json）を引くだけ。モデルは読み込まない
//   - 島づくり・名前付け・レベル・新大陸発見: 拡張と同じコードがこのページの中で動く
import { MemoryStore } from "../lib/db";
import { type AppApi, startApp } from "../map/app";
import { formatDate, h } from "../map/dom";
import { DEMO_SITES, demoArticles } from "./demo";
import { demoPlatform, isReservedExampleUrl } from "./platform";
import { PrecomputedEmbedder } from "./precomputed";
import { Voyage, WEEKS, weekEnd } from "./voyage";

const pathOf = (url: string) => url.replace(/^https:\/\//, "");
const DAY = 24 * 60 * 60 * 1000;
let embedder: PrecomputedEmbedder;
let voyage: Voyage;
let api: AppApi | null = null;

startApp(
  {
    platform: demoPlatform(),
    demo: true,
    async openStore(now) {
      const { vectors } = await import("./vectors.json");
      embedder = PrecomputedEmbedder.fromArticles(demoArticles(0), vectors, (a) => pathOf(a.url));
      const store = new MemoryStore();
      voyage = new Voyage(store, demoArticles(now), now, DEMO_SITES);
      await voyage.reset();
      // 最初は 8 週ぶん読み終えた地図を見せる（途中の知らせは出さない）
      await voyage.sailTo(WEEKS, embedder);
      await store.setMeta("discoveries", []);
      return store;
    },
    createEmbedder: () => embedder,
    clock: () => voyage.clock(),
    banners: () => [voyageBar()],
    modelNote:
      "お試し版ではモデルを読み込みません。架空の記事のベクトルは、拡張と同じモデル（Xenova/multilingual-e5-small）で前もって作り、このページに同梱しています。島づくり・名前付け・レベルは、拡張と同じコードがこのページの中で動きます。",
    ready: (a) => {
      api = a;
    },
  },
  document.getElementById("app") as HTMLElement,
);

/** 航海を 1 週進める・最初に戻すなどの操作。島づくりと知らせは画面（app.ts）の refresh に任せる */
async function act(step: () => Promise<void>) {
  if (!api || voyage.busy) return;
  voyage.busy = true;
  for (const b of document.querySelectorAll<HTMLButtonElement>(".voyage button")) b.disabled = true;
  try {
    await step();
    await api.refresh();
  } finally {
    voyage.busy = false;
    api.render();
  }
}

const nextWeek = () => act(() => voyage.addNextWeek().then(() => undefined));

const restart = () =>
  act(async () => {
    await voyage.reset();
    api?.select(null);
    await voyage.addNextWeek();
  });

const toEnd = () =>
  act(async () => {
    await voyage.sailTo(WEEKS - 1, embedder);
    // 最後の週の知らせだけを見せる
    await api?.store.setMeta("discoveries", []);
    await voyage.addNextWeek();
  });

function voyageBar(): HTMLElement {
  const w = voyage.week;
  const readUpTo = Array.from({ length: w }, (_, i) => voyage.articlesOf(i + 1))
    .flat()
    .filter((a) => a.status === "read").length;
  const thisWeek = voyage.articlesOf(w).filter((a) => a.status === "read").length;
  const range =
    w > 0 ? `（${formatDate(weekEnd(voyage.now, w - 1) + DAY)}〜${formatDate(weekEnd(voyage.now, w))}）` : "";
  const label = w === 0 ? "航海の始まり" : `第 ${w} 週 / ${WEEKS} 週${range}`;
  const hint = voyage.done
    ? "「最初から航海する」を押すと、架空の 8 週間を 1 週ずつ読み直します。島ができて育つ様子と、新しいテーマの「新大陸発見」が見られます。"
    : `この週に読んだ記事は ${thisWeek} 本。次の週へ進むと、記事が増えて島が育ったり、新しい島が見つかったりします。`;
  const busy = voyage.busy;
  return h(
    "section",
    { class: "banner voyage", "aria-label": "お試しの航海" },
    h(
      "div",
      { class: "voyage-where" },
      h(
        "ol",
        { class: "route", "aria-hidden": "true" },
        ...Array.from({ length: WEEKS }, (_, i) => h("li", { class: i < w ? "is-done" : "" })),
      ),
      h("p", { class: "voyage-label" }, label, h("span", { class: "voyage-count" }, `読んだ記事 ${readUpTo} 本`)),
    ),
    h(
      "div",
      { class: "voyage-actions" },
      voyage.done
        ? h("button", { class: "btn primary", disabled: busy, onclick: restart }, "最初から航海する")
        : h("button", { class: "btn primary", disabled: busy, onclick: nextWeek }, `第 ${w + 1} 週へ進む`),
      voyage.done ? null : h("button", { class: "btn", disabled: busy, onclick: toEnd }, "最後の週まで進める"),
      voyage.done || w === 0 ? null : h("button", { class: "btn quiet", disabled: busy, onclick: restart }, "最初から"),
    ),
    h("p", { class: "voyage-hint" }, hint),
  );
}

// 架空の記事のリンクは開かずに、そう知らせる（example.com などの例示用ドメインで、記事は実在しない）
document.addEventListener(
  "click",
  (e) => {
    const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a || !isReservedExampleUrl(a.href)) return;
    e.preventDefault();
    notice("架空の記事なので、リンク先はありません。本物の拡張では、そのサイトの記事が開きます。");
  },
  true,
);

function notice(text: string) {
  document.querySelector(".toast.demo-notice")?.remove();
  const box = h("div", { class: "toast demo-notice", role: "status" }, h("p", {}, text));
  document.body.append(box);
  setTimeout(() => box.classList.add("out"), 3500);
  setTimeout(() => box.remove(), 4000);
}
