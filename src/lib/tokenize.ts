/**
 * 見出しやタイトルから「テーマ名に使える語」を取り出す。
 * 形態素解析の辞書は持たず、ブラウザ標準の Intl.Segmenter と簡単な規則だけで行う。
 *  - 英字の技術語（Next.js, C#, GitHub Actions の各語など）は先に正規表現で取り出す
 *  - 日本語は Intl.Segmenter で区切り、漢字・カタカナが続く部分は複合語としてもつなげる
 *  - ありふれた語（入門・まとめ・方法・the・how など）は捨てる
 */

const JA_STOP = new Set([
  "こと",
  "もの",
  "ため",
  "これ",
  "それ",
  "よう",
  "とき",
  "場合",
  "方法",
  "入門",
  "解説",
  "まとめ",
  "使い方",
  "記事",
  "紹介",
  "実践",
  "基本",
  "基礎",
  "徹底",
  "完全",
  "ガイド",
  "初心者",
  "最初",
  "今回",
  "自分",
  "なぜ",
  "について",
  "やってみた",
  "してみた",
  "作成",
  "作り方",
  "超",
  "編",
  "前編",
  "後編",
  "第",
  "回",
  "章",
  "版",
  "年",
  "月",
  "日",
  "目次",
  "はじめに",
  "おわりに",
  "参考",
  "参考文献",
  "感想",
  "概要",
  "背景",
  "結論",
  "注意",
  "ポイント",
  "メモ",
  "コツ",
  "理由",
  "違い",
  "一覧",
  "以上",
  "以下",
  "手順",
  "準備",
  "環境",
  "導入",
  "設定",
  "利用",
  "使用",
  "対応",
  "機能",
  "全体",
  "簡単",
  "最新",
  "新しい",
  "処理",
  "起動",
  "考え方",
  "見極め",
  "流れ",
  "段取り",
  "場面",
  "原因",
  "対策",
  "仕組み",
  "意味",
]);

const EN_STOP = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "of",
  "to",
  "in",
  "on",
  "for",
  "with",
  "by",
  "from",
  "at",
  "as",
  "is",
  "are",
  "be",
  "it",
  "this",
  "that",
  "how",
  "what",
  "why",
  "when",
  "your",
  "you",
  "we",
  "our",
  "my",
  "using",
  "use",
  "guide",
  "tutorial",
  "introduction",
  "intro",
  "overview",
  "basics",
  "part",
  "tips",
  "best",
  "new",
  "vs",
  "about",
  "into",
  "getting",
  "started",
  "docs",
  "documentation",
  "reference",
  "example",
  "examples",
  "summary",
  "mdn",
  "zenn",
  "qiita",
  "web",
]);

const LATIN_RE = /[A-Za-z][A-Za-z0-9]*(?:[.+#-][A-Za-z0-9+#]+)*[+#]*/g;
const KANJI_KATAKANA_RE = /^[\p{Script=Han}\p{Script=Katakana}ー々]+$/u;
const HIRAGANA_ONLY_RE = /^[\p{Script=Hiragana}ー]+$/u;
const NUMERIC_RE = /^[0-9０-９.,]+$/;

let segmenter: Intl.Segmenter | null = null;
function getSegmenter(): Intl.Segmenter | null {
  if (segmenter) return segmenter;
  if (typeof Intl === "undefined" || typeof Intl.Segmenter !== "function") return null;
  segmenter = new Intl.Segmenter("ja", { granularity: "word" });
  return segmenter;
}

export interface Token {
  /** 比べるときの形（英字は小文字） */
  key: string;
  /** 表示するときの形 */
  surface: string;
}

/** 1 つの文から語を取り出す（重複あり） */
export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  const src = text.normalize("NFKC");
  // 1) 英字の技術語
  for (const m of src.matchAll(LATIN_RE)) {
    const surface = m[0].replace(/[.-]+$/, "");
    const key = surface.toLowerCase();
    if (key.length < 2 && !/^[a-z][+#]$/.test(key)) continue;
    if (EN_STOP.has(key)) continue;
    out.push({ key, surface });
  }
  // 2) 日本語（英字は空白に置き換えてから区切る）
  const rest = src.replace(LATIN_RE, " ");
  const seg = getSegmenter();
  const words: string[] = seg
    ? Array.from(seg.segment(rest))
        .filter((s) => s.isWordLike)
        .map((s) => s.segment)
    : rest.split(/[\s、。・,.!?！？「」『』（）()[\]【】:：/]+/);
  // 漢字・カタカナが続く部分を複合語にまとめる
  let run: string[] = [];
  const flush = () => {
    if (run.length >= 2) {
      const compound = run.join("");
      if (!JA_STOP.has(compound) && compound.length <= 12) out.push({ key: compound, surface: compound });
      // 3 語以上の複合語は、となりあう 2 語の組も出す（「状態管理ライブラリ比較」→「状態管理」など）
      if (run.length >= 3) {
        for (let i = 0; i + 1 < run.length; i++) {
          const pair = run[i] + run[i + 1];
          if (!JA_STOP.has(pair)) out.push({ key: pair, surface: pair });
        }
      }
    }
    run = [];
  };
  for (const w of joinKatakana(words)) {
    if (KANJI_KATAKANA_RE.test(w)) {
      run.push(w);
      if (isUsefulJa(w)) out.push({ key: w, surface: w });
    } else {
      // ひらがなを含む語（動詞・形容詞など）はテーマ名に向かないので使わない
      flush();
    }
  }
  flush();
  return out;
}

const KATAKANA_RE = /^[\p{Script=Katakana}ー]+$/u;

/** Intl.Segmenter はカタカナの外来語を分けることがある（ライフ／タイム）ので、続くカタカナはつなぐ */
function joinKatakana(words: string[]): string[] {
  const out: string[] = [];
  for (const w of words) {
    const last = out[out.length - 1];
    if (last !== undefined && KATAKANA_RE.test(w) && KATAKANA_RE.test(last)) out[out.length - 1] = last + w;
    else out.push(w);
  }
  return out;
}

function isUsefulJa(w: string): boolean {
  if (w.length < 2) return false;
  if (NUMERIC_RE.test(w)) return false;
  if (JA_STOP.has(w)) return false;
  if (HIRAGANA_ONLY_RE.test(w)) return false;
  return true;
}

/** 文の集まりから、出てきた語の集合（1 文書で 1 回だけ数える）を返す */
export function termSet(texts: string[]): Map<string, string> {
  const set = new Map<string, string>();
  for (const t of texts) for (const tok of tokenize(t)) if (!set.has(tok.key)) set.set(tok.key, tok.surface);
  return set;
}
