/**
 * 記事の状態。
 * - read: 読んだ（滞在時間かスクロール量が基準を超えた）
 * - skimmed: 開いたが読み切っていない（「次に読む」候補になる）
 * - seen: 読んだページの中で見かけたリンク（まだ開いていない。候補になる）
 */
export type ArticleStatus = "read" | "skimmed" | "seen";

export type ArticleSource = "visit" | "history" | "link" | "import" | "demo";

export interface Article {
  /** URL から作る安定した ID */
  id: string;
  url: string;
  host: string;
  title: string;
  headings: string[];
  /** 本文の冒頭（最大 1,000 字程度） */
  excerpt: string;
  status: ArticleStatus;
  source: ArticleSource;
  /** 最初に記録した時刻（ms） */
  firstSeenAt: number;
  /** 最後に開いた時刻（ms）。seen は未設定 */
  lastVisitAt?: number;
  /** 合計の滞在時間（ms） */
  dwellMs: number;
  /** 0〜1 のスクロール到達率 */
  scrollDepth: number;
  visits: number;
  /** 埋め込みベクトル（正規化済み）。未処理なら未設定 */
  vector?: number[];
  /** ベクトルを作ったモデルの名前（モデルを変えたら作り直す） */
  vectorModel?: string;
  /** 所属するテーマ（read のみ。候補は最寄りのテーマ） */
  themeId?: string;
}

export interface Theme {
  id: string;
  name: string;
  terms: string[];
  centroid: number[];
  memberIds: string[];
  discoveredAt: number;
  /** 色相（0〜359）。テーマの見分け用 */
  hue: number;
}

export interface Discovery {
  kind: "new-theme" | "level-up";
  themeId: string;
  themeName: string;
  level: number;
  at: number;
}

export interface Settings {
  /** 記録を有効にするか */
  enabled: boolean;
  /** 記録してよいホスト（完全一致。サブドメインは別のサイトとして扱う） */
  sites: string[];
  /** 「読んだ」とみなす滞在秒数 */
  minDwellSec: number;
  /** 「読んだ」とみなすスクロール到達率 */
  minScrollDepth: number;
  /** 読んだページの中のリンクを候補として覚えるか */
  collectLinks: boolean;
}

export interface ExportData {
  format: "reading-map";
  version: 1;
  exportedAt: string;
  settings: Settings;
  articles: Article[];
  themes: Theme[];
}
