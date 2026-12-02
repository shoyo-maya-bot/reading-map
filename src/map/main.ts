// 拡張の学習マップ（map.html）の入口。画面の本体は app.ts、chrome.* に頼る部分は platform.ts
import { IdbStore } from "../lib/db";
import { TransformersEmbedder } from "../lib/transformersEmbedder";
import { startApp } from "./app";
import { h } from "./dom";
import { chromePlatform } from "./platform";

const platform = chromePlatform();
// ?demo=1: 拡張の中で、架空の記事のデモを開く（あなたの記録とは別の、メモリ上のデータ）
const DEMO = new URLSearchParams(location.search).has("demo");

startApp(
  {
    platform,
    demo: DEMO,
    async openStore(now) {
      if (!DEMO) return IdbStore.open();
      const { loadDemo } = await import("../demo/demo");
      return loadDemo(now);
    },
    createEmbedder: (onProgress) => new TransformersEmbedder(platform.assetUrl, onProgress),
    banners: () =>
      DEMO
        ? [h("p", { class: "banner demo" }, "架空の記事 46 本で作ったデモです。あなたの閲覧データは使っていません。")]
        : [],
  },
  document.getElementById("app") as HTMLElement,
);
