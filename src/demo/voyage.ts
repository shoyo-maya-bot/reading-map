import type { Store } from "../lib/db";
import type { Embedder } from "../lib/embedder";
import { embedPending, rebuild } from "../lib/pipeline";
import { mergeSettings } from "../lib/sites";
import type { Article } from "../lib/types";

const DAY = 24 * 60 * 60 * 1000;
export const WEEK = 7 * DAY;
/** お試しの航海は 8 週（航海日誌と同じ長さ） */
export const WEEKS = 8;

/** 第 week 週の終わりの時刻。第 WEEKS 週の終わりが now、第 0 週の終わりは航海の始まり */
export function weekEnd(now: number, week: number): number {
  return now - (WEEKS - week) * WEEK;
}

/** 記事を、開いた（見かけた）時刻で週に分ける。[0] が第 1 週。8 週より前の記事は第 1 週に入れる */
export function splitWeeks(articles: Article[], now: number): Article[][] {
  const weeks: Article[][] = Array.from({ length: WEEKS }, () => []);
  const start = weekEnd(now, 0);
  for (const a of articles) {
    const t = a.lastVisitAt ?? a.firstSeenAt;
    const w = Math.min(WEEKS, Math.max(1, Math.ceil((t - start) / WEEK)));
    weeks[w - 1].push(a);
  }
  for (const list of weeks) list.sort((a, b) => (a.lastVisitAt ?? a.firstSeenAt) - (b.lastVisitAt ?? b.firstSeenAt));
  return weeks;
}

/**
 * お試しページの「航海」。架空の記事を 1 週ずつ記録に足していく。
 * 埋め込みと島づくりは拡張と同じ embedPending → rebuild で行う（画面からは AppApi.refresh 経由）。
 */
export class Voyage {
  /** いま何週目まで読んだか（0〜WEEKS） */
  week = 0;
  busy = false;
  private weeks: Article[][];

  /**
   * @param articles ベクトルを持たない記事（埋め込みは embedder に任せる）
   * @param sites 設定の「記録するサイト」
   */
  constructor(
    readonly store: Store,
    articles: Article[],
    readonly now: number,
    private sites: string[],
  ) {
    this.weeks = splitWeeks(
      articles.map(({ vector: _v, vectorModel: _m, themeId: _t, ...rest }) => rest),
      now,
    );
  }

  /** 第 week 週に読む記事（1 始まり） */
  articlesOf(week: number): Article[] {
    return this.weeks[week - 1] ?? [];
  }

  /** 島づくりに使う時刻（いまの週の終わり） */
  clock(): number {
    return weekEnd(this.now, this.week);
  }

  get done(): boolean {
    return this.week >= WEEKS;
  }

  /** 記録を空にして、航海の始まりに戻る */
  async reset(): Promise<void> {
    await this.store.clear();
    await this.store.setMeta("settings", mergeSettings({ sites: this.sites }));
    this.week = 0;
  }

  /** 次の週の記事を記録に足す（島はまだ作り直さない）。足した記事を返す */
  async addNextWeek(): Promise<Article[]> {
    if (this.done) return [];
    this.week++;
    const list = this.articlesOf(this.week).map((a) => structuredClone(a));
    await this.store.putArticles(list);
    return list;
  }

  /**
   * 画面を出さずに、指定の週まで進める（最初の表示と「最後の週まで」で使う）。
   * 途中の週の知らせ（新大陸発見・レベルアップ）は捨て、最後の週の分だけ残す。
   */
  async sailTo(target: number, embedder: Embedder): Promise<void> {
    while (this.week < Math.min(target, WEEKS)) {
      await this.store.setMeta("discoveries", []);
      await this.addNextWeek();
      await embedPending(this.store, embedder);
      await rebuild(this.store, { now: this.clock(), model: embedder.model });
    }
  }
}
