/**
 * 許可したサイトのページに差し込む関数（chrome.scripting.executeScript の func）。
 * 差し込むときに関数の中身だけが送られるので、外の変数や import は使えない。
 *
 * 1. タイトル・見出し・本文の冒頭・同じサイトへのリンクを取り出して返す
 * 2. 初回だけ、滞在時間とスクロール量を数える仕組みを置く（拡張の裏側にだけ送る）
 */
export function extractPage() {
  const clean = (s: string | null | undefined, max: number) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  const root =
    document.querySelector("article") ??
    document.querySelector("main") ??
    document.querySelector("[role=main]") ??
    document.body;
  const og = document.querySelector<HTMLMetaElement>('meta[property="og:title"]')?.content;
  const h1 = root.querySelector("h1")?.textContent ?? document.querySelector("h1")?.textContent;
  const title = clean(og || h1 || document.title, 200);
  const headings = Array.from(root.querySelectorAll("h1, h2, h3"))
    .map((h) => clean(h.textContent, 80))
    .filter((t) => t.length > 0)
    .slice(0, 30);
  // innerText は画面に出ている文字だけを返す（script や非表示の要素を含まない）ので、あえて使う
  // biome-ignore lint/performance/useDomNodeTextContent: 上のとおり
  const excerpt = clean((root as HTMLElement).innerText, 1200);
  const seen = new Set<string>();
  const links: { url: string; text: string }[] = [];
  for (const a of Array.from(document.querySelectorAll<HTMLAnchorElement>("a[href]"))) {
    if (links.length >= 80) break;
    let u: URL;
    try {
      u = new URL(a.href, location.href);
    } catch {
      continue;
    }
    if (u.hostname !== location.hostname) continue;
    u.hash = "";
    const key = u.toString();
    if (key === location.href.split("#")[0] || seen.has(key)) continue;
    seen.add(key);
    const text = clean(a.textContent, 120);
    if (text.length >= 8) links.push({ url: key, text });
  }

  const w = window as unknown as { __readingMapTracker?: boolean };
  if (!w.__readingMapTracker) {
    w.__readingMapTracker = true;
    let stopped = false;
    let url = location.href.split("#")[0];
    let visibleSince = document.visibilityState === "visible" ? Date.now() : 0;
    let pendingMs = 0;
    let maxDepth = 0;
    let timer: ReturnType<typeof setInterval> | undefined;
    // 拡張が「記録しない」と返したら（記録オフ・許可の取り消しなど）、数えるのをやめる。
    // 次にこのページへ差し込まれたときは、また新しく数え始める
    const stop = () => {
      stopped = true;
      clearInterval(timer);
      w.__readingMapTracker = false;
    };
    const depth = () => {
      const h = document.documentElement.scrollHeight - window.innerHeight;
      return h <= 0 ? 1 : Math.min(1, window.scrollY / h);
    };
    const take = () => {
      if (visibleSince) {
        pendingMs += Date.now() - visibleSince;
        visibleSince = document.visibilityState === "visible" ? Date.now() : 0;
      }
    };
    const flush = () => {
      if (stopped) return;
      take();
      if (pendingMs <= 0 && maxDepth <= 0) return;
      try {
        chrome.runtime
          .sendMessage({ type: "rm:dwell", url, dwellMs: pendingMs, scrollDepth: maxDepth })
          .then((res: { stop?: boolean } | undefined) => {
            if (res?.stop) stop();
          })
          .catch(stop);
      } catch {
        // 拡張が更新・削除されたあとは送れない
        stop();
      }
      pendingMs = 0;
    };
    window.addEventListener(
      "scroll",
      () => {
        if (!stopped) maxDepth = Math.max(maxDepth, depth());
      },
      { passive: true },
    );
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flush();
      else visibleSince = Date.now();
    });
    window.addEventListener("pagehide", flush);
    // 5 秒ごとに送る（ページを閉じる瞬間の送信は届かないことがあるため）。
    // ページ内遷移（SPA）で URL が変わったら前の記事の分を確定する
    timer = setInterval(() => {
      const now = location.href.split("#")[0];
      if (now !== url) {
        flush();
        url = now;
        maxDepth = 0;
      } else if (document.visibilityState === "visible") {
        flush();
      }
    }, 5000);
  }
  return { url: location.href, title, headings, excerpt, links };
}
