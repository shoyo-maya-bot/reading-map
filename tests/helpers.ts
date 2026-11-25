import { HashEmbedder } from "../src/lib/embedder";
import { articleId } from "../src/lib/sites";
import type { Article } from "../src/lib/types";

export const DAY = 24 * 60 * 60 * 1000;
export const NOW = Date.UTC(2026, 10, 20, 3, 0, 0);

let n = 0;
export function makeArticle(title: string, headings: string[] = [], extra: Partial<Article> = {}): Article {
  n++;
  const url = `https://notes.example.com/articles/t${n}`;
  return {
    id: articleId(url),
    url,
    host: "notes.example.com",
    title,
    headings,
    excerpt: "",
    status: "read",
    source: "visit",
    firstSeenAt: NOW - DAY,
    lastVisitAt: NOW - DAY,
    dwellMs: 60_000,
    scrollDepth: 1,
    visits: 1,
    ...extra,
  };
}

/** テスト用の偽の埋め込み（語のハッシュ）。本物のモデルの代わり */
export const fakeEmbedder = new HashEmbedder(256);

export async function withVectors(list: Article[]): Promise<Article[]> {
  const vs = await fakeEmbedder.embed(list.map((a) => [a.title, ...a.headings].join(" ")));
  return list.map((a, i) => ({ ...a, vector: vs[i], vectorModel: fakeEmbedder.model }));
}

/** 架空の 3 テーマ（React / Rust / Docker）の記事 */
export function threeTopics(): Article[] {
  const react = [
    ["React の状態管理 入門", ["React", "状態管理", "useState"]],
    ["React Hooks と状態管理", ["React", "useReducer", "状態管理"]],
    ["React Context の再描画", ["React", "Context", "状態管理"]],
    ["React コンポーネント設計", ["React", "状態管理", "コンポーネント"]],
  ];
  const rust = [
    ["Rust の所有権と借用", ["Rust", "所有権", "借用"]],
    ["Rust のライフタイム", ["Rust", "借用", "ライフタイム"]],
    ["Rust のトレイト", ["Rust", "トレイト", "所有権"]],
    ["Rust のエラー処理", ["Rust", "Result", "借用"]],
  ];
  const docker = [
    ["Docker のマルチステージビルド", ["Docker", "コンテナ", "イメージ"]],
    ["Docker Compose の使い方", ["Docker", "コンテナ", "Compose"]],
    ["コンテナのヘルスチェック", ["Docker", "コンテナ", "監視"]],
    ["Docker イメージを小さく", ["Docker", "コンテナ", "イメージ"]],
  ];
  return [...react, ...rust, ...docker].map(([t, h]) => makeArticle(t as string, h as string[]));
}
