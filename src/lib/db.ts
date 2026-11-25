import { mergeSettings } from "./sites";
import type { Article, Discovery, Settings, Theme } from "./types";
import { sanitizeThemes } from "./validate";

/** データの置き場所。拡張では IndexedDB、デモではメモリ */
export interface Store {
  allArticles(): Promise<Article[]>;
  getArticle(id: string): Promise<Article | undefined>;
  putArticles(list: Article[]): Promise<void>;
  deleteArticles(ids: string[]): Promise<void>;
  getMeta<T>(key: MetaKey): Promise<T | undefined>;
  setMeta<T>(key: MetaKey, value: T): Promise<void>;
  clear(): Promise<void>;
}

export type MetaKey = "themes" | "discoveries" | "settings";

export async function loadSettings(store: Store): Promise<Settings> {
  return mergeSettings(await store.getMeta<Partial<Settings>>("settings"));
}
/** 保存済みの島。形が壊れていたら空を返す（呼び出し側が作り直す） */
export async function loadThemes(store: Store): Promise<Theme[]> {
  return sanitizeThemes(await store.getMeta<unknown>("themes"));
}
export async function loadDiscoveries(store: Store): Promise<Discovery[]> {
  return (await store.getMeta<Discovery[]>("discoveries")) ?? [];
}

const DB_NAME = "reading-map";
const DB_VERSION = 1;

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export function openIdb(factory: IDBFactory = indexedDB, name = DB_NAME): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = factory.open(name, DB_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains("articles")) {
        const s = db.createObjectStore("articles", { keyPath: "id" });
        s.createIndex("status", "status");
      }
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export class IdbStore implements Store {
  constructor(private db: IDBDatabase) {}

  static async open(factory?: IDBFactory, name?: string): Promise<IdbStore> {
    return new IdbStore(await openIdb(factory, name));
  }

  async allArticles(): Promise<Article[]> {
    const tx = this.db.transaction("articles", "readonly");
    return req(tx.objectStore("articles").getAll() as IDBRequest<Article[]>);
  }
  async getArticle(id: string): Promise<Article | undefined> {
    const tx = this.db.transaction("articles", "readonly");
    return req(tx.objectStore("articles").get(id) as IDBRequest<Article | undefined>);
  }
  async putArticles(list: Article[]): Promise<void> {
    if (list.length === 0) return;
    const tx = this.db.transaction("articles", "readwrite");
    const s = tx.objectStore("articles");
    for (const a of list) s.put(a);
    await done(tx);
  }
  async deleteArticles(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const tx = this.db.transaction("articles", "readwrite");
    const s = tx.objectStore("articles");
    for (const id of ids) s.delete(id);
    await done(tx);
  }
  async getMeta<T>(key: MetaKey): Promise<T | undefined> {
    const tx = this.db.transaction("meta", "readonly");
    return req(tx.objectStore("meta").get(key) as IDBRequest<T | undefined>);
  }
  async setMeta<T>(key: MetaKey, value: T): Promise<void> {
    const tx = this.db.transaction("meta", "readwrite");
    tx.objectStore("meta").put(value, key);
    await done(tx);
  }
  async clear(): Promise<void> {
    const tx = this.db.transaction(["articles", "meta"], "readwrite");
    tx.objectStore("articles").clear();
    tx.objectStore("meta").clear();
    await done(tx);
  }
}

export class MemoryStore implements Store {
  private articles = new Map<string, Article>();
  private meta = new Map<string, unknown>();

  async allArticles(): Promise<Article[]> {
    return [...this.articles.values()].map((a) => structuredClone(a));
  }
  async getArticle(id: string): Promise<Article | undefined> {
    const a = this.articles.get(id);
    return a ? structuredClone(a) : undefined;
  }
  async putArticles(list: Article[]): Promise<void> {
    for (const a of list) this.articles.set(a.id, structuredClone(a));
  }
  async deleteArticles(ids: string[]): Promise<void> {
    for (const id of ids) this.articles.delete(id);
  }
  async getMeta<T>(key: MetaKey): Promise<T | undefined> {
    const v = this.meta.get(key);
    return v === undefined ? undefined : (structuredClone(v) as T);
  }
  async setMeta<T>(key: MetaKey, value: T): Promise<void> {
    this.meta.set(key, structuredClone(value));
  }
  async clear(): Promise<void> {
    this.articles.clear();
    this.meta.clear();
  }
}
