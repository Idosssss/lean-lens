import { mask } from "./scan";
import { GLOSSARY_SYMBOLS } from "./glossary";

/** A light tokenizer for display. Lean has no official grammar for the web; this one is honest about being cosmetic. */

/** `ident` and `type` are both names (a `type` starts with a capital: `Nat.Prime`, `Finset`); links and hovers treat them alike. */
export type TokenClass = "kw" | "tactic" | "type" | "num" | "comment" | "string" | "sorry" | "ident" | "sym" | "plain";

/** Names a reader can follow: identifiers, whether or not they look like types. */
export const isName = (cls: string): boolean => cls === "ident" || cls === "type";

export interface Token {
  start: number;
  end: number;
  cls: TokenClass;
}

const KEYWORDS = new Set([
  "theorem", "lemma", "def", "abbrev", "instance", "structure", "class", "inductive", "coinductive", "axiom", "opaque", "example",
  "where", "by", "fun", "λ", "let", "have", "show", "from", "match", "with", "if", "then", "else", "do", "return", "at",
  "calc", "suffices", "generalizing", "termination_by", "decreasing_by", "deriving", "namespace", "section", "end", "open",
  "variable", "universe", "private", "protected", "noncomputable", "partial", "mutual", "import", "public", "module", "local",
  "notation", "infix", "infixl", "infixr", "prefix", "macro", "syntax", "set_option", "attribute", "in", "Type", "Prop", "Sort",
]);

/** Tactics, coloured apart from the declaration keywords so a proof's steps stand out. */
const TACTICS = new Set([
  "intro", "intros", "exact", "apply", "refine", "rw", "rwa", "simp", "simp_all", "simpa", "omega", "linarith", "nlinarith",
  "induction", "cases", "rcases", "obtain", "use", "constructor", "unfold", "norm_num", "ring", "ring_nf", "decide", "aesop",
  "grind", "by_cases", "by_contra", "contradiction", "exfalso", "specialize", "rfl", "trivial", "assumption", "exists", "left",
  "right", "ext", "funext", "positivity", "gcongr", "field_simp", "push_neg", "tauto", "infer_instance", "native_decide",
  "exact_mod_cast", "push_cast", "norm_cast", "subst", "rintro", "refine'", "congr", "convert", "calc", "change", "set",
  "filter_upwards", "nth_rewrite", "conv", "first", "repeat", "try", "all_goals", "any_goals", "split", "absurd", "symm",
  "trans", "exists_prop", "polyrith", "bound", "fin_cases", "interval_cases", "choose", "lift", "zify", "qify", "norm_num1",
]);

const NUMBER = /(?<![\p{L}\p{N}_'.₀-₉])\d+(?:\.\d+)?(?![\p{L}\p{N}_])/gu;

const WORD = /[\p{L}_][\p{L}\p{N}_'!?₀-₉ₐ-ₜᵢ-ᵪ.]*/gu;

// Longest symbols first, so `∀ᶠ` wins over `∀`.
const SYMBOLS = new RegExp(
  [...GLOSSARY_SYMBOLS].sort((a, b) => b.length - a.length).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"),
  "gu",
);

export function tokenize(src: string): Token[] {
  const { comments, code } = mask(src);
  const tokens: Token[] = [];
  for (const c of comments) tokens.push({ start: c.start, end: c.end, cls: "comment" });
  // Strings: masked code keeps the quotes.
  for (let i = 0; i < code.length; i++) {
    if (code[i] === '"' && src[i] === '"') {
      const j = code.indexOf('"', i + 1);
      if (j === -1) break;
      tokens.push({ start: i, end: j + 1, cls: "string" });
      i = j;
    }
  }
  for (const m of code.matchAll(WORD)) {
    const w = m[0];
    const start = m.index ?? 0;
    const end = start + w.length;
    if (w === "sorry" || w === "admit") tokens.push({ start, end, cls: "sorry" });
    else if (KEYWORDS.has(w)) tokens.push({ start, end, cls: "kw" });
    else if (TACTICS.has(w)) tokens.push({ start, end, cls: "tactic" });
    else tokens.push({ start, end, cls: /^\p{Lu}/u.test(w) ? "type" : "ident" });
  }
  // Numbers standing on their own (`2 ^ 31`, `0.5`); digits inside a name belong to the name.
  for (const m of code.matchAll(NUMBER)) {
    const start = m.index ?? 0;
    tokens.push({ start, end: start + m[0].length, cls: "num" });
  }
  for (const m of code.matchAll(SYMBOLS)) {
    const start = m.index ?? 0;
    tokens.push({ start, end: start + m[0].length, cls: "sym" });
  }
  tokens.sort((a, b) => a.start - b.start);
  // Drop overlaps (a keyword inside a comment cannot happen on masked code, but be safe).
  const out: Token[] = [];
  let last = -1;
  for (const t of tokens) {
    if (t.start >= last) {
      out.push(t);
      last = t.end;
    }
  }
  return out;
}

export interface Segment {
  text: string;
  cls: TokenClass;
  /** Ids of highlight ranges covering this segment. */
  marks: number[];
}

/** Split source into lines of segments, cutting at token and highlight boundaries. */
export function segmentLines(src: string, ranges: { start: number; end: number; id: number }[]): Segment[][] {
  const tokens = tokenize(src);
  const cuts = new Set<number>([0, src.length]);
  for (const t of tokens) {
    cuts.add(t.start);
    cuts.add(t.end);
  }
  for (const r of ranges) {
    cuts.add(r.start);
    cuts.add(r.end);
  }
  for (let i = 0; i < src.length; i++) if (src[i] === "\n") {
    cuts.add(i);
    cuts.add(i + 1);
  }
  const points = [...cuts].filter((p) => p >= 0 && p <= src.length).sort((a, b) => a - b);
  const lines: Segment[][] = [[]];
  let ti = 0;
  for (let k = 0; k + 1 < points.length; k++) {
    const a = points[k];
    const b = points[k + 1];
    const text = src.slice(a, b);
    if (text === "\n") {
      lines.push([]);
      continue;
    }
    while (ti < tokens.length && tokens[ti].end <= a) ti++;
    const tok = tokens[ti] && tokens[ti].start <= a && tokens[ti].end >= b ? tokens[ti] : null;
    const marks = ranges.filter((r) => r.start <= a && r.end >= b).map((r) => r.id);
    lines[lines.length - 1].push({ text, cls: tok?.cls ?? "plain", marks });
  }
  return lines;
}

/** Locate an exact snippet inside the source, preferring a match inside [from, to). */
export function locate(src: string, snippet: string, from = 0, to = src.length): { start: number; end: number } | null {
  const s = snippet.trim();
  if (!s) return null;
  let i = src.indexOf(s, from);
  if (i === -1 || i >= to) i = src.indexOf(s);
  if (i === -1) {
    // Tolerate differences in whitespace only.
    const pattern = s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    const m = new RegExp(pattern).exec(src);
    if (!m) return null;
    return { start: m.index, end: m.index + m[0].length };
  }
  return { start: i, end: i + s.length };
}
