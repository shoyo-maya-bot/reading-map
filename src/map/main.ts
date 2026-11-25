import { fromHistory } from "../lib/capture";
import { IdbStore, loadDiscoveries, loadSettings, loadThemes, type Store } from "../lib/db";
import { MODEL_ID, TransformersEmbedder } from "../lib/embedder";
import { exportData, mergeArticles, parseImport } from "../lib/exportImport";
import { levelTitle, progress } from "../lib/level";
import { embedPending, rebuild } from "../lib/pipeline";
import { recommend, searchSuggestions } from "../lib/recommend";
import { isArticleLikeUrl, normalizeHost } from "../lib/sites";
import type { Article, Discovery, Settings, Theme } from "../lib/types";
import { weeklyTrend } from "../lib/weekly";
import { chartSize, renderChart } from "./chart";
import { showDiscoveries } from "./discovery";
import { formatDate, h } from "./dom";
import { hasSitePermission, isExtension, removeSite, requestHistory, requestSites, searchHistory } from "./platform";
import { renderWeekly } from "./weeklyChart";

const params = new URLSearchParams(location.search);
const DEMO = params.has("demo");

interface State {
  store: Store;
  settings: Settings;
  articles: Article[];
  themes: Theme[];
  assignments: Map<string, string>;
  selectedId: string | null;
  tab: "map" | "settings";
  status: string;
  statusKind: "idle" | "busy" | "error";
  missingSites: string[];
  now: number;
}

let state: State;
const app = document.getElementById("app") as HTMLElement;

async function boot() {
  const now = params.has("now") ? Number(params.get("now")) : Date.now();
  let store: Store;
  if (DEMO) {
    const { loadDemo } = await import("../demo/demo");
    store = await loadDemo(now);
  } else {
    store = await IdbStore.open();
  }
  state = {
    store,
    settings: await loadSettings(store),
    articles: [],
    themes: [],
    assignments: new Map(),
    selectedId: null,
    tab: "map",
    status: "",
    statusKind: "idle",
    missingSites: [],
    now,
  };
  await reload();
  if (params.get("theme") === "largest" || DEMO) selectLargest();
  render();
  if (!DEMO) {
    await refreshPermissions();
    render();
    await processPending();
  }
  await flushDiscoveries();
}

async function reload() {
  state.settings = await loadSettings(state.store);
  state.articles = await state.store.allArticles();
  state.themes = await loadThemes(state.store);
  state.assignments = new Map();
  for (const a of state.articles) if (a.themeId) state.assignments.set(a.id, a.themeId);
  if (state.selectedId && !state.themes.some((t) => t.id === state.selectedId)) state.selectedId = null;
}

function selectLargest() {
  const largest = [...state.themes].sort((a, b) => b.memberIds.length - a.memberIds.length)[0];
  const target = params.get("select");
  const named = target ? state.themes.find((t) => t.name.includes(target)) : undefined;
  state.selectedId = (named ?? largest)?.id ?? null;
}

async function refreshPermissions() {
  const missing: string[] = [];
  for (const host of state.settings.sites) if (!(await hasSitePermission(host))) missing.push(host);
  state.missingSites = missing;
}

function setStatus(text: string, kind: State["statusKind"] = "idle") {
  state.status = text;
  state.statusKind = kind;
  const el = document.getElementById("status");
  if (el) {
    el.textContent = text;
    el.dataset.kind = kind;
  }
}

/** まだベクトルのない記事を埋め込み、テーマを作り直す */
async function processPending() {
  const pending = state.articles.filter((a) => !a.vector || a.vectorModel !== MODEL_ID);
  if (pending.length === 0) {
    await rebuildAndRender();
    return;
  }
  const embedder = new TransformersEmbedder(
    (p) => (isExtension ? chrome.runtime.getURL(p) : new URL(p, location.href).href),
    (p) => setStatus(`モデルを準備しています（初回のみ・約 118MB）… ${Math.round(p.loaded * 100)}%`, "busy"),
  );
  try {
    setStatus(`${pending.length} 本の記事を端末の中で読み解いています…`, "busy");
    await embedPending(state.store, embedder, (done, total) => {
      if (done > 0) setStatus(`端末の中で読み解いています… ${done} / ${total}`, "busy");
    });
    await rebuildAndRender();
    setStatus(`${pending.length} 本を地図に加えました`);
  } catch (e) {
    console.error(e);
    setStatus(
      "モデルを読み込めませんでした。ネットワークにつながるときにもう一度開くと、続きから処理します。",
      "error",
    );
  }
}

async function rebuildAndRender() {
  await rebuild(state.store, { now: Date.now() });
  await reload();
  if (!state.selectedId) selectLargest();
  render();
}

async function flushDiscoveries() {
  const queue = await loadDiscoveries(state.store);
  if (queue.length === 0) return;
  await state.store.setMeta<Discovery[]>("discoveries", []);
  const known = queue.filter((d) => state.themes.some((t) => t.id === d.themeId));
  if (known.length === 0) return;
  const target = await showDiscoveries(known, state.themes);
  if (target) {
    state.selectedId = target;
    render();
  }
}

// ---------- 描画 ----------

function render() {
  const focusedTheme = (document.activeElement as HTMLElement | null)?.dataset?.themeId;
  app.replaceChildren(header(), state.tab === "map" ? mapView() : settingsView());
  if (focusedTheme) (app.querySelector(`[data-theme-id="${focusedTheme}"]`) as HTMLElement | null)?.focus();
}

function header(): HTMLElement {
  const read = state.articles.filter((a) => a.status === "read").length;
  const tab = (id: State["tab"], label: string) =>
    h(
      "button",
      {
        class: "tab",
        role: "tab",
        "aria-selected": state.tab === id ? "true" : "false",
        onclick: () => {
          state.tab = id;
          render();
        },
      },
      label,
    );
  return h(
    "header",
    { class: "top" },
    h(
      "div",
      { class: "brand" },
      h("h1", {}, "読書海図"),
      h("p", { class: "tagline" }, `島 ${state.themes.length}　読んだ記事 ${read} 本`),
    ),
    h(
      "nav",
      { class: "tabs", role: "tablist", "aria-label": "画面" },
      tab("map", "地図"),
      tab("settings", "設定とデータ"),
    ),
    h("p", { id: "status", class: "status", "data-kind": state.statusKind, role: "status" }, state.status),
  );
}

function banners(): HTMLElement[] {
  const out: HTMLElement[] = [];
  if (DEMO) {
    out.push(
      h("p", { class: "banner demo" }, "架空の記事 46 本で作ったデモです。あなたの閲覧データは使っていません。"),
    );
  }
  if (!DEMO && isExtension && state.missingSites.length > 0) {
    out.push(
      h(
        "div",
        { class: "banner" },
        h("p", {}, `記録するには、次のサイトを読む許可が必要です：${state.missingSites.join("、")}`),
        h(
          "button",
          {
            class: "btn primary",
            onclick: async () => {
              await requestSites(state.missingSites);
              await refreshPermissions();
              render();
            },
          },
          "サイトの読み取りを許可する",
        ),
      ),
    );
  }
  return out;
}

function mapView(): HTMLElement {
  const selected = state.themes.find((t) => t.id === state.selectedId) ?? null;
  const { W, H } = chartSize(window.innerWidth);
  const chart = renderChart({
    width: W,
    height: H,
    themes: state.themes,
    selectedId: state.selectedId,
    now: state.now,
    onSelect: (id) => {
      state.selectedId = id === state.selectedId ? null : id;
      render();
    },
  });
  const buckets = weeklyTrend(state.articles, state.assignments, state.now, 8);
  return h(
    "main",
    { class: "layout" },
    ...banners(),
    h("section", { class: "chart-wrap", "aria-label": "学習マップ" }, chart),
    h("aside", { class: "panel", "aria-live": "polite" }, selected ? themePanel(selected) : overviewPanel()),
    h(
      "section",
      { class: "log" },
      h("h2", {}, "航海日誌"),
      h("p", { class: "hint" }, "週ごとに、どの島の記事を読んだか。島を選ぶとその島だけ濃く表示します。"),
      renderWeekly(buckets, state.themes, state.selectedId),
      legend(),
    ),
  );
}

function legend(): HTMLElement {
  return h(
    "ul",
    { class: "legend" },
    ...state.themes.map((t) =>
      h(
        "li",
        {},
        h(
          "button",
          {
            class: `chip${t.id === state.selectedId ? " is-on" : ""}`,
            style: `--h:${t.hue}`,
            onclick: () => {
              state.selectedId = t.id === state.selectedId ? null : t.id;
              render();
            },
          },
          t.name,
        ),
      ),
    ),
  );
}

function overviewPanel(): HTMLElement {
  if (state.themes.length === 0) {
    return h(
      "div",
      { class: "panel-body" },
      h("h2", {}, "最初の島を探しに"),
      h(
        "p",
        {},
        "設定で許可したサイトの記事を読むと、内容をこの端末の中だけで読み解き、似た記事どうしを島にまとめます。",
      ),
      h("p", {}, `いま記録するサイト：${state.settings.sites.join("、")}`),
    );
  }
  return h(
    "div",
    { class: "panel-body" },
    h("h2", {}, "島を選んでください"),
    h("p", {}, "地図の島を選ぶと、読んだ記事とレベル、次に読むとよさそうな記事が出ます。"),
  );
}

function themePanel(t: Theme): HTMLElement {
  const members = state.articles
    .filter((a) => a.status === "read" && state.assignments.get(a.id) === t.id)
    .sort((a, b) => (b.lastVisitAt ?? 0) - (a.lastVisitAt ?? 0));
  const p = progress(members.length);
  const recs = recommend(t, state.articles, state.assignments, 5);
  const next = h("section", { class: "next" }, h("h3", {}, "次に読むとよさそうな記事"));
  if (recs.length > 0) {
    next.append(
      h(
        "ol",
        { class: "recs" },
        ...recs.map((r) =>
          h(
            "li",
            {},
            h("a", { href: r.article.url, target: "_blank", rel: "noopener noreferrer" }, r.article.title),
            h(
              "span",
              { class: "why" },
              r.article.status === "skimmed" ? "途中まで読んだ記事" : "読んだページで見かけた記事",
            ),
          ),
        ),
      ),
    );
  } else {
    const sugg = searchSuggestions(t, state.settings.sites);
    next.append(
      h("p", { class: "hint" }, "この島で未読の記事はまだ見つかっていません。次の検索語で探してみてください。"),
      h(
        "ul",
        { class: "queries" },
        ...sugg.map((q) =>
          h(
            "li",
            {},
            h("span", { class: "query" }, q.query),
            ...q.links.map((l) =>
              h("a", { href: l.url, target: "_blank", rel: "noopener noreferrer", class: "site" }, l.host),
            ),
          ),
        ),
      ),
    );
    if (sugg.every((q) => q.links.length === 0)) {
      next.append(
        h(
          "p",
          { class: "hint" },
          "zenn.dev・qiita.com などを記録するサイトにしていると、サイト内検索へのリンクも出ます。",
        ),
      );
    }
  }
  return h(
    "div",
    { class: "panel-body", style: `--h:${t.hue}` },
    h("p", { class: "found" }, `${formatDate(t.discoveredAt)}に発見`),
    h("h2", { class: "theme-name" }, t.name),
    h(
      "div",
      { class: "level" },
      h("span", { class: "lv" }, `Lv.${p.level}`),
      h("span", { class: "lv-title" }, levelTitle(p.level)),
      h("span", { class: "lv-next" }, `あと ${p.next - p.current} 本で Lv.${p.level + 1} ${levelTitle(p.level + 1)}`),
    ),
    h(
      "div",
      {
        class: "bar",
        role: "progressbar",
        "aria-valuemin": 0,
        "aria-valuemax": p.next,
        "aria-valuenow": p.current,
        "aria-label": "次のレベルまで",
      },
      h("span", { style: `width:${Math.round(p.ratio * 100)}%` }),
    ),
    h("ul", { class: "terms", "aria-label": "よく出る見出し語" }, ...t.terms.map((x) => h("li", {}, x))),
    next,
    h(
      "section",
      { class: "members" },
      h("h3", {}, `読んだ記事（${members.length} 本）`),
      h(
        "ul",
        { class: "articles" },
        ...members.map((a) =>
          h(
            "li",
            {},
            h("a", { href: a.url, target: "_blank", rel: "noopener noreferrer" }, a.title),
            h("span", { class: "meta" }, `${formatDate(a.lastVisitAt)}　${a.host}`),
          ),
        ),
      ),
    ),
  );
}

// ---------- 設定とデータ ----------

function settingsView(): HTMLElement {
  const st = state.settings;
  const save = async (next: Partial<Settings>) => {
    state.settings = { ...state.settings, ...next };
    await state.store.setMeta("settings", state.settings);
    render();
  };
  const input = h("input", {
    type: "text",
    id: "site-input",
    placeholder: "例: developer.example.com",
    autocomplete: "off",
    "aria-describedby": "site-help",
  });
  const err = h("p", { class: "field-error", role: "alert" });
  const addSite = async (e: Event) => {
    e.preventDefault();
    const host = normalizeHost(input.value);
    if (!host) {
      err.textContent = "サイトのホスト名（例: developer.example.com）を入れてください。";
      return;
    }
    if (st.sites.includes(host)) {
      err.textContent = `${host} はもう入っています。`;
      return;
    }
    // 許可のダイアログは、ボタンを押した直後でないと出せない
    if (isExtension && !(await requestSites([host]))) {
      err.textContent = `${host} の読み取りが許可されなかったので、追加しませんでした。`;
      return;
    }
    await save({ sites: [...st.sites, host] });
    await refreshPermissions();
    render();
  };

  return h(
    "main",
    { class: "settings" },
    ...banners(),
    h(
      "section",
      { class: "card" },
      h("h2", {}, "記録するサイト"),
      h(
        "p",
        { id: "site-help", class: "hint" },
        "ここにあるサイトの記事だけを記録します。追加するときに Chrome が読み取りの許可を求めます。",
      ),
      h(
        "ul",
        { class: "sites" },
        ...st.sites.map((host) =>
          h(
            "li",
            {},
            h("span", {}, host),
            state.missingSites.includes(host) ? h("span", { class: "warn" }, "未許可") : null,
            h(
              "button",
              {
                class: "btn quiet",
                "aria-label": `${host} を外す`,
                onclick: async () => {
                  await removeSite(host);
                  await save({ sites: st.sites.filter((x) => x !== host) });
                  await refreshPermissions();
                  render();
                },
              },
              "外す",
            ),
          ),
        ),
      ),
      h(
        "form",
        { class: "add-site", onsubmit: addSite },
        h("label", { for: "site-input" }, "サイトを追加"),
        input,
        h("button", { class: "btn", type: "submit" }, "追加する"),
        err,
      ),
    ),
    h(
      "section",
      { class: "card" },
      h("h2", {}, "記録のしかた"),
      toggle("記録する", st.enabled, (v) => save({ enabled: v })),
      toggle("読んだページの中のリンクを「次に読む」候補として覚える", st.collectLinks, (v) =>
        save({ collectLinks: v }),
      ),
      h(
        "label",
        { class: "row" },
        h("span", {}, "「読んだ」とみなす滞在時間（秒）"),
        h("input", {
          type: "number",
          min: 0,
          max: 600,
          value: st.minDwellSec,
          onchange: (e: Event) => save({ minDwellSec: Number((e.target as HTMLInputElement).value) }),
        }),
      ),
      h("p", { class: "hint" }, "これより短くても、10 秒以上いて下の方までスクロールした記事は「読んだ」にします。"),
    ),
    h(
      "section",
      { class: "card" },
      h("h2", {}, "履歴から取り込む"),
      h(
        "p",
        { class: "hint" },
        "Chrome の閲覧履歴のうち、上の「記録するサイト」の記事だけを取り込みます（直近 90 日）。履歴にはタイトルしかないので、見出しや本文は使いません。",
      ),
      h(
        "button",
        {
          class: "btn",
          disabled: !isExtension || DEMO,
          onclick: async () => {
            if (!(await requestHistory())) {
              setStatus("履歴の読み取りが許可されなかったので、取り込みませんでした。", "error");
              return;
            }
            const items = await searchHistory(90);
            const found = items
              .filter((i) => i.url && isArticleLikeUrl(i.url))
              .map((i) => fromHistory(i, state.settings.sites))
              .filter((a): a is Article => a !== null);
            const merged = mergeArticles(await state.store.allArticles(), found);
            await state.store.putArticles(merged);
            await reload();
            setStatus(`履歴から ${found.length} 本を取り込みました`);
            state.tab = "map";
            render();
            await processPending();
          },
        },
        "履歴から取り込む",
      ),
    ),
    h(
      "section",
      { class: "card" },
      h("h2", {}, "データ"),
      h(
        "p",
        { class: "hint" },
        "記録はこの端末のブラウザの中（IndexedDB）にだけあります。外部に送ることはありません。",
      ),
      h(
        "div",
        { class: "actions" },
        h("button", { class: "btn", onclick: doExport }, "JSON に書き出す"),
        h(
          "label",
          { class: "btn" },
          "JSON から読み込む",
          h("input", { type: "file", accept: "application/json,.json", class: "visually-hidden", onchange: doImport }),
        ),
        h("button", { class: "btn danger", onclick: doDeleteAll }, "すべて削除する"),
      ),
    ),
    h(
      "section",
      { class: "card" },
      h("h2", {}, "埋め込みモデル"),
      h(
        "p",
        { class: "hint" },
        "Xenova/multilingual-e5-small（約 118MB）をブラウザの中で動かします。初回だけ Hugging Face からモデルのファイルを取得し、以後はブラウザのキャッシュを使います。記事の内容はモデルの取得先にも送りません。",
      ),
    ),
  );
}

function toggle(label: string, value: boolean, onChange: (v: boolean) => void): HTMLElement {
  return h(
    "label",
    { class: "row" },
    h("span", {}, label),
    h("input", {
      type: "checkbox",
      role: "switch",
      checked: value,
      onchange: (e: Event) => onChange((e.target as HTMLInputElement).checked),
    }),
  );
}

async function doExport() {
  const data = await exportData(state.store);
  const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: `reading-map-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  setStatus(`${data.articles.length} 本を書き出しました`);
}

async function doImport(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  try {
    const data = parseImport(await file.text());
    const merged = mergeArticles(await state.store.allArticles(), data.articles);
    await state.store.putArticles(merged);
    if ((await loadThemes(state.store)).length === 0 && data.themes.length > 0) {
      await state.store.setMeta("themes", data.themes);
    }
    await reload();
    setStatus(`${data.articles.length} 本を読み込みました`);
    state.tab = "map";
    render();
    await processPending();
  } catch (err) {
    setStatus(err instanceof Error ? err.message : "読み込めませんでした。", "error");
  }
}

async function doDeleteAll() {
  const n = state.articles.length;
  if (!confirm(`記録した ${n} 本の記事と、島・設定をすべて削除します。元に戻せません。削除しますか？`)) return;
  await state.store.clear();
  await reload();
  state.selectedId = null;
  setStatus("すべて削除しました");
  render();
}

// 画面の向きが変わったら地図の形を合わせる
let lastWide = chartSize(window.innerWidth).W;
window.addEventListener("resize", () => {
  const w = chartSize(window.innerWidth).W;
  if (state && w !== lastWide) {
    lastWide = w;
    render();
  }
});

boot().catch((e) => {
  console.error(e);
  app.replaceChildren(h("p", { class: "fatal" }, `学習マップを開けませんでした：${String(e)}`));
});
