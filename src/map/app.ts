import { fromHistory } from "../lib/capture";
import { loadDiscoveries, loadSettings, loadThemes, type Store } from "../lib/db";
import type { Embedder, EmbedProgress } from "../lib/embedder";
import { exportData, mergeArticles, parseImport } from "../lib/exportImport";
import { levelTitle, progress } from "../lib/level";
import { embedPending, rebuild } from "../lib/pipeline";
import { recommend, searchSuggestions } from "../lib/recommend";
import { DEFAULT_SETTINGS, isArticleLikeUrl, normalizeHost } from "../lib/sites";
import type { Article, Discovery, Settings, Theme } from "../lib/types";
import { isValidVector, LIMITS, safeHue } from "../lib/validate";
import { weeklyTrend } from "../lib/weekly";
import { chartSize, renderChart, shownWidths } from "./chart";
import { showDiscoveries } from "./discovery";
import { formatDate, h } from "./dom";
import type { Platform } from "./platform";
import { renderWeekly } from "./weeklyChart";

/**
 * 学習マップの画面が外に頼るもの。拡張（src/map/main.ts）とお試しページ（src/demo/main.ts）で差し替える。
 * 画面の描画・島づくり・レベル・新大陸発見は、どちらでも同じこのファイルのコードが動く。
 */
export interface AppHost {
  platform: Platform;
  /** 架空のデータで動くデモか（サイトの許可を確かめず、履歴と JSON の取り込みを止める） */
  demo: boolean;
  /** 記録の置き場所を開く（拡張は IndexedDB、デモはメモリ） */
  openStore(now: number): Promise<Store>;
  /** ベクトルのない記事を埋め込むもの（拡張は transformers.js、お試しページは前もって作ったベクトルの表） */
  createEmbedder(onProgress: (p: EmbedProgress) => void): Embedder;
  /** 島を作り直すときの時刻（未指定なら Date.now()） */
  clock?(): number;
  /** 地図と設定の画面の上に出す帯 */
  banners?(): HTMLElement[];
  /** 設定画面の文言と操作の差し替え（お試し版。未指定なら拡張のまま） */
  settings?: SettingsOverrides;
  /** 最初の描画が終わったら一度だけ呼ぶ（お試しページの操作をつなぐ） */
  ready?(api: AppApi): void;
}

export interface SettingsOverrides {
  /** 「記録するサイト」の説明 */
  siteHelp?: string;
  /** 「データ」の説明 */
  dataHint?: string;
  /** 「埋め込みモデル」の説明 */
  modelNote?: string;
  /** 指定すると、記録のしかた・履歴の取り込み・JSON の読み込みを押せなくし、この理由を添える */
  lockedReason?: string;
  /** 「すべて削除する」の代わりに出す操作。run のあと、画面は記録を読み直して描き直す */
  reset?: { label: string; hint: string; done: string; run(): Promise<void> };
}

export interface AppApi {
  readonly store: Store;
  /** 記事を足したり消したりしたあとに呼ぶ。埋め込み → 島の作り直し → 描画 → 発見の知らせ（閉じるまで待つ） */
  refresh(): Promise<void>;
  /** 選ぶ島を変える（描き直しは render で） */
  select(themeId: string | null): void;
  render(): void;
}

const params = new URLSearchParams(location.search);
let host: AppHost;
let platform: Platform;
let DEMO = false;
let embedder: Embedder | null = null;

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
let app: HTMLElement;

/** 画面を起動する。失敗したら root に理由を出す */
export function startApp(h0: AppHost, root: HTMLElement): Promise<void> {
  host = h0;
  platform = h0.platform;
  DEMO = h0.demo;
  app = root;
  return boot().catch((e) => {
    console.error(e);
    app.replaceChildren(h("p", { class: "fatal" }, `学習マップを開けませんでした：${String(e)}`));
  });
}

const clock = () => host.clock?.() ?? Date.now();

function getEmbedder(): Embedder {
  embedder ??= host.createEmbedder((p) =>
    setStatus(`モデルを準備しています（初回のみ・約 135MB）… ${Math.round(p.loaded * 100)}%`, "busy"),
  );
  return embedder;
}

async function boot() {
  const nowParam = Number(params.get("now"));
  const now = params.has("now") && Number.isFinite(nowParam) ? nowParam : Date.now();
  const store = await host.openStore(now);
  state = {
    store,
    settings: DEFAULT_SETTINGS,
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
  // ここから先で失敗しても、タブと設定画面（書き出し・すべて削除）は使えるようにする
  await safely("記録を読み込めませんでした", reload);
  if (params.get("theme") === "largest" || DEMO) selectLargest();
  render();
  if (!DEMO) {
    await safely("サイトの許可を確かめられませんでした", refreshPermissions);
    render();
    await processPending();
  }
  host.ready?.({
    store,
    refresh: async () => {
      // 外で足した記事も埋め込みの対象にするため、先に読み直す
      await safely("記録を読み込めませんでした", reload);
      await processPending();
      await safely("知らせを表示できませんでした", flushDiscoveries);
    },
    select: (themeId) => {
      state.selectedId = themeId;
    },
    render: () => render(),
  });
  await safely("知らせを表示できませんでした", flushDiscoveries);
}

/** 失敗しても画面は描き、状態の欄に理由を出す */
async function safely(label: string, fn: () => Promise<unknown>): Promise<boolean> {
  try {
    await fn();
    return true;
  } catch (e) {
    console.error(e);
    setStatus(`${label}（${e instanceof Error ? e.message : String(e)}）`.slice(0, 300), "error");
    render();
    return false;
  }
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
  for (const site of state.settings.sites) if (!(await platform.hasSitePermission(site))) missing.push(site);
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
  const embedder = getEmbedder();
  const pending = state.articles.filter(
    (a) => a.vectorModel !== embedder.model || !isValidVector(a.vector, a.vectorModel),
  );
  if (pending.length === 0) {
    await rebuildAndRender();
    return;
  }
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
  const now = clock();
  state.now = now;
  await safely("島を作り直せませんでした", () => rebuild(state.store, { now, model: getEmbedder().model }));
  await safely("記録を読み込めませんでした", reload);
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
  if (focusedTheme) (app.querySelector(`[data-theme-id="${CSS.escape(focusedTheme)}"]`) as HTMLElement | null)?.focus();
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
  const out: HTMLElement[] = [...(host.banners?.() ?? [])];
  if (!DEMO && platform.isExtension && state.missingSites.length > 0) {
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
              await platform.requestSites(state.missingSites);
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
  const shown = shownWidths(viewportWidth());
  const chart = renderChart({
    width: W,
    height: H,
    scale: shown.chart / W,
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
      renderWeekly(buckets, state.themes, state.selectedId, shown.log),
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
            style: `--h:${safeHue(t.hue)}`,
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
    { class: "panel-body", style: `--h:${safeHue(t.hue)}` },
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
  const ov = host.settings ?? {};
  // お試し版などで押せない操作。見た目も無効にし、理由を添える
  const locked = ov.lockedReason !== undefined;
  const lockedNote = () => (locked ? h("p", { class: "locked" }, ov.lockedReason) : null);
  const reset = ov.reset;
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
    if (platform.isExtension && !(await platform.requestSites([host]))) {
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
        ov.siteHelp ?? "ここにあるサイトの記事だけを記録します。追加するときに Chrome が読み取りの許可を求めます。",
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
                  const recorded = state.articles.filter((a) => a.host === host);
                  // 記録も消すかを尋ねる（キャンセルなら記録は残し、これからの記録だけ止める）
                  const alsoDelete =
                    recorded.length > 0 &&
                    confirm(
                      `${host} を外します。このサイトの記録 ${recorded.length} 本も削除しますか？\n「キャンセル」を押すと、記録は残してこれからの記録だけを止めます。`,
                    );
                  await platform.removeSite(host);
                  await save({ sites: st.sites.filter((x) => x !== host) });
                  if (alsoDelete) {
                    await state.store.deleteArticles(recorded.map((a) => a.id));
                    await rebuildAndRender();
                    setStatus(`${host} の記録 ${recorded.length} 本を削除しました`);
                  }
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
      lockedNote(),
      toggle("記録する", st.enabled, (v) => save({ enabled: v }), locked),
      toggle(
        "読んだページの中のリンクを「次に読む」候補として覚える",
        st.collectLinks,
        (v) => save({ collectLinks: v }),
        locked,
      ),
      h(
        "label",
        { class: `row${locked ? " is-locked" : ""}` },
        h("span", {}, "「読んだ」とみなす滞在時間（秒）"),
        h("input", {
          type: "number",
          min: 0,
          max: 600,
          value: st.minDwellSec,
          disabled: locked,
          "aria-disabled": locked ? "true" : undefined,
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
      lockedNote(),
      h(
        "button",
        {
          class: "btn",
          disabled: !platform.isExtension || DEMO,
          onclick: async () => {
            if (!(await platform.requestHistory())) {
              setStatus("履歴の読み取りが許可されなかったので、取り込みませんでした。", "error");
              return;
            }
            let items: chrome.history.HistoryItem[];
            try {
              items = await platform.searchHistory(90);
            } finally {
              // 履歴の読み取りは取り込みの間だけ。終わったら権限を返す
              await platform.releaseHistory();
            }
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
        ov.dataHint ?? "記録はこの端末のブラウザの中（IndexedDB）にだけあります。外部に送ることはありません。",
      ),
      lockedNote(),
      h(
        "div",
        { class: "actions" },
        h("button", { class: "btn", onclick: doExport }, "JSON に書き出す"),
        h(
          "label",
          { class: "btn", "aria-disabled": DEMO ? "true" : undefined },
          "JSON から読み込む",
          h("input", {
            type: "file",
            accept: "application/json,.json",
            class: "visually-hidden",
            disabled: DEMO,
            onchange: doImport,
          }),
        ),
        reset
          ? h("button", { class: "btn", onclick: () => doReset(reset) }, reset.label)
          : h("button", { class: "btn danger", onclick: doDeleteAll }, "すべて削除する"),
      ),
      reset ? h("p", { class: "hint" }, reset.hint) : null,
    ),
    h(
      "section",
      { class: "card" },
      h("h2", {}, "埋め込みモデル"),
      h(
        "p",
        { class: "hint" },
        ov.modelNote ??
          "Xenova/multilingual-e5-small（約 135MB）をブラウザの中で動かします。初回だけ Hugging Face からモデルのファイルを取得し、以後はブラウザのキャッシュを使います。記事の内容はモデルの取得先にも送りません。",
      ),
    ),
  );
}

function toggle(label: string, value: boolean, onChange: (v: boolean) => void, disabled = false): HTMLElement {
  return h(
    "label",
    { class: `row${disabled ? " is-locked" : ""}` },
    h("span", {}, label),
    h("input", {
      type: "checkbox",
      role: "switch",
      checked: value,
      disabled,
      "aria-disabled": disabled ? "true" : undefined,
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
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  try {
    if (file.size > LIMITS.fileBytes) throw new Error("ファイルが大きすぎます（50MB まで）。");
    // 島（themes）は読み込まず、読み込んだ記事から作り直す
    const data = parseImport(await file.text());
    const merged = mergeArticles(await state.store.allArticles(), data.articles);
    await state.store.putArticles(merged);
    await reload();
    setStatus(`${data.articles.length} 本を読み込みました`);
    state.tab = "map";
    render();
    await processPending();
  } catch (err) {
    setStatus(err instanceof Error ? err.message : "読み込めませんでした。", "error");
  }
}

/** お試し版の「すべて削除する」の代わり（記録を元の状態に戻す） */
async function doReset(reset: NonNullable<SettingsOverrides["reset"]>) {
  await safely("元に戻せませんでした", async () => {
    await reset.run();
    await reload();
    state.now = clock();
    state.selectedId = null;
    selectLargest();
    setStatus(reset.done);
  });
  render();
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
// 字の大きさも表示の幅で変わるので、幅が大きく変わったときにも描き直す
function viewportWidth(): number {
  return document.documentElement.clientWidth || window.innerWidth;
}
const layoutKey = () => {
  const shown = shownWidths(viewportWidth());
  return `${chartSize(window.innerWidth).W}:${Math.round(shown.chart / 40)}:${Math.round(shown.log / 40)}`;
};
let lastLayout = layoutKey();
let resizeTimer: ReturnType<typeof setTimeout> | undefined;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const key = layoutKey();
    if (state && app && key !== lastLayout) {
      lastLayout = key;
      render();
    }
  }, 120);
});
