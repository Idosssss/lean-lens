/**
 * Lean → LaTeX by rules, with no AI: instant, free and repeatable.
 *
 * A small Pratt parser for the term syntax that statements use (binders, logic, relations,
 * arithmetic, sets, big operators, application, dot notation), and a printer with a table of
 * Mathlib names (Nat.Prime, Finset.range, Real.sqrt, Filter.Tendsto, …). Anything it does not
 * understand is printed as code, never guessed, and counted, so a page can say how sure it is.
 */

/* ---------------- Tokens ---------------- */

import { table } from "./table";
import MINED from "@/data/mathlib-notation.json";

/** `pre`: an operator written against the term after it (`↿f`), so it applies to that term. */
type Tok = { t: "id" | "num" | "op" | "open" | "close" | "str"; v: string; pre?: boolean; post?: boolean };

/** Symbols that are terms (`·`, `∅`, `⊤`) or that close one (`⁻¹`, `ᶜ`): after them an operator sits between or after, never before. */
const TERM_OPS = new Set(["·", "∅", "⊤", "⊥", "∞", "⁻¹", "ᶜ", "!", "⁺", "†", "′"]);

/** Operators after which a new term starts, so `.name` there is a leading-dot name, not a field. */
const STARTS_TERM = new Set([",", "<|", "|>", ":=", "=", "≠", "→", "↦", "=>", "∘", ":", "↔", "∧", "∨", "¬"]);

const OPS = [
  "++", "←", "→", "↔", "↦", "=>", "<|", "|>", ":=", "∘", "≤", "≥", "≠", "<", ">", "=", "∣", "∈", "∉", "⊆", "⊂", "⊇", "⊃", "∩", "∪", "\\",
  "∧", "∨", "¬", "+", "-", "*ᵥ", "ᵥ*", "*", "/", "%", "^", "•", "×ˢ", "×", "!", "↑", "⁻¹", "ᶜ", "''", "⁻¹'", ",", ":", "|", "‖", "⌊", "⌋", "⌈", "⌉", "⟦", "⟧",
  "⊓", "⊔", "∑ᶠ", "∏ᶠ", "∀ᶠ", "∃ᶠ", "∀ᵐ", "∃ᵐ", "∀", "∃!", "∃", "∑", "∏", "⋃₀", "⋂₀", "⋃", "⋂", "⨆", "⨅", "λ", "⟪", "⟫", "†", "//", "↥", "⇑", "√", "·", "'", "≡", "∅", "⊤", "⊥", "∞", "⁺", "≃", "≅", "∑'", "∏'", "∫⁻", "∫", "∂", "#", "@", "..", ".",
];

/**
 * Operators, longest first (in code points), so `∑'` is not read as `∑` then `'`. Built once:
 * each entry keeps its code points so matching compares characters without making substrings.
 */
const OPS_LONGEST: { op: string; cps: string[] }[] = OPS.map((op) => ({ op, cps: Array.from(op) })).sort((a, b) => b.cps.length - a.cps.length);

const ID_START = /[\p{L}_]/u;
const ID_PART = /[\p{L}\p{N}_'!?₀-₉ₐ-ₜᵢ-ᵪ]/u;

/**
 * `let x : T := v` (or `letI := i`) ends at the end of its line; the statement goes on below it.
 * Spaces are collapsed before parsing, so that line break is kept as the `;` Lean also accepts.
 */
function letLines(src: string): string {
  if (!/\b(?:let|letI|haveI)\b/.test(src)) return src;
  const lines = src.split("\n");
  const indent = (l: string) => /^\s*/.exec(l)![0].length;
  const ends = new Set<number>();
  for (let k = 0; k < lines.length; k++) {
    const own = /^\s*(?:let|letI|haveI)\b/.test(lines[k]);
    if (!own && !/\b(?:let|letI|haveI)\b[^;]*:=/.test(lines[k])) continue;
    if (/:=[^;]*;/.test(lines[k])) continue; // already ended by `;` on its line
    // A `let` that starts its line runs on over the lines indented deeper than it;
    // one in the middle of a line (`: let v := e`) ends with that line.
    let last = k;
    if (own) {
      // The first line was cut out of its line, so its indentation is gone: it stands at the
      // statement's own margin, the least indentation of the lines below it.
      const below = lines.slice(1).filter((l) => l.trim()).map(indent);
      const at = k === 0 ? (below.length ? Math.min(...below) : 0) : indent(lines[k]);
      while (last + 1 < lines.length && (lines[last + 1].trim() === "" || indent(lines[last + 1]) > at)) last++;
    }
    if (last + 1 < lines.length) ends.add(last);
  }
  return lines.map((l, k) => (ends.has(k) ? `${l} ;` : l)).join("\n");
}

/** Bold letters stand for the set ℕ, ℤ, ℚ or ℝ inside a larger number type; GREEK writes them as usual. */
const IMAGE: Record<string, string> = { ℕ: "𝐍", ℤ: "𝐙", ℚ: "𝐐", ℝ: "𝐑" };

function tokenize(source: string): Tok[] {
  // The image of ℚ in ℝ is what a paper calls ℚ.
  const text = source.replace(/\bSet\.range\s*\(\s*\(?↑\)?\s*:\s*([ℕℤℚℝ])\s*→\s*[ℤℚℝℂ]\s*\)/g, (_, n: string) => IMAGE[n]);
  // By code point, not UTF-16 unit: 𝓝, 𝔼, 𝟙 and other symbols outside the BMP are one character.
  const src = Array.from(text);
  const from = (i: number, j: number) => src.slice(i, j).join("");
  const matchesAt = (cps: string[], i: number) => {
    for (let k = 0; k < cps.length; k++) if (src[i + k] !== cps[k]) return false;
    return true;
  };
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    // Each special form below is tried only when its first character matches: building the
    // substrings at every position was most of the translator's time.
    // `Type*` and `Sort*` are one word, not a product.
    const typeStar = c === "T" || c === "S" ? /^(Type|Sort)\*/.exec(from(i, i + 5)) : null;
    if (typeStar) {
      out.push({ t: "id", v: typeStar[1] });
      i += 5;
      continue;
    }
    // !![a, b; c, d]: a matrix written row by row.
    if (c === "!" && src[i + 1] === "!" && src[i + 2] === "[") {
      out.push({ t: "op", v: "!![" });
      i += 3;
      continue;
    }
    // f^[n]: f iterated n times (derivative^[k] is the k-th derivative). One token, so `[n]` is not a list.
    if (c === "^" && src[i + 1] === "[") {
      out.push({ t: "op", v: "^[" });
      i += 2;
      continue;
    }
    // R[X]: the polynomial ring, written right after a name.
    if (c === "[" && from(i, i + 3) === "[X]" && i > 0 && !/\s/.test(src[i - 1]) && out.length && out[out.length - 1].t === "id") {
      out.push({ t: "op", v: "[X]" });
      i += 3;
      continue;
    }
    // f =o[l] g, f =O[l] g, f ~[l] g, s ≤ᶠ[l] t, f =ᶠ[l] g: a relation along a filter.
    const along = "=~≤≥<⟂".includes(c) ? /^(=o|=O|=Θ|~|=ᶠ|≤ᶠ|≥ᶠ|<ᶠ|⟂ᵢ|=ᵐ|≤ᵐ)\[/.exec(from(i, i + 4)) : null;
    if (along) {
      out.push({ t: "op", v: `${along[1]}[` });
      i += Array.from(along[0]).length;
      continue;
    }
    // CSLib's relations between states of transition systems: s ≤[lts] t (similarity), s ≤≥[lts] t,
    // s ~tr[lts] t (trace equivalence), s ≈[lts] t (weak bisimilarity), a ≡[r] b (a congruence).
    // Written with no space before the bracket, which keeps `x ≤ [a]` (a list) apart.
    const sysRel = "≤~≈≡".includes(c) ? /^(≤≥|~tr|≈|≤|≡)\[/.exec(from(i, i + 4)) : null;
    if (sysRel) {
      out.push({ t: "op", v: `${sysRel[1]}[` });
      i += Array.from(sysRel[0]).length;
      continue;
    }
    // a ≡ b [MOD n], [ZMOD n], [PMOD p]: the modulus, as one token.
    const mod = c === "[" ? /^\[(MOD|ZMOD|PMOD|SMOD)\b/.exec(from(i, i + 6)) : null;
    if (mod) {
      out.push({ t: "op", v: "MOD[" });
      i += Array.from(mod[0]).length;
      continue;
    }
    // 𝓝[>] a, 𝓝[≠] a, 𝓝[s] a: a neighbourhood within a set, as one name.
    const within = c === "𝓝" ? /^𝓝\[([^\]]*)\]/u.exec(from(i, i + 30)) : null;
    if (within) {
      out.push({ t: "id", v: `𝓝[${within[1].trim()}]` });
      i += Array.from(within[0]).length;
      continue;
    }
    // Structure-preserving maps read as maps: G →* H, R →+* S, M →ₗ[R] N, E ≃L[𝕜] F.
    const hom = c === "→" || c === "≃" ? /^(→|≃)(\+\*|\*₀|\*|\+|ₙ\*|ₙ\+|o|r)?((ₗ|L|ₐ|ₗᵢ|SL|ᵃ)\[[^\]]*\])?/.exec(from(i, i + 24)) : null;
    if (hom && (hom[2] || hom[3])) {
      out.push({ t: "op", v: hom[1] });
      i += Array.from(hom[0]).length;
      continue;
    }
    if (c === '"') {
      const j = src.indexOf('"', i + 1);
      out.push({ t: "str", v: from(i, j < 0 ? src.length : j + 1) });
      i = j < 0 ? src.length : j + 1;
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j]) && !(src[j] === "." && !/[0-9]/.test(src[j + 1] ?? ""))) j++;
      // Scientific notation: 1.7788e-12 is one number, not 1.7788 · e − 12.
      const exp = /^[eE][-+]?[0-9]+/.exec(from(j, Math.min(src.length, j + 8)));
      if (exp && !ID_START.test(src[j + exp[0].length] ?? "")) j += exp[0].length;
      out.push({ t: "num", v: from(i, j) });
      i = j;
      continue;
    }
    // ℝ≥0, ℝ≥0∞, ℚ≥0 are names of types, not "ℝ ≥ 0".
    if ((c === "ℝ" || c === "ℚ") && src[i + 1] === "≥" && src[i + 2] === "0") {
      const n = c === "ℝ" && src[i + 3] === "∞" ? 4 : 3;
      out.push({ t: "id", v: from(i, i + n) });
      i += n;
      continue;
    }
    // ℕ+ (the positive naturals) is a type's name when nothing follows the "+" that it could add.
    if (c === "ℕ" && src[i + 1] === "+" && !/^\s*[\p{L}\p{N}(_↑]/u.test(from(i + 2, i + 6))) {
      out.push({ t: "id", v: "ℕ+" });
      i += 2;
      continue;
    }
    // ℕ∞ (naturals with infinity) and ℕ∞ω (with a further top): one name each.
    if (c === "ℕ" && src[i + 1] === "∞") {
      const n = src[i + 2] === "ω" ? 3 : 2;
      out.push({ t: "id", v: from(i, i + n) });
      i += n;
      continue;
    }
    if (c === "λ" && !ID_PART.test(src[i + 1] ?? "")) {
      out.push({ t: "op", v: "λ" });
      i++;
      continue;
    }
    const prev = out[out.length - 1];
    if (c === "." && ID_START.test(src[i + 1] ?? "") && (!prev || prev.t === "open" || (prev.t === "op" && (STARTS_TERM.has(prev.v) || (!prev.post && !TERM_OPS.has(prev.v) && prev.v !== "."))))) {
      i++;
      continue;
    }
    // (x i)ᶜ: a complement after a bracket. ᶜ is a letter to Unicode, so it would start a name.
    if (c === "ᶜ" && prev?.t === "close") {
      out.push({ t: "op", v: "ᶜ" });
      i++;
      continue;
    }
    // 𝟙 X (the identity morphism) and 𝟙_ C (the tensor unit): names, though 𝟙 is a digit to Unicode.
    if (c === "𝟙" || c === "𝟭") {
      const unit = c === "𝟙" && src[i + 1] === "_";
      out.push({ t: "id", v: unit ? "𝟙_" : c });
      i += unit ? 2 : 1;
      continue;
    }
    // Mathlib's notation for calculus on manifolds: CMDiffAt[s] n f x, MDiff f, mfderiv% f x, T% σ.
    // A `[`-form keeps its bracket for the parser; `T%` (a section seen as a map) is read past.
    const geo = /^(CMDiffAt|CMDiff|MDiffAt|MDiff|mfderiv|HasMFDerivAt|tangentMap|UniqueMDiffAt|UniqueMDiff|TangentSpace|T)(\[|%)/.exec(from(i, i + 16));
    if (geo && (i === 0 || !ID_PART.test(src[i - 1])) && (geo[2] === "%" ? geo[1] !== "UniqueMDiff" && geo[1] !== "UniqueMDiffAt" && !/^C?MDiff/.test(geo[1]) : !["TangentSpace", "T"].includes(geo[1]))) {
      if (geo[1] === "T") i += 2;
      else if (geo[2] === "%") {
        out.push({ t: "id", v: `${geo[1]}%` });
        i += geo[0].length;
      } else {
        out.push({ t: "id", v: `${geo[1]}[` });
        i += geo[1].length;
      }
      continue;
    }
    // r on f (Function.onFun): the relation r between the values of f. A word, so only between two terms.
    if (c === "o" && from(i, i + 3) === "on " && i > 0 && src[i - 1] === " ") {
      const before = out[out.length - 1];
      const next = src[i + 3] ?? " ";
      if (before && (before.t === "id" || before.t === "close") && (ID_START.test(next) || next === "(")) {
        out.push({ t: "op", v: "on" });
        i += 2;
        continue;
      }
    }
    // X⟦n⟧ (an object shifted n times) and f⟦n⟧' (a morphism shifted): `⟦` written against what it shifts.
    if (c === "⟦" && i > 0 && !/\s/.test(src[i - 1]) && out.length && ["id", "close", "num"].includes(out[out.length - 1].t)) {
      out.push({ t: "op", v: "⟦shift" });
      i++;
      continue;
    }
    if (c === "⟧" && src[i + 1] === "'") {
      out.push({ t: "op", v: "⟧'" });
      i += 2;
      continue;
    }
    // C(X, Y), C₀(X, Y), C_c(X, Y) (continuous maps) and 𝓘(𝕜, E) (a model with corners): a name written
    // against its bracket, which Mathlib reserves for these notations.
    const tight = c === "C" || c === "𝓘" ? /^(C|C₀|C_c|Cᵇ|𝓘)\(/u.exec(from(i, i + 5)) : null;
    if (tight && (i === 0 || !ID_PART.test(src[i - 1]))) {
      out.push({ t: "id", v: `${tight[1]}(` });
      i += Array.from(tight[1]).length;
      continue;
    }
    // ∠ A B C: the angle at B, written as a function of three points.
    if (c === "∠") {
      out.push({ t: "id", v: "∠" });
      i++;
      continue;
    }
    // l[i], l[i]?, l[i]!: an entry of a list or array, `[` written right against what it indexes.
    // Only after a lower-case name or a bracket: ℍ[R,c₁,c₂] and MeasurableSet[m] are notations of their own.
    const indexed = out[out.length - 1];
    if (c === "[" && i > 0 && !/\s/.test(src[i - 1]) && indexed && ((indexed.t === "id" && !indexed.v.endsWith("[") && /^\p{Ll}/u.test(indexed.v.replace(/^.*\./, ""))) || indexed.t === "close") && from(i, i + 3) !== "[X]") {
      out.push({ t: "op", v: "[idx" });
      i++;
      continue;
    }
    if (ID_START.test(c) || c === "«") {
      let j = i;
      // Dotted names: Nat.Prime, s.card, h.2 (a number after a dot is a projection).
      while (j < src.length) {
        if (src[j] === "«") {
          const k = src.indexOf("»", j);
          j = k < 0 ? src.length : k + 1;
        } else if (ID_PART.test(src[j])) j++;
        else if (src[j] === "." && src[j + 1] === "{") {
          // Cardinal.{u}: a universe level, not part of the mathematics
          const k = src.indexOf("}", j);
          const name = from(i, j);
          j = k < 0 ? src.length : k + 1;
          out.push({ t: "id", v: name });
          i = j;
          j = -1;
          break;
        }
        else if (src[j] === "." && (ID_START.test(src[j + 1] ?? "") || /[0-9]/.test(src[j + 1] ?? ""))) j++;
        else break;
      }
      if (j < 0) continue; // a universe level ended the name and was skipped
      out.push({ t: "id", v: from(i, j) });
      i = j;
      continue;
    }
    if ("([{⟨⦃".includes(c)) {
      out.push({ t: "open", v: c });
      i++;
      continue;
    }
    if (")]}⟩⦄".includes(c)) {
      out.push({ t: "close", v: c });
      i++;
      continue;
    }
    /**
     * Where a symbol stands decides its role. Where a term is expected (at the start, after `(` or
     * after another operator) it applies to what follows: `¬□φ`, `(⨁ f)`. Written against the term
     * before it with no term right after, it applies to that term: `a⫠`, `l∗`. Spaced before and
     * tight after (`Continuous ↿f`) it applies to what follows. Otherwise it sits between two terms.
     */
    const fixity = (end: number): "pre" | "post" | "in" => {
      const prev = out[out.length - 1];
      const before = i === 0 ? " " : src[i - 1];
      const after = src[end] ?? " ";
      const termNext = ID_START.test(after) || /[\p{N}([{⟨]/u.test(after);
      const termPrev = !!prev && (prev.t === "id" || prev.t === "num" || prev.t === "close" || !!prev.post || TERM_OPS.has(prev.v));
      if (!termPrev && !/[)\]}⟩,]/.test(after)) return "pre";
      if (termPrev && before !== " " && !termNext) return "post";
      if (before === " " && termNext && after !== "(") return "pre";
      return "in";
    };
    // A mined operator longer than any built-in one that starts here: `<+:` rather than `<`, `↓∩` rather than `↓`.
    const mined = NOTATION_LONGEST.find((o) => o.cps[0] === c && matchesAt(o.cps, i));
    if (mined && !OPS_LONGEST.some((o) => o.cps.length >= mined.cps.length && matchesAt(o.cps, i))) {
      const n = NOTATION[mined.op];
      const f = fixity(i + mined.cps.length);
      const pre = f === "pre" && (n.kind === "prefix" || !!n.prefix || !ID_START.test(src[i + mined.cps.length] ?? " ") || out.length === 0 || out[out.length - 1].t !== "id");
      const post = f === "post" && (n.kind === "postfix" || !!n.postfix);
      out.push(pre ? { t: "op", v: mined.op, pre } : post ? { t: "op", v: mined.op, post } : { t: "op", v: mined.op });
      i += mined.cps.length;
      continue;
    }
    const op = OPS_LONGEST.find((o) => matchesAt(o.cps, i));
    if (op) {
      // `≃ₜ`, `→ᵤ`: a decorated version of a known symbol is one operator, with what it decorates.
      const deco = !NO_DECO.has(op.op) && DECO.test(src[i + op.cps.length] ?? "") ? decoration(src, i + op.cps.length) : 0;
      out.push({ t: "op", v: from(i, i + op.cps.length + deco) });
      i += op.cps.length + deco;
      continue;
    }
    // A symbol we have no rule for. Keep its subscripts with it (`⊗ₘ` is one operator), and note
    // when it is written against the next term with a space before it (`Continuous ↿f`): then it
    // applies to that term rather than sitting between two.
    let j = i + 1;
    if (/[\p{Sm}\p{So}]/u.test(c)) j += decoration(src, j);
    const f = /[\p{Sm}\p{So}]/u.test(c) ? fixity(j) : "in";
    out.push(f === "pre" ? { t: "op", v: from(i, j), pre: true } : f === "post" ? { t: "op", v: from(i, j), post: true } : { t: "op", v: from(i, j) });
    i = j;
  }
  // (M * N)ᵀ: after a bracket the superscript letter closes the term; it is not an argument.
  return out.map((t, k) => (t.t === "id" && /^[ᵀᴴˣ]$/.test(t.v) && out[k - 1]?.t === "close" ? { t: "op", v: t.v, post: true } : t));
}

/* ---------------- Syntax tree ---------------- */

type Node =
  | { k: "num"; v: string }
  | { k: "id"; v: string }
  | { k: "app"; f: Node; args: Node[] }
  /** inst: an instance argument inside a binder, ∀ [Field F], …: l is the class applied to its arguments. */
  /** int: whether this arithmetic is known to be on whole numbers, where / rounds down (see wholeNumbers). */
  | { k: "bin"; op: string; l: Node; r: Node; inst?: boolean; int?: boolean }
  | { k: "un"; op: string; e: Node }
  | { k: "post"; op: string; e: Node }
  | { k: "bind"; q: string; vars: string[]; ty?: Node; bound?: { op: string; e: Node }; body: Node }
  | { k: "big"; op: string; v: string; dom?: { op: string; e: Node }; ty?: Node; body: Node; hi?: Node; meas?: Node }
  | { k: "setb"; v: string; ty?: Node; body: Node; mem?: boolean }
  | { k: "setl"; items: Node[]; list?: boolean }
  | { k: "tuple"; items: Node[] }
  | { k: "wrap"; l: string; r: string; e: Node }
  | { k: "cast"; e: Node; ty: Node }
  | { k: "raw"; v: string };

class Parser {
  i = 0;
  unknown = 0;
  /** Open ‖ … ‖ and | … | around the current position: inside one, the same bar closes it. */
  bars: string[] = [];
  toks: Tok[];
  constructor(toks: Tok[]) {
    this.toks = toks;
  }
  peek(o = 0) {
    return this.toks[this.i + o];
  }
  next() {
    return this.toks[this.i++];
  }
  isOp(v: string, o = 0) {
    const t = this.peek(o);
    return !!t && (t.t === "op" || t.t === "open" || t.t === "close") && t.v === v;
  }
  eat(v: string) {
    if (this.isOp(v)) {
      this.i++;
      return true;
    }
    return false;
  }
  done() {
    return this.i >= this.toks.length;
  }

  // Binding powers, low to high.
  static INFIX: Record<string, [number, "l" | "r"]> = {
    "↔": [5, "l"], "→": [10, "r"], "∨": [20, "r"], "∧": [30, "r"],
    "=": [50, "l"], "≠": [50, "l"], "<": [50, "l"], ">": [50, "l"], "≤": [50, "l"], "≥": [50, "l"], "∣": [50, "l"],
    "∈": [50, "l"], "∉": [50, "l"], "⊆": [50, "l"], "⊂": [50, "l"], "⊇": [50, "l"], "≡": [50, "l"], "≃": [50, "l"],
    "∪": [65, "l"], "∩": [70, "l"], "\\": [70, "l"], "+": [65, "l"], "-": [65, "l"], "×": [72, "r"], "×ˢ": [82, "r"],
    "*": [70, "l"], "/": [70, "l"], "%": [70, "l"], "•": [73, "r"], "*ᵥ": [73, "r"], "ᵥ*": [73, "l"], "∘": [90, "r"], "^": [75, "r"], "''": [80, "l"], "⁻¹'": [80, "l"],
    "<|": [3, "r"], "|>": [3, "l"], on: [4, "l"], "++": [65, "l"], "⊓": [69, "l"], "⊔": [68, "l"], "▸": [75, "r"],
  };

  expr(minBp = 0): Node {
    let lhs = this.prefix();
    for (;;) {
      const t = this.peek();
      if (!t) break;
      if (t.t === "op" && t.v === "." && this.peek(1)?.t === "num" && /^\d+$/.test(this.peek(1)!.v)) {
        // (x + y).1: a component
        this.i++;
        lhs = { k: "app", f: { k: "id", v: `.${this.next().v}` }, args: [lhs] };
        continue;
      }
      if (t.t === "op" && t.v === "⟦shift" && minBp <= 100) {
        lhs = this.postfixed(lhs);
        continue;
      }
      if (t.t === "op" && t.v === "[idx" && minBp <= 100) {
        // l[i] (and l[i]? or l[i]! or l[i]'h, which differ only in what happens out of range)
        this.i++;
        const at = this.expr(0);
        this.eat("]");
        if (this.isOp("?") || this.isOp("!")) this.i++;
        else if (this.isOp("'") && this.peek(1) && this.peek(1)!.t !== "op") {
          this.i++;
          this.atom();
        }
        lhs = { k: "app", f: { k: "id", v: "index:" }, args: [lhs, at] };
        continue;
      }
      if (t.t === "op" && t.v === "⟮" && minBp <= 100) {
        // F⟮α, β⟯: the field F with α and β adjoined
        this.i++;
        const items: Node[] = [this.expr(0)];
        while (this.eat(",")) items.push(this.expr(0));
        this.eat("⟯");
        lhs = { k: "app", f: { k: "id", v: "adjoin:" }, args: [lhs, ...items] };
        continue;
      }
      if (t.t === "op" && t.post) {
        this.i++;
        lhs = { k: "post", op: t.v, e: lhs };
        continue;
      }
      if (t.t === "op" && (t.v === "!" || t.v === "⁻¹" || t.v === "ᶜ" || t.v === "⁺" || t.v === "†")) {
        this.i++;
        lhs = { k: "post", op: t.v, e: lhs };
        continue;
      }
      if (t.t === "op" && t.v === "." && this.peek(1)?.t === "id") {
        // (expr).field
        this.i++;
        // (M * M).trace.re: one field after another, each applied to what came before.
        for (const f of this.next().v.split(".")) if (f) lhs = { k: "app", f: { k: "id", v: `.${f}` }, args: [lhs] };
        continue;
      }
      if (t.t === "op" && t.v === "^[" && minBp <= 100) {
        this.i++;
        const times = this.expr(0);
        this.eat("]");
        lhs = { k: "app", f: { k: "id", v: "iterate:" }, args: [lhs, times] };
        continue;
      }
      if (t.t === "op" && t.v === "[X]") {
        this.i++;
        lhs = { k: "app", f: { k: "id", v: "Polynomial" }, args: [lhs] };
        continue;
      }
      if (t.t === "op" && /^(=o|=O|=Θ|~|=ᶠ|≤ᶠ|≥ᶠ|<ᶠ|⟂ᵢ|=ᵐ|≤ᵐ|≤≥|~tr|≈|≤|≡)\[$/.test(t.v) && minBp <= 50) {
        this.i++;
        const op = t.v.slice(0, -1);
        const sys = SYS_REL[op] !== undefined;
        const filter = this.expr(0);
        const systems = [filter];
        while (sys && this.peek()?.t === "op" && this.peek()!.v === ",") {
          this.i++;
          systems.push(this.expr(0));
        }
        // s ~[lts;o] t: the o-th approximation of bisimilarity.
        let approx: Node | null = null;
        if (sys && this.peek()?.t === "op" && this.peek()!.v === ";") {
          this.i++;
          approx = this.expr(0);
        }
        this.eat("]");
        const rhs = this.expr(51);
        // `~[l]` is also asymptotic equivalence along a filter: it is a bisimilarity only between systems.
        const isSys = sys && (op !== "~" || systems.length > 1 || approx !== null || (filter.k === "id" && /lts|LTS/.test(filter.v)));
        lhs = isSys
          ? { k: "app", f: { k: "id", v: `sysrel:${op}` }, args: [lhs, rhs, approx ?? { k: "id", v: "" }, ...systems] }
          : { k: "app", f: { k: "id", v: `along:${op}` }, args: [lhs, filter, rhs] };
        continue;
      }
      if (t.t === "op" && t.v === "MOD[" && minBp <= 6) {
        this.i++;
        const m = this.expr(0);
        this.eat("]");
        lhs = { k: "bin", op: "MOD", l: lhs, r: m };
        continue;
      }
      const inf = t.t === "op" && !t.pre && !t.post ? infixOf(t.v) : undefined;
      if (inf) {
        const [bp, assoc] = inf;
        if (bp < minBp) break;
        this.i++;
        const rhs = this.expr(assoc === "r" ? bp : bp + 1);
        lhs = { k: "bin", op: t.v, l: lhs, r: rhs };
        continue;
      }
      // Application by juxtaposition: f x y
      const trailingFun = t.t === "id" && t.v === "fun";
      if ((this.startsAtom() || trailingFun || this.fillRest()) && minBp <= 100) {
        const args: Node[] = [];
        // Postfix operators bind tighter than application: HasSum f (1 - r)⁻¹ inverts 1 - r, not HasSum f.
        while (this.startsAtom() || this.fillRest()) {
          if (this.skipNamedArg() || this.skipProofArg()) continue;
          args.push(this.postfixed(this.atom()));
        }
        // Monotone fun x => f x: a function written last needs no brackets in Lean.
        if (this.peek()?.t === "id" && this.peek()!.v === "fun") {
          this.i++;
          args.push(this.lambda());
        }
        if (args.length) lhs = diffGeo(lhs.k === "app" ? { ...lhs, args: [...lhs.args, ...args] } : { k: "app", f: lhs, args });
        continue;
      }
      break;
    }
    return lhs;
  }

  /**
   * `(Q := Q)`, `(R := ℝ)`: an argument given by name. It fixes what Lean could not infer and is
   * not part of the mathematics, so it is read past, like an implicit argument.
   */
  skipNamedArg(): boolean {
    if (!(this.isOp("(") && this.peek(1)?.t === "id" && this.isOp(":=", 2))) return false;
    let depth = 0;
    for (;;) {
      const t = this.next();
      if (!t) return true;
      if (t.t === "open") depth++;
      else if (t.t === "close" && --depth === 0) return true;
    }
  }

  /**
   * Arguments that are proofs, not objects: `_` (the argument Lean fills in), a lemma name such as
   * `le_sup_left` (Mathlib names theorems in snake_case and definitions in camelCase), and `(by simp)`.
   * Like implicit arguments they are left out of the formula a reader sees.
   */
  /** `f ..`: the remaining arguments, left to Lean. Not `a..b`, a range, which has a term after it. */
  fillRest(): boolean {
    if (!this.isOp("..")) return false;
    const next = this.peek(1);
    return !next || !(next.t === "num" || next.t === "id" || next.t === "open");
  }

  skipProofArg(): boolean {
    const t = this.peek();
    if (!t) return false;
    // `f ..`: every remaining argument left for Lean to fill in.
    if (this.fillRest()) {
      this.i++;
      return true;
    }
    if (t.t === "id" && (t.v === "_" || localProofs.has(t.v) || /^(?:[A-Z][\w']*\.)*[a-z][a-z0-9']*(?:_[\w']+)+$/.test(t.v)) && !this.isOp(".", 1)) {
      this.i++;
      return true;
    }
    // (show i ≠ j by decide): a proof of a side condition, given in place.
    if (this.isOp("(") && this.peek(1)?.t === "id" && this.peek(1)!.v === "show") {
      let depth = 0;
      let proof = false;
      for (let k = this.i; k < this.toks.length; k++) {
        const u = this.toks[k];
        if (u.t === "open") depth++;
        else if (u.t === "close" && --depth === 0) {
          if (proof) this.i = k + 1;
          return proof;
        } else if (depth === 1 && u.t === "id" && u.v === "by") proof = true;
      }
      return false;
    }
    if (this.isOp("(") && this.peek(1)?.t === "id" && this.peek(1)!.v === "by") {
      let depth = 0;
      for (;;) {
        const u = this.next();
        if (!u) return true;
        if (u.t === "open") depth++;
        else if (u.t === "close" && --depth === 0) return true;
      }
    }
    return false;
  }

  postfixed(e: Node): Node {
    for (let t = this.peek(); t?.t === "op" && (t.post || ["⁻¹", "ᶜ", "!", "⁺", "†", "⟦shift"].includes(t.v)); t = this.peek()) {
      this.i++;
      if (t.v === "⟦shift") {
        // X⟦n⟧ and f⟦n⟧': the shift by n, of an object or of a morphism. Both are written X[n] on paper.
        const n = this.expr(0);
        if (!this.eat("⟧'")) this.eat("⟧");
        e = { k: "app", f: { k: "id", v: "CategoryTheory.shift" }, args: [e, n] };
        continue;
      }
      e = { k: "post", op: t.v, e };
    }
    return e;
  }

  startsAtom(): boolean {
    const t = this.peek();
    if (!t) return false;
    if (t.t === "id" || t.t === "num" || t.t === "str") return !["fun", "by", "then", "else", "with", "at", "in", "if"].includes(t.v);
    if (t.t === "open") return true;
    if (t.t === "op") {
      if (t.v === "‖" && this.bars[this.bars.length - 1] === "‖") return false;
      if (t.v === "|") return this.bars[this.bars.length - 1] !== "|"; // log |x|: a bar opens an argument unless one is open
      if (t.pre) return true;
      return ["↑", "↥", "⇑", "√", "∅", "⊤", "⊥", "∞", "·", "‖", "⌊", "⌈", "⟦", "#", "⟪", "⁅", "@", "⋂₀", "⋃₀"].includes(t.v);
    }
    return false;
  }

  prefix(): Node {
    const t = this.peek();
    if (!t) return { k: "raw", v: "" };
    if (t.t === "op") {
      if (t.v === "¬" || t.v === "!") {
        // !b is the negation of a boolean
        this.i++;
        return { k: "un", op: "¬", e: this.expr(40) };
      }
      if (t.v === "-") {
        this.i++;
        return { k: "un", op: "-", e: this.expr(75) };
      }
      if (t.v === "∀" || t.v === "∃" || t.v === "∃!") return this.binder();
      if (t.v === "⋂₀" || t.v === "⋃₀") {
        this.i++;
        return { k: "app", f: { k: "id", v: t.v === "⋂₀" ? "⋂₀" : "⋃₀" }, args: [this.expr(75)] };
      }
      if (t.v === "λ") {
        this.i++;
        return this.lambda();
      }
      if (["∑", "∏", "⋃", "⋂", "∑'", "∏'", "∑ᶠ", "∏ᶠ", "∫", "∫⁻", "⨍"].includes(t.v)) return this.bigop();
      if (t.v === "|") {
        this.i++;
        this.bars.push("|");
        const e = this.expr(0);
        this.bars.pop();
        this.eat("|");
        return { k: "wrap", l: "\\left|", r: "\\right|", e };
      }
      if (t.v === "∀ᶠ" || t.v === "∃ᶠ" || t.v === "∀ᵐ" || t.v === "∃ᵐ") return this.binder();
      if (["⨆", "⨅"].includes(t.v)) return this.bigop();
    }
    if (t.t === "id" && t.v === "fun") {
      this.i++;
      return this.lambda();
    }
    // match e with | p₁ => r₁ | p₂ => r₂: a definition by cases on the value of e.
    if (t.t === "id" && t.v === "match") {
      this.i++;
      const on = this.expr(0);
      if (!(this.peek()?.t === "id" && this.peek()!.v === "with")) {
        this.unknown++;
        return on;
      }
      this.i++;
      const arms: Node[] = [];
      this.bars.push("|");
      while (this.eat("|")) {
        const pat = this.expr(0);
        if (!this.eat("=>")) {
          this.unknown++;
          break;
        }
        arms.push(pat, this.expr(0));
      }
      this.bars.pop();
      return { k: "app", f: { k: "id", v: "match:" }, args: [on, ...arms] };
    }
    // let v : T := e; P: P about v, where v stands for e. Read as "P, where v = e".
    if (t.t === "id" && t.v === "let" && this.peek(1)?.t === "id") {
      const save = this.i;
      this.i++;
      const name = this.next().v;
      if (this.isOp(":")) {
        this.i++;
        this.expr(0); // the type of v: not said
      }
      if (this.isOp(":=")) {
        this.i++;
        const value = this.expr(0);
        if (this.isOp(";")) {
          this.i++;
          const body = this.expr(0);
          return { k: "app", f: { k: "id", v: "let:" }, args: [{ k: "id", v: name }, value, body] };
        }
      }
      this.i = save;
    }
    // (haveI := A; x ≤ y): an instance set up for the term after `;`, which is what is said.
    if (t.t === "id" && /^(haveI|letI)$/.test(t.v)) {
      const save = this.i;
      let depth = 0;
      while (!this.done()) {
        const u = this.next();
        if (u.t === "open") depth++;
        else if (u.t === "close") depth--;
        else if (depth === 0 && u.t === "op" && u.v === ";") return this.expr(0);
        if (depth < 0) break;
      }
      this.i = save;
    }
    if (t.t === "id" && t.v === "if") {
      // if c then a else b (and the dependent form, if h : c then …)
      this.i++;
      if (this.peek()?.t === "id" && this.isOp(":", 1)) this.i += 2;
      const cond = this.expr(0);
      if (!(this.peek()?.t === "id" && this.peek()!.v === "then")) return cond;
      this.i++;
      const yes = this.expr(0);
      let no: Node = { k: "raw", v: "" };
      if (this.peek()?.t === "id" && this.peek()!.v === "else") {
        this.i++;
        no = this.expr(0);
      }
      return { k: "app", f: { k: "id", v: "ite" }, args: [cond, yes, no] };
    }
    return this.atom();
  }

  atom(): Node {
    const t = this.next();
    if (!t) return { k: "raw", v: "" };
    if (t.t === "num") return { k: "num", v: t.v };
    if (t.t === "str") return { k: "raw", v: t.v };
    if (t.t === "id" && t.v.endsWith("(") && this.isOp("(")) {
      // C(X, Y): the bracket holds the notation's arguments.
      this.i++;
      const g = this.group("(");
      return { k: "app", f: { k: "id", v: t.v }, args: g.k === "tuple" ? g.items : [g] };
    }
    if (t.t === "id" && t.v.endsWith("[") && this.isOp("[")) {
      this.i++;
      const within = this.expr(0);
      this.eat("]");
      return diffGeo({ k: "app", f: { k: "id", v: t.v }, args: [within] });
    }
    if (t.t === "id") return { k: "id", v: t.v };
    if (t.t === "op") {
      if (t.v === "↑" || t.v === "↥" || t.v === "⇑") return { k: "un", op: "↑", e: this.atom() };
      if (t.v === "@") return this.atom(); // explicit arguments read the same on paper
      if (t.v === "!![") {
        // Rows end at `;`, entries at `,`. The node keeps the number of columns first.
        const rows: Node[][] = [[]];
        while (!this.done() && !this.isOp("]")) {
          rows[rows.length - 1].push(this.expr(0));
          if (this.isOp(";")) {
            this.i++;
            rows.push([]);
          } else if (!this.eat(",")) break;
        }
        this.eat("]");
        const cols = rows[0].length;
        if (!cols || rows.some((r) => r.length !== cols)) this.unknown++;
        return { k: "app", f: { k: "id", v: "matrix:" }, args: [{ k: "num", v: String(cols) }, ...rows.flat()] };
      }
      if (t.pre) return { k: "un", op: t.v, e: this.atom() };
      if (t.v === "⋂₀" || t.v === "⋃₀") return { k: "app", f: { k: "id", v: t.v }, args: [this.atom()] };
      if (t.v === "⟪") {
        // ⟪x, y⟫ (inner product), possibly with the field after it: ⟪x, y⟫_ℝ
        const items: Node[] = [this.expr(0)];
        while (this.eat(",")) items.push(this.expr(0));
        this.eat("⟫");
        if (this.peek()?.t === "id" && /^_/.test(this.peek()!.v)) this.i++;
        return { k: "wrap", l: "\\langle", r: "\\rangle", e: { k: "tuple", items } };
      }
      if (t.v === "∂") return { k: "un", op: "∂", e: this.atom() };
      if (t.v === "⁅") {
        // ⁅x, y⁆: the Lie bracket
        const items: Node[] = [this.expr(0)];
        while (this.eat(",")) items.push(this.expr(0));
        this.eat("⁆");
        return { k: "wrap", l: "[", r: "]", e: { k: "tuple", items } };
      }
      if (t.v === "√") return { k: "app", f: { k: "id", v: "Real.sqrt" }, args: [this.atom()] };
      if (t.v === "#") return { k: "app", f: { k: "id", v: "Finset.card" }, args: [this.atom()] };
      if (t.v === "|") {
        this.bars.push("|");
        const e = this.expr(0);
        this.bars.pop();
        this.eat("|");
        return { k: "wrap", l: "\\left|", r: "\\right|", e };
      }
      if (t.v === "‖") {
        this.bars.push("‖");
        const e = this.expr(0);
        this.bars.pop();
        this.eat("‖");
        this.eat("₊"); // ‖x‖₊, the norm as a non-negative real
        return { k: "wrap", l: "\\lVert", r: "\\rVert", e };
      }
      if (t.v === "⌊") {
        const e = this.expr(0);
        this.eat("⌋");
        this.eat("₊"); // ⌊x⌋₊, the floor as a natural number
        return { k: "wrap", l: "\\lfloor", r: "\\rfloor", e };
      }
      if (t.v === "⌈") {
        const e = this.expr(0);
        this.eat("⌉");
        this.eat("₊");
        return { k: "wrap", l: "\\lceil", r: "\\rceil", e };
      }
      if (t.v === "⟦") {
        // ⟦x⟧: the class of x in a quotient
        const e = this.expr(0);
        this.eat("⟧");
        return { k: "wrap", l: "[", r: "]", e };
      }
      if (["∅", "⊤", "⊥", "∞", "·"].includes(t.v)) return { k: "id", v: t.v };
    }
    if (t.t === "open") return this.group(t.v);
    this.unknown++;
    return { k: "raw", v: t.v };
  }

  group(open: string): Node {
    const close = { "(": ")", "[": "]", "{": "}", "⟨": "⟩", "⦃": "⦄" }[open] ?? ")";
    // (show T from e): e, with its type spelled out for Lean.
    if (open === "(" && this.peek()?.t === "id" && this.peek()!.v === "show") {
      const save = this.i;
      this.i++;
      this.expr(0);
      if (this.peek()?.t === "id" && this.peek()!.v === "from") {
        this.i++;
        const e = this.expr(0);
        if (this.eat(")")) return e;
      }
      this.i = save;
    }
    // (↑), (⇑): the coercion itself, as a function.
    if (open === "(" && this.peek()?.t === "op" && ["↑", "⇑", "↥"].includes(this.peek()!.v) && this.isOp(")", 1)) {
      this.i += 2;
      return { k: "id", v: "↑" };
    }
    // { x // p x } and { x : T // p x }: the subtype, read as the set.
    if (open === "{" && this.peek()?.t === "id" && (this.isOp("//", 1) || this.isOp(":", 1))) {
      const save = this.i;
      const v = this.next().v;
      let ty: Node | undefined;
      if (this.eat(":")) ty = this.expr(4);
      if (this.eat("//")) {
        const body = this.expr(0);
        this.eat("}");
        return { k: "setb", v, ty, body };
      }
      this.i = save;
    }
    if (open === "{") {
      // {x | P}, {x : T | P}, {a, b, c}
      const save = this.i;
      if (this.peek()?.t === "id" && (this.isOp("|", 1) || this.isOp(":", 1) || this.isOp("∈", 1))) {
        const v = this.next().v;
        let ty: Node | undefined;
        // {x ∈ s | P}: the elements of s with P, printed \{x \in s \mid P\} like the typed form.
        const mem = this.isOp("∈");
        if (this.eat(":") || this.eat("∈")) {
          // { p : α × α | … }: the bar ends the type; it does not open |…|.
          this.bars.push("|");
          ty = this.expr(4);
          this.bars.pop();
        }
        if (this.eat("|")) {
          const body = this.expr(0);
          this.eat("}");
          if (mem) return { k: "setb", v, ty, body, mem };
          return { k: "setb", v, ty, body };
        }
        this.i = save;
      }
    }
    const items: Node[] = [];
    if (!this.eat(close)) {
      for (;;) {
        const e = this.expr(0);
        // (x :) asks Lean to elaborate x on its own; (x : T) views x as a T.
        if (this.eat(":") && !this.isOp(close)) {
          const ty = this.expr(0);
          items.push({ k: "cast", e, ty });
        } else items.push(e);
        if (this.eat(",")) continue;
        if (!this.eat(close)) {
          // Skip to the matching close; count what we could not read.
          this.unknown++;
          let depth = 0;
          while (!this.done()) {
            const t = this.next();
            if (t.t === "open") depth++;
            if (t.t === "close") {
              if (depth === 0) break;
              depth--;
            }
          }
        }
        break;
      }
    }
    if (open === "{" ) return { k: "setl", items };
    if (open === "⟨" || (items.length > 1 && open === "(")) return { k: "tuple", items };
    if (open === "[") return { k: "setl", items, list: true }; // a list, shown like a set of entries
    return items.length === 1 ? items[0] : { k: "tuple", items };
  }

  /** ∀ x y : T, body · ∀ x ∈ s, body · ∀ x > 0, body · ∃ x, body · binders in parentheses */
  binder(): Node {
    const q = this.next().v;
    const vars: string[] = [];
    let ty: Node | undefined;
    let bound: { op: string; e: Node } | undefined;
    const groups: { vars: string[]; ty?: Node; cond?: boolean; inst?: boolean }[] = [];
    while (!this.done() && !this.isOp(",")) {
      const t = this.peek();
      if (t.t === "op" && t.v === "∂" && (q === "∀ᵐ" || q === "∃ᵐ")) {
        // ∀ᵐ x ∂μ, P: almost every x, for the measure μ
        this.i++;
        bound = { op: "∂", e: this.atom() };
        continue;
      }
      if (t.t === "id" && t.v === "in") {
        // ∀ᶠ x in l, P
        this.i++;
        bound = { op: "in", e: this.expr(55) };
        continue;
      }
      if (t.t === "id") {
        vars.push(this.next().v);
        continue;
      }
      if (t.t === "open" && (t.v === "(" || t.v === "{" || t.v === "⦃" || t.v === "[")) {
        // (x y : T)
        this.i++;
        const gv: string[] = [];
        while (this.peek()?.t === "id" || (this.peek()?.t === "op" && this.peek()?.v === "_")) gv.push(this.next().v);
        let gt: Node | undefined;
        if (this.eat(":")) gt = this.expr(0);
        this.eat({ "(": ")", "{": "}", "⦃": "⦄", "[": "]" }[t.v] ?? ")");
        // (_ : j < k) or (hx : x ∣ n): a proof, so the group is a condition, not a variable.
        const proof = gt && gv.length > 0 && gv.every((v) => v === "_" || /^(h|H)[\p{L}\p{N}_'₀-₉]*$/u.test(v));
        // [Field F]: an instance, the class applied to its arguments, not two variables.
        if (t.v === "[" && !gt && gv.length >= 2) {
          const cls: Node = { k: "app", f: { k: "id", v: gv[0] }, args: gv.slice(1).map((v) => ({ k: "id", v }) as Node) };
          groups.push({ vars: [], ty: cls, inst: true });
          continue;
        }
        groups.push({ vars: proof ? [] : gv, ty: gt, ...(proof ? { cond: true } : {}) });
        continue;
      }
      if (this.isOp(":")) {
        this.i++;
        ty = this.expr(4);
        continue;
      }
      if (t.t === "op" && ["∈", "∉", "<", ">", "≤", "≥", "≠", "⊆"].includes(t.v)) {
        this.i++;
        bound = { op: t.v, e: this.expr(55) };
        continue;
      }
      if (t.t === "op" && t.v === "_") {
        this.i++;
        vars.push("_");
        continue;
      }
      this.unknown++;
      this.i++;
    }
    this.eat(",");
    const body = this.expr(0);
    if (groups.length) {
      // Nest: ∀ (a : A) (b : B), P  →  one binder per group, all with the same quantifier.
      let inner = body;
      for (const g of [...groups].reverse()) {
        if (g.inst && g.ty && q === "∀") inner = { k: "bin", op: "→", l: g.ty, r: inner, inst: true };
        else if (g.inst) continue;
        else if (g.cond && g.ty && (q === "∃" || q === "∀")) inner = { k: "bin", op: q === "∃" ? "∧" : "→", l: g.ty, r: inner };
        else inner = { k: "bind", q, vars: g.vars, ty: g.ty, body: inner };
      }
      return vars.length ? { k: "bind", q, vars, ty, bound, body: inner } : inner;
    }
    return { k: "bind", q, vars, ty, bound, body };
  }

  lambda(): Node {
    const vars: string[] = [];
    let ty: Node | undefined;
    // Lean 3 wrote λ x, body: the comma ends the binders as => does in Lean 4. Only when no => follows,
    // so Lean 4's fun (a, b) => and fun ⟨a, b⟩ => keep their commas.
    let arrow = false;
    for (let j = this.i, depth = 0; j < this.toks.length && depth >= 0; j++) {
      const t = this.toks[j];
      if (t.t === "open" || (t.t === "op" && t.v === "⟨")) depth++;
      else if (t.t === "close" || (t.t === "op" && t.v === "⟩")) depth--;
      else if (depth === 0 && t.t === "op" && (t.v === "=>" || t.v === "↦")) {
        arrow = true;
        break;
      }
    }
    while (!this.done() && !this.isOp("=>") && !this.isOp("↦") && (arrow || !this.isOp(","))) {
      const t = this.next();
      if (t.t === "id") vars.push(t.v);
      else if (t.t === "op" && t.v === ":") ty = this.expr(4);
      else if (t.t === "open") {
        while (this.peek()?.t === "id") vars.push(this.next().v);
        if (this.eat(":")) ty = this.expr(0);
        this.eat(")");
      }
    }
    if (!this.eat("=>") && !this.eat("↦")) this.eat(",");
    return { k: "bind", q: "λ", vars, ty, body: this.expr(0) };
  }

  /** ∑ i ∈ s, f i · ∑ i in s, f i · ∑ i : Fin n, f i · ∑ i, f i */
  bigop(): Node {
    const written = this.next().v;
    // ∫⁻ (the integral of a function with values in [0, ∞]) is written ∫ on paper.
    const op = written === "∫⁻" ? "∫" : written;
    if (this.peek()?.t === "open" && this.peek()?.v === "[") {
      let d = 0;
      while (!this.done()) {
        const t = this.next();
        if (t.t === "open") d++;
        if (t.t === "close" && --d === 0) break;
      }
    }
    let v = "";
    let dom: { op: string; e: Node } | undefined;
    let ty: Node | undefined;
    if (this.peek()?.t === "id") v = this.next().v;
    else if (this.eat("(")) {
      if (this.peek()?.t === "id") v = this.next().v;
      if (this.eat(":")) ty = this.expr(0);
      this.eat(")");
    }
    // ∏' (b) (c), f ⟨b, c⟩ and ⨆ (i) (j), s i j: one operator over several variables, read as nested ones.
    const more: { v: string; ty?: Node }[] = [];
    while (this.isOp("(") && this.peek(1)?.t === "id" && this.peek(1)!.v !== "_" && (this.isOp(")", 2) || this.isOp(":", 2))) {
      this.i++;
      const mv = this.next().v;
      let mty: Node | undefined;
      if (this.eat(":")) mty = this.expr(0);
      this.eat(")");
      more.push({ v: mv, ty: mty });
    }
    // ∫ t : ℝ in 0..1, f t: a type may come before the set or interval the variable ranges over.
    if (!ty && this.isOp(":") && !this.isOp("∈")) {
      this.i++;
      ty = this.expr(4);
    }
    if (this.isOp("∈") || (this.peek()?.t === "id" && this.peek()?.v === "in")) {
      this.i++;
      dom = { op: "∈", e: this.expr(55) };
    } else if (this.peek()?.t === "op" && ["<", "≤"].includes(this.peek()!.v)) {
      const o = this.next().v;
      dom = { op: o, e: this.expr(55) };
    }
    // ∫ x in a..b, f x: an interval of integration.
    let hi: Node | undefined;
    if ((op === "∫" || op === "⨍") && dom && this.eat("..")) hi = this.expr(55);
    this.eat(",");
    const body = this.expr(66);
    // ∫ x, f x ∂μ: the measure comes after the integrand.
    let meas: Node | undefined;
    if ((op === "∫" || op === "⨍") && this.eat("∂")) {
      meas = this.atom();
      // ∂Bin(n, p): a measure given by a function applied right after it.
      if (this.peek()?.t === "open" && this.peek()!.v === "(") meas = { k: "app", f: meas, args: [this.atom()] };
    }
    let inner: Node = body;
    for (const g of [...more].reverse()) inner = { k: "big", op, v: g.v, ty: g.ty, body: inner };
    return { k: "big", op, v, dom, ty, body: inner, hi, meas };
  }
}

/* ---------------- Printing ---------------- */

const TYPES: Record<string, string> = table({
  ℕ: "\\mathbb{N}", ℤ: "\\mathbb{Z}", ℚ: "\\mathbb{Q}", ℝ: "\\mathbb{R}", ℂ: "\\mathbb{C}",
  Nat: "\\mathbb{N}", Int: "\\mathbb{Z}", Rat: "\\mathbb{Q}", Real: "\\mathbb{R}", Complex: "\\mathbb{C}",
  "𝕜": "\\Bbbk", "𝔽": "\\mathbb{F}", "𝕂": "\\mathbb{K}", "ℍ": "\\mathbb{H}", "ℝ≥0": "\\mathbb{R}_{\\ge 0}", "ℕ+": "\\mathbb{N}^{+}", PNat: "\\mathbb{N}^{+}", NNReal: "\\mathbb{R}_{\\ge 0}", ENNReal: "[0,\\infty]", "ℝ≥0∞": "[0,\\infty]", "ℕ∞": "\\mathbb{N}_{\\infty}", "ℕ∞ω": "\\mathbb{N}_{\\infty}^{\\omega}", "ℚ≥0": "\\mathbb{Q}_{\\ge 0}", NNRat: "\\mathbb{Q}_{\\ge 0}", EReal: "\\overline{\\mathbb{R}}", Prop: "\\mathrm{Prop}", Bool: "\\mathrm{Bool}",
});

const GREEK: Record<string, string> = table({
  𝐍: "\\mathbb{N}", 𝐙: "\\mathbb{Z}", 𝐐: "\\mathbb{Q}", 𝐑: "\\mathbb{R}",
  ℵ: "\\aleph", ℶ: "\\beth", α: "\\alpha", β: "\\beta", γ: "\\gamma", δ: "\\delta", ε: "\\varepsilon", ζ: "\\zeta", η: "\\eta", θ: "\\theta", ι: "\\iota", κ: "\\kappa",
  μ: "\\mu", ν: "\\nu", ξ: "\\xi", π: "\\pi", ρ: "\\rho", σ: "\\sigma", τ: "\\tau", φ: "\\varphi", χ: "\\chi", ψ: "\\psi", ω: "\\omega",
  Γ: "\\Gamma", Δ: "\\Delta", Θ: "\\Theta", Λ: "\\Lambda", Ξ: "\\Xi", Π: "\\Pi", Σ: "\\Sigma", Φ: "\\Phi", Ψ: "\\Psi", Ω: "\\Omega", ℙ: "\\mathbb{P}", "𝓝": "\\mathcal{N}",
});

const SUB: Record<string, string> = table({ "₊": "+", "₋": "-", "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4", "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9", ₐ: "a", ₑ: "e", ᵢ: "i", ⱼ: "j", ₖ: "k", ₙ: "n", ₘ: "m", ₗ: "l", ₚ: "p", ₛ: "s", ₜ: "t", ₒ: "o", ₓ: "x", ₕ: "h", ᵥ: "v", ᵣ: "r", ᵤ: "u", ᵒ: "o", ᵖ: "p", ˢ: "s", ᵐ: "m" });

const REL: Record<string, string> = table({
  "=": "=", "≠": "\\neq", "<": "<", ">": ">", "≤": "\\le", "≥": "\\ge", "∣": "\\mid", "∈": "\\in", "∉": "\\notin", "⊆": "\\subseteq",
  "⊂": "\\subsetneq", "⊇": "\\supseteq", "⊓": "\\sqcap", "⊔": "\\sqcup", "↔": "\\iff", "∧": "\\land", "∨": "\\lor", "∪": "\\cup", "∩": "\\cap", "\\": "\\setminus",
  "+": "+", "++": "\\mathbin{+\\!\\!+}", "-": "-", "*": "\\cdot", "×": "\\times", "×ˢ": "\\times", "∘": "\\circ", "•": "\\cdot", "*ᵥ": "\\,", "ᵥ*": "\\,", "%": "\\bmod", "≡": "\\equiv", "≃": "\\simeq",
});

/**
 * Operators the parser has no rule for. Libraries keep adding symbols (`≫` for composition,
 * `⊻` for pointwise suprema, `□` for a graph product), and one unknown symbol used to make the
 * whole statement unreadable. Now any symbol between two terms is read as an operator and printed
 * exactly as Lean writes it, the way a paper would; NOTATION (mined from Mathlib's own `infix` and
 * `notation` commands) gives its precedence and what it stands for, when the library declares it.
 */
const SYMBOL_OP = /^[\p{Sm}\p{So}\p{Pd}<>~|:+*&\-]+$/u;
const DECO = /[ₐ-ₜᵢ-ᵪ₀-₉ᵒᵖˢᵐ]/u;
/** Tokens a subscript never decorates: punctuation, and marks that are not operators. */
const NO_DECO = new Set([",", ":", "'", "''", ".", "..", "@", "#", "!", "|", "‖", "(", "λ", "·", "∑", "∏", "⋃", "⋂", "∀", "∃"]);
/** How many characters after an operator decorate it: subscripts (`⊗ₜ`), then a ring written against it (`⊗[R]`). */
/** How many characters after `at` decorate an operator: subscripts, then a short `[R]`. `src` is by code point. */
function decoration(src: readonly string[], at: number): number {
  let j = at;
  while (j < src.length && DECO.test(src[j])) j++;
  if (src[j] === "[") {
    const k = src.indexOf("]", j);
    if (k > j && k - j < 24 && !src.slice(j + 1, k).includes("[")) j = k + 1;
  }
  return j - at;
}
/** `⊗ₜ[R]` → the symbol `⊗`, its subscripts `ₜ` and its ring `R`. */
function splitOp(op: string): { base: string; sub: string; ring: string } {
  const m = /^(.+?)([ₐ-ₜᵢ-ᵪ₀-₉ᵒᵖˢᵐ]*)(?:\[([^\]]*)\])?$/u.exec(op);
  return m ? { base: m[1], sub: m[2], ring: m[3] ?? "" } : { base: op, sub: "", ring: "" };
}
type Notation = { prec: number; assoc: "l" | "r"; kind?: string; name?: string; prefix?: boolean; postfix?: boolean };
/** Mathlib's operators, mined from its own `infix` and `notation` commands (scripts/mine-mathlib.mjs). */
const NOTATION: Record<string, Notation> = (MINED as { ops: Record<string, Notation> }).ops;
/** Mined operators of two or more characters, longest first, so `<+:` is read whole. */
const NOTATION_LONGEST = Object.keys(NOTATION)
  .filter((k) => Array.from(k).length > 1 && !OPS.includes(k))
  .map((op) => ({ op, cps: Array.from(op) }))
  .sort((a, b) => b.cps.length - a.cps.length);
export function notationOf(op: string): Notation | undefined {
  return NOTATION[op];
}
function infixOf(op: string): [number, "l" | "r"] | undefined {
  const known = Parser.INFIX[op];
  if (known) return known;
  const parts = splitOp(op);
  if (parts.base !== op && !NOTATION[op]) return infixOf(parts.base) ?? (SYMBOL_OP.test(parts.base) ? [60, "l"] : undefined);
  const n = NOTATION[op];
  if (n && n.kind !== "prefix" && n.kind !== "postfix") return [Math.max(4, Math.min(n.prec, 95)), n.assoc];
  // Not one of ours and not a prefix like ¬ or ∑: an operator of middling strength.
  return SYMBOL_OP.test(op) && !OPS.includes(op) ? [60, "l"] : undefined;
}
/**
 * A symbol set in \\text{…}: TeX's special characters spelled out. No `$` may appear, since the
 * reading marks its formulas with `$`.
 */
const TEXT_ESC: Record<string, string> = table({
  "\\": "\\textbackslash{}", "{": "\\{", "}": "\\}", $: "\\textdollar{}", "&": "\\&", "#": "\\#", "%": "\\%", _: "\\_", "^": "\\textasciicircum{}", "~": "\\textasciitilde{}",
});
function textSafe(sym: string): string {
  return sym.replace(/[\\{}$&#%_^~]/g, (ch) => TEXT_ESC[ch]);
}
/** Symbols written after a term, as superscripts. */
const POST_TEX: Record<string, string> = table({ "ᵀ": "T", "ᴴ": "H", "ˣ": "\\times", "∗": "*", "✶": "*", "⫠": "\\perp", "′": "\\prime", "⁻": "-", "⁺ᵐ": "+", "⁻ᵐ": "-", ᗮ: "\\perp" });
/** The LaTeX for an operator symbol: a KaTeX command when there is one with the same glyph. */
const UNI_OP: Record<string, string> = table({
  "◇": "\\Diamond", "⋀": "\\bigwedge", "⋁": "\\bigvee", "⊨": "\\models", "⇓": "\\Downarrow", "⊩": "\\Vdash", "⊧": "\\models", "⟂": "\\perp", "⨁": "\\bigoplus", "⨂": "\\bigotimes", "▷": "\\triangleright", "◁": "\\triangleleft", "≫": "\\gg", "⋙": "\\ggg", "≪": "\\ll", "⊻": "\\veebar", "⊼": "\\barwedge", "□": "\\square", "○": "\\circ", "⊗": "\\otimes",
  "⊕": "\\oplus", "⊞": "\\boxplus", "⊠": "\\boxtimes", "⊙": "\\odot", "⋆": "\\star", "∗": "\\ast", "∔": "\\dotplus", "⟶": "\\longrightarrow",
  "⊣": "\\dashv", "⊢": "\\vdash", "⋖": "\\lessdot", "⋗": "\\gtrdot", "≺": "\\prec", "≻": "\\succ", "≼": "\\preceq", "≽": "\\succeq",
  "⊏": "\\sqsubset", "⊐": "\\sqsupset", "⊑": "\\sqsubseteq", "⊒": "\\sqsupseteq", "∆": "\\triangle", "∖": "\\setminus", "⊥": "\\perp", "∥": "\\parallel",
  "≅": "\\cong", "≈": "\\approx", "∼": "\\sim", "≍": "\\asymp", "⊎": "\\uplus", "⋊": "\\rtimes", "⋉": "\\ltimes", "⬝": "\\cdot", "⇒": "\\Rightarrow",
  "⟹": "\\Longrightarrow", "→": "\\to", "/": "/", "*": "\\ast", "+": "+", "•": "\\bullet", "≃": "\\simeq", "↪": "\\hookrightarrow", "↠": "\\twoheadrightarrow", "⥤": "\\Rightarrow", "≌": "\\simeq", "≤": "\\le", "⊴": "\\trianglelefteq",
});
function opTex(op: string): string {
  const { base, sub, ring } = splitOp(op);
  if (base !== op) {
    const inner = (REL[base] ?? opTex(base)).replace(/^\\mathbin\{(.*)\}$/, "$1");
    const marks = [Array.from(sub).map((ch) => SUB[ch] ?? ch).join(""), ring ? leanToLatex(ring).latex : ""].filter(Boolean);
    return `\\mathbin{${inner}_{${marks.join(", ")}}}`;
  }
  if (UNI_OP[op]) return `\\mathbin{${UNI_OP[op]}}`;
  return `\\mathbin{\\text{${textSafe(op)}}}`;
}

/**
 * Relations between the states of transition systems (CSLib), by their Lean notation.
 * `s ~tr[lts₁,lts₂] t` reads as s \sim^{tr}_{lts₁, lts₂} t: the symbol, the systems below,
 * and above it any qualifier (tr, or the index o of an approximation `~[lts;o]`).
 */
const SYS_REL: Record<string, { sym: string; sup?: string }> = table({
  "~": { sym: "\\sim" }, // bisimilarity
  "≈": { sym: "\\approx" }, // weak bisimilarity
  "≤": { sym: "\\preceq" }, // similarity: the left state is simulated by the right one
  "≤≥": { sym: "\\mathrel{\\preceq\\!\\succeq}" }, // simulation equivalence: each simulates the other
  "~tr": { sym: "\\sim", sup: "\\mathrm{tr}" }, // trace equivalence
  "≡": { sym: "\\equiv" }, // a congruence
});

/** The relation symbol with its systems and qualifier attached, e.g. \sim^{o}_{lts}. */
function sysRelSym(op: string, systems: string[], approx?: string): string {
  const r = SYS_REL[op];
  const sup = [r.sup, approx].filter(Boolean).join(", ");
  return `${r.sym}${sup ? `^{${sup}}` : ""}_{${systems.join(", ")}}`;
}

/** Named forms of the same relations: `TraceEq lts₁ lts₂ s t`, `HomBisimilarity lts s t`, … */
const sysRelFn = (op: string, nSys: number) => (a: string[]) => {
  const sym = sysRelSym(op, a.slice(0, nSys));
  return a.length >= nSys + 2 ? `${a[nSys]} ${sym} ${a[nSys + 1]}` : sym;
};

/** Closures of a relation: `Relation.TransGen r a b` → a r⁺ b, or just r⁺ when it is not applied. */
const closure = (sup: string) => (a: string[]) =>
  a.length >= 3 ? `${a[1]} \\mathrel{${p(a[0])}^{${sup}}} ${a[2]}` : `${p(a[0])}^{${sup}}`;

/** Predicates read as words: `Nat.Prime p` → “p is prime”. */
const PRED: Record<string, string> = table({
  IsAtom: "an atom", IsCoatom: "a coatom", WellFounded: "well-founded", IsSimpleOrder: "a simple order",
  Deficient: "deficient", Abundant: "abundant", Perfect: "perfect", Pseudoperfect: "pseudoperfect", Weird: "weird",
  "Nat.Deficient": "deficient", "Nat.Abundant": "abundant", "Nat.Pseudoperfect": "pseudoperfect", "Nat.Weird": "weird",
  Connected: "connected", IsHadamard: "a Hadamard matrix", IsPath: "a path", IsTrail: "a trail", IsCycle: "a cycle",
  IsMultiplicative: "multiplicative", IsGaussian: "Gaussian",
  Deterministic: "deterministic", ImageFinite: "image-finite", Terminating: "terminating", Acyclic: "acyclic", DivergentTrace: "a divergent trace",
  Isometry: "an isometry", Preconnected: "preconnected", "SimpleGraph.Preconnected": "preconnected", "SimpleGraph.Connected": "connected",
  IsSelfAdjoint: "self-adjoint", IsReduced: "reduced", IsRegular: "regular", IsCountablyGenerated: "countably generated",
  CompactSpace: "compact", NoncompactSpace: "noncompact", DiscreteTopology: "discrete", Archimedean: "Archimedean",
  NoZeroDivisors: "without zero divisors", IsInducing: "inducing", "Topology.IsInducing": "inducing", IsEmbedding: "an embedding",
  "Topology.IsEmbedding": "an embedding", IsClosedEmbedding: "a closed embedding", "Topology.IsClosedEmbedding": "a closed embedding",
  IsOpenEmbedding: "an open embedding", "Topology.IsOpenEmbedding": "an open embedding", IsOpenMap: "an open map", IsClosedMap: "a closed map",
  LucasLehmerTest: "a Mersenne exponent that passes the Lucas–Lehmer test",
  "Nat.Prime": "prime", Prime: "prime", Even: "even", Odd: "odd", Squarefree: "squarefree", Irreducible: "irreducible",
  "Function.Injective": "injective", Injective: "injective", "Function.Surjective": "surjective", Surjective: "surjective",
  "Function.Bijective": "bijective", Bijective: "bijective", Monotone: "monotone", Antitone: "antitone", StrictMono: "strictly increasing",
  StrictAnti: "strictly decreasing", Continuous: "continuous", "Set.Infinite": "infinite", "Set.Finite": "finite", "Set.Nonempty": "nonempty",
  "Finset.Nonempty": "nonempty", IsOpen: "open", IsClosed: "closed", IsCompact: "compact", IsConnected: "connected", Bounded: "bounded",
  Measurable: "measurable", Summable: "summable", IsUnit: "a unit", IsSquare: "a square", Nonempty: "nonempty",
  Infinite: "infinite", Finite: "finite", Countable: "countable", Irrational: "irrational", Differentiable: "differentiable",
  IsCoprime: "coprime", "Nat.Coprime": "coprime", Coprime: "coprime", 
  BddAbove: "bounded above", BddBelow: "bounded below", Subsingleton: "a set with at most one element",
  "Set.Subsingleton": "a set with at most one element", Bornology: "bounded",
  IsDense: "dense", Dense: "dense", IsMax: "maximal", IsMin: "minimal",
  Convex: "convex", UniformContinuous: "uniformly continuous", Pairwise: "pairwise",
  IsCauSeq: "a Cauchy sequence", CauchySeq: "a Cauchy sequence", IsPrimePow: "a prime power", "Nat.Perfect": "perfect", IsCyclic: "cyclic",
  IsSimpleGroup: "simple", "Function.Involutive": "an involution", Involutive: "an involution", 
  IsField: "a field",
  IsOfFinOrder: "of finite order", Monic: "monic", "Polynomial.Monic": "monic", Splits: "split", Nodup: "without repetitions", Disjoint: "disjoint", Nontrivial: "nontrivial", IsEmpty: "empty", MeasurableSet: "measurable",
  Separable: "separable", NeBot: "nontrivial", Normal: "normal", FiniteIndex: "of finite index",
  Multipliable: "multipliable", 
  IsClopen: "clopen", IsPreconnected: "preconnected", IsBounded: "bounded", TotallyBounded: "totally bounded", 
  IsAlgClosed: "algebraically closed", IsNilpotent: "nilpotent", IsSolvable: "solvable", IsIdempotentElem: "idempotent",
  Primrec: "primitive recursive", Computable: "computable", IsMaximal: "maximal", IsPrime: "prime", IsPrincipal: "principal",
  Commute: "commuting", IsConj: "conjugate",
  // Algebra and category theory, the names a fresh Mathlib sample used most.
  IsNoetherianRing: "a Noetherian ring", IsArtinianRing: "an Artinian ring", IsLocallyNoetherian: "locally Noetherian",
  IsDomain: "an integral domain", IsDedekindDomain: "a Dedekind domain", IsPrincipalIdealRing: "a principal ideal ring",
  IsIntegrallyClosed: "integrally closed", IsLocalRing: "a local ring",   Mono: "a monomorphism", Epi: "an epimorphism", IsIso: "an isomorphism", QuasiIso: "a quasi-isomorphism",
  WeakEquivalence: "a weak equivalence", Fibration: "a fibration", Cofibration: "a cofibration", Simple: "simple",
  EnoughInjectives: "a category with enough injectives", EnoughProjectives: "a category with enough projectives",
  IsSemisimpleModule: "semisimple", IsSimpleModule: "simple", IsTorsionFree: "torsion-free",
  IsZero: "zero", IsEquivalence: "an equivalence", IsAffine: "affine", NoetherianSpace: "a Noetherian space", Invertible: "invertible",
});

/** Functions with standard notation. */
const FN: Record<string, (a: string[]) => string> = table({
  "index:": (a) => `{${a[0]}}_{${a[1]}}`,
  "C(": (a) => `C(${a.join(", ")})`,
  "C₀(": (a) => `C_0(${a.join(", ")})`,
  "C_c(": (a) => `C_c(${a.join(", ")})`,
  "Cᵇ(": (a) => `C_b(${a.join(", ")})`,
  "𝓘(": (a) => `\\mathcal{I}(${a.join(", ")})`,
  "match:": (a) => {
    const rows: string[] = [];
    for (let k = 1; k + 1 < a.length; k += 2) rows.push(`${a[k + 1]} & \\text{if } ${a[0]} = ${a[k]}`);
    return `\\begin{cases} ${rows.join(" \\\\ ")} \\end{cases}`;
  },
  "adjoin:": (a) => `${a[0]}(${a.slice(1).join(", ")})`,
  "∠": (a) => `\\angle ${a.join("\\,")}`,
  // The unitors and the associator of a monoidal category: λ_ X, ρ_ X, α_ X Y Z.
  "λ_": (a) => `\\lambda_{${a.join(", ")}}`,
  "ρ_": (a) => `\\rho_{${a.join(", ")}}`,
  "α_": (a) => `\\alpha_{${a.join(", ")}}`,
  // Order theory and relations. [IsTrans α r] and Std.Refl r inside a statement: the relation is the last argument.
  ...Object.fromEntries(
    (
      [
        ["IsTrans", "transitive"], ["IsRefl", "reflexive"], ["IsSymm", "symmetric"], ["IsIrrefl", "irreflexive"], ["IsAntisymm", "antisymmetric"],
        ["Std.Refl", "reflexive"], ["Std.Symm", "symmetric"], ["Std.Irrefl", "irreflexive"], ["Std.Antisymm", "antisymmetric"], ["Std.Asymm", "asymmetric"],
        ["IsPreorder", "a preorder"], ["IsPartialOrder", "a partial order"], ["IsStrictOrder", "a strict order"], ["IsWellOrder", "a well-order"],
      ] as const
    ).map(([k, w]) => [k, (a: string[]) => `${a[a.length - 1]} \\text{ is ${w}}`]),
  ),
  SymmGen: closure("\\leftrightarrow"),
  "Relation.SymmGen": closure("\\leftrightarrow"),
  Acc: (a) => `${a[1]} \\text{ is accessible for } ${a[0]}`,
  "Prod.map": (a) => (a.length === 2 ? `${a[0]} \\times ${a[1]}` : `(${a[0]} \\times ${a[1]})(${a.slice(2).join(", ")})`),
  Sublattice: (a) => `\\text{sublattices of } ${a[0]}`, LatticeHom: (a) => `\\text{lattice homomorphisms } ${a[0]} \\to ${a[1]}`,
  Subtype: (a) => (/^[\\\w{}]+$/.test(a[0]) ? `\\{x \\mid ${a[0]}(x)\\}` : `\\{x \\mid x \\text{ satisfies } ${a[0]}\\}`),
  "Ideal.span": (a) => `\\langle ${a[0]} \\rangle`, "AddSubmonoid.closure": (a) => `\\langle ${a[0]} \\rangle_{+}`,
  "Submonoid.closure": (a) => `\\langle ${a[0]} \\rangle`, "Subgroup.closure": (a) => `\\langle ${a[0]} \\rangle`,
  // Labelled transition systems (CSLib). The system is the first argument; it is written under the arrow.
  Tr: (a) => `${a[1]} \\xrightarrow[${a[0]}]{${a[2]}} ${a[3]}`,
  MTr: (a) => `${a[1]} \\xrightarrow[${a[0]}]{${a[2]}}{}^{*}\\; ${a[3]}`,
  STr: (a) => `${a[1]} \\xRightarrow[${a[0]}]{${a[2]}} ${a[3]}`,
  SMTr: (a) => `${a[1]} \\xRightarrow[${a[0]}]{${a[2]}}{}^{*}\\; ${a[3]}`,
  "τSTr": (a) => `${a[1]} \\xRightarrow[${a[0]}]{\\tau^{*}} ${a[2]}`,
  UnlabelledTr: (a) => (a.length >= 3 ? `${a[1]} \\to_{${a[0]}} ${a[2]}` : `{\\to_{${a[0]}}}`),
  CanReach: (a) => `${a[2]} \\text{ is reachable from } ${a[1]} \\text{ in } ${a[0]}`,
  Execution: (a) => `${a[4]} \\text{ is an execution of } ${a[0]} \\text{ from } ${a[1]} \\text{ to } ${a[3]} \\text{ with labels } ${a[2]}`,
  OmegaExecution: (a) => `${a[1]} \\text{ is an infinite execution of } ${a[0]} \\text{ with labels } ${a[2]}`,
  IsBisimulation: (a) => `${a[2]} \\text{ is a bisimulation between } ${a[0]} \\text{ and } ${a[1]}`,
  IsWeakBisimulation: (a) => `${a[2]} \\text{ is a weak bisimulation between } ${a[0]} \\text{ and } ${a[1]}`,
  IsSWBisimulation: (a) => `${a[2]} \\text{ is an SW-bisimulation between } ${a[0]} \\text{ and } ${a[1]}`,
  IsSimulation: (a) => `${a[2]} \\text{ is a simulation from } ${a[0]} \\text{ to } ${a[1]}`,
  Bisimilarity: sysRelFn("~", 2), HomBisimilarity: sysRelFn("~", 1),
  WeakBisimilarity: sysRelFn("≈", 2), HomWeakBisimilarity: sysRelFn("≈", 1),
  Similarity: sysRelFn("≤", 2), HomSimilarity: sysRelFn("≤", 1),
  SimulationEquiv: sysRelFn("≤≥", 2), HomSimulationEquiv: sysRelFn("≤≥", 1),
  TraceEq: sysRelFn("~tr", 2), HomTraceEq: sysRelFn("~tr", 1),
  // Relations as objects: closures, composition, converse.
  "Relation.TransGen": closure("+"), TransGen: closure("+"),
  "Relation.ReflTransGen": closure("*"), ReflTransGen: closure("*"),
  "Relation.ReflGen": closure("="), ReflGen: closure("="),
  "Relation.EqvGen": closure("\\equiv"), EqvGen: closure("\\equiv"),
  "Relation.Comp": (a) => (a.length >= 4 ? `${a[2]} \\mathrel{(${a[0]} \\mathbin{;} ${a[1]})} ${a[3]}` : `${p(a[0])} \\mathbin{;} ${p(a[1])}`),
  Equivalence: (a) => `${a[0]} \\text{ is an equivalence relation}`,
  Divergent: (a) => `${a[1]} \\text{ is divergent in } ${a[0]}`,
  DeterministicStateLabel: (a) => `${a[0]} \\text{ is deterministic at } ${a[1]} \\text{ for } ${a[2]}`,
  image: (a) => (a.length === 3 ? `\\{ x \\mid ${a[1]} \\xrightarrow[${a[0]}]{${a[2]}} x \\}` : "undefined"),
  imageMultistep: (a) => `\\{ x \\mid ${a[1]} \\xrightarrow[${a[0]}]{${a[2]}}{}^{*}\\; x \\}`,
  reverse: (a) => (a.length === 1 ? `${p(a[0])}^{\\mathrm{rev}}` : "undefined"),
  toLTS: (a) => a[0],
  ωSequence: (a) => `${p(a[0])}^{\\omega}`,
  WithTop: (a) => `${p(a[0])} \\cup \\{\\top\\}`, WithBot: (a) => `${p(a[0])} \\cup \\{\\bot\\}`,
  Reachable: (a) => (a.length >= 3 ? `${a[2]} \\text{ is reachable from } ${a[1]} \\text{ in } ${a[0]}` : `\\text{reachability in } ${a[0]}`),
  IsBridge: (a) => (a.length >= 2 ? `${a[1]} \\text{ is a bridge of } ${a[0]}` : "undefined"),
  Congruent: (a) => `${a[0]} \\text{ and } ${a[1]} \\text{ are congruent}`,
  // Probability: laws of random variables (the measure comes last).
  HasLaw: (a) => `${a[0]} \\text{ has distribution } ${a[1]}${a[2] ? ` \\text{ under } ${a[2]}` : ""}`,
  HasGaussianLaw: (a) => `${a[0]} \\text{ is Gaussian}${a[1] ? ` \\text{ under } ${a[1]}` : ""}`,
  IdentDistrib: (a) => `${a[0]} \\text{ and } ${a[1]} \\text{ are identically distributed}`,
  MemLp: (a) => `${a[0]} \\in L^{${a[1]}}${a[2] ? `(${a[2]})` : ""}`,
  "ENNReal.ofReal": (a) => a[0],
  HasStrictFDerivAt: (a) => `${p(a[0])} \\text{ has strict derivative } ${a[1]} \\text{ at } ${a[2]}`,
  "matrix:": (a) => {
    const cols = Number(a[0]) || 1;
    const rows: string[] = [];
    for (let k = 1; k < a.length; k += cols) rows.push(a.slice(k, k + cols).join(" & "));
    return `\\begin{pmatrix} ${rows.join(" \\\\ ")} \\end{pmatrix}`;
  },
  EuclideanSpace: (a) => (a.length === 2 ? `${a[0]}^{${/^\\\{0, \\dots, (.*) - 1\\\}$/.exec(a[1])?.[1] ?? a[1]}}` : `\\mathrm{EuclideanSpace}`),
  sSup: (a) => `\\sup ${a[0]}`, sInf: (a) => `\\inf ${a[0]}`, "Finset.powerset": (a) => `\\mathcal{P}(${a[0]})`, powerset: (a) => `\\mathcal{P}(${a[0]})`,
  "let:": (a) => `${a[2]} \\quad \\text{where } ${a[0]} = ${a[1]}`,
  "CategoryTheory.shift": (a) => `${p(a[0])}[${a[1]}]`,
  // Calculus on manifolds. The models with corners I, J come first and are not shown.
  MDifferentiable: (a) => `${a[a.length - 1]} \\text{ is differentiable}`,
  MDifferentiableAt: (a) => `${a[a.length - 2]} \\text{ is differentiable at } ${a[a.length - 1]}`,
  MDifferentiableOn: (a) => `${a[a.length - 2]} \\text{ is differentiable on } ${a[a.length - 1]}`,
  MDifferentiableWithinAt: (a) => `${a[a.length - 3]} \\text{ is differentiable at } ${a[a.length - 1]} \\text{ within } ${a[a.length - 2]}`,
  ContMDiff: (a) => `${a[a.length - 1]} \\text{ is } C^{${a[a.length - 2]}}`,
  ContMDiffAt: (a) => `${a[a.length - 2]} \\text{ is } C^{${a[a.length - 3]}} \\text{ at } ${a[a.length - 1]}`,
  ContMDiffOn: (a) => `${a[a.length - 2]} \\text{ is } C^{${a[a.length - 3]}} \\text{ on } ${a[a.length - 1]}`,
  ContMDiffWithinAt: (a) => `${a[a.length - 3]} \\text{ is } C^{${a[a.length - 4]}} \\text{ at } ${a[a.length - 1]} \\text{ within } ${a[a.length - 2]}`,
  mfderiv: (a) => `D${p(a[a.length - 2])}(${a[a.length - 1]})`,
  mfderivWithin: (a) => `D_{${a[a.length - 2]}}${p(a[a.length - 3])}(${a[a.length - 1]})`,
  HasMFDerivAt: (a) => `${a[a.length - 3]} \\text{ has derivative } ${a[a.length - 1]} \\text{ at } ${a[a.length - 2]}`,
  HasMFDerivWithinAt: (a) => `${a[a.length - 4]} \\text{ has derivative } ${a[a.length - 1]} \\text{ at } ${a[a.length - 2]} \\text{ within } ${a[a.length - 3]}`,
  TangentSpace: (a) => `T_{${a[a.length - 1]}}M`,
  tangentMap: (a) => `T${p(a[a.length - 1])}`,
  tangentMapWithin: (a) => `T_{${a[a.length - 1]}}${p(a[a.length - 2])}`,
  UniqueMDiffOn: (a) => `${a[a.length - 1]} \\text{ has unique derivatives}`,
  UniqueMDiffWithinAt: (a) => `${a[a.length - 2]} \\text{ has unique derivatives at } ${a[a.length - 1]}`,
  ContDiffWithinAt: (a) => `${a[2]} \\text{ is } C^{${a[1]}} \\text{ at } ${a[4]} \\text{ within } ${a[3]}`,
  HasAntitoneBasis: (a) => `${a[0]} \\text{ has the decreasing basis } ${a[1]}`,
  "MonoidHom.range": (a) => `\\operatorname{range}(${a[0]})`, "AddMonoidHom.range": (a) => `\\operatorname{range}(${a[0]})`,
  "Polynomial.aeval": (a) => (a.length >= 2 ? `${p(a[1])}(${a[0]})` : `\\operatorname{aeval}(${a[0]})`),
  "Algebra.IsAlgebraic": (a) => `${a[1]} \\text{ is algebraic over } ${a[0]}`,
  Represents: (a) => (a.length === 3 ? `${a[0]} \\text{ represents } ${a[2]} \\text{ in the basis } ${a[1]}` : "undefined"),
  ConnectedComponent: (a) => `\\text{connected components of } ${a[0]}`,
  Walk: (a) => `\\text{walks from } ${a[1]} \\text{ to } ${a[2]} \\text{ in } ${a[0]}`,
  HasBasis: (a) => `${a[0]} \\text{ has basis } ${a[2]} \\text{ over } ${a[1]}`,
  Commensurable: (a) => `${a[0]} \\text{ and } ${a[1]} \\text{ are commensurable}`,
  ArithmeticFunction: (a) => `\\text{arithmetic functions over } ${a[0]}`,
  "Module.End": (a) => `\\operatorname{End}_{${a[0]}}(${a[1]})`,
  ContDiff: (a) => `${a[2]} \\text{ is } C^{${a[1]}}`, ContDiffAt: (a) => `${a[2]} \\text{ is } C^{${a[1]}} \\text{ at } ${a[3]}`,
  ContDiffOn: (a) => `${a[2]} \\text{ is } C^{${a[1]}} \\text{ on } ${a[3]}`,
  AnalyticAt: (a) => `${a[1]} \\text{ is analytic at } ${a[2]}`, AnalyticOn: (a) => `${a[1]} \\text{ is analytic on } ${a[2]}`,
  AnalyticWithinAt: (a) => `${a[1]} \\text{ is analytic at } ${a[3]} \\text{ within } ${a[2]}`,
  AnalyticOnNhd: (a) => `${a[1]} \\text{ is analytic on a neighbourhood of } ${a[2]}`,
  "ProbabilityTheory.variance": (a) => `\\operatorname{Var}[${a[0]}]`, Var: (a) => `\\operatorname{Var}[${a[0]}]`,
  "MonoidHom.mrange": (a) => `\\operatorname{range}(${a[0]})`, mrange: (a) => `\\operatorname{range}(${a[0]})`,
  FreeMonoid: (a) => `\\text{free monoid on } ${a[0]}`, HasCardinalLT: (a) => `|${a[0]}| < ${a[1]}`,
  IsIsolated: (a) => `${a[1]} \\text{ is an isolated vertex of } ${a[0]}`, "SimpleGraph.IsIsolated": (a) => `${a[1]} \\text{ is an isolated vertex of } ${a[0]}`,
  "Filter.cocompact": (a) => `\\operatorname{cocompact}(${a[0]})`, cocompact: (a) => `\\operatorname{cocompact}(${a[0]})`,
  Directed: (a) => `${a[1]} \\text{ is directed for } ${a[0]}`, DirectedOn: (a) => `${a[1]} \\text{ is directed for } ${a[0]}`,
  LipschitzWith: (a) => `${a[1]} \\text{ is } ${a[0]}\\text{-Lipschitz}`, LipschitzOnWith: (a) => `${a[1]} \\text{ is } ${a[0]}\\text{-Lipschitz on } ${a[2]}`,
  ClusterPt: (a) => `${a[0]} \\text{ is a cluster point of } ${a[1]}`, MapClusterPt: (a) => `${a[0]} \\text{ is a cluster point of } ${a[2]} \\text{ along } ${a[1]}`,
  "Cardinal.lift": (a) => a[0], MvPolynomial: (a) => `${a[1]}[X_i : i \\in ${a[0]}]`,
  LinearIndependent: (a) => `${a[1]} \\text{ is linearly independent over } ${a[0]}`,
  FermatPsp: (a) => `${a[0]} \\text{ is a Fermat pseudoprime to base } ${a[1]}`,
  "Real.sqrt": (a) => `\\sqrt{${a[0]}}`, "Real.exp": (a) => `e^{${a[0]}}`, "Complex.exp": (a) => `e^{${a[0]}}`, "Real.log": (a) => `\\log ${p(a[0])}`,
  "Real.sin": (a) => `\\sin ${p(a[0])}`, "Real.cos": (a) => `\\cos ${p(a[0])}`, "Real.tan": (a) => `\\tan ${p(a[0])}`, "Real.arctan": (a) => `\\arctan ${p(a[0])}`,
  "Nat.gcd": (a) => `\\gcd(${a.join(", ")})`, gcd: (a) => `\\gcd(${a.join(", ")})`, "Nat.lcm": (a) => `\\operatorname{lcm}(${a.join(", ")})`,
  "Int.gcd": (a) => `\\gcd(${a.join(", ")})`, "Finset.card": (a) => `|${a[0]}|`, "Fintype.card": (a) => `|${a[0]}|`, "Nat.card": (a) => `|${a[0]}|`,
  "Set.ncard": (a) => `|${a[0]}|`, card: (a) => `|${a[0]}|`, ncard: (a) => `|${a[0]}|`, natAbs: (a) => `|${a[0]}|`,
  factorial: (a) => `${p(a[0])}!`, sqrt: (a) => `\\sqrt{${a[0]}}`, succ: (a) => `${a[0]} + 1`, toReal: (a) => a[0], toNat: (a) => a[0],
  "Finset.range": (a) => {
    const m = /^(.*) \+ 1$/.exec(a[0]);
    return m ? `\\{0, \\dots, ${m[1]}\\}` : `\\{0, \\dots, ${a[0]} - 1\\}`;
  }, "Finset.Icc": (a) => `\\{${a[0]}, \\dots, ${a[1]}\\}`,
  "Finset.Ico": (a) => `\\{${a[0]}, \\dots, ${a[1]} - 1\\}`, "Set.Icc": (a) => `[${a[0]}, ${a[1]}]`, "Set.Ico": (a) => `[${a[0]}, ${a[1]})`,
  "Set.Ioc": (a) => `(${a[0]}, ${a[1]}]`, "Set.Ioo": (a) => `(${a[0]}, ${a[1]})`, "Set.Ici": (a) => `[${a[0]}, \\infty)`, "Set.Ioi": (a) => `(${a[0]}, \\infty)`,
  "Set.univ": () => `\\text{everything}`, "Nat.succ": (a) => `${a[0]} + 1`, "Nat.factorial": (a) => `${p(a[0])}!`, max: (a) => `\\max(${a.join(", ")})`,
  min: (a) => `\\min(${a.join(", ")})`, abs: (a) => `|${a[0]}|`, "Int.natAbs": (a) => `|${a[0]}|`, "Int.toNat": (a) => `${a[0]}`,
  deriv: (a) => (a.length > 1 ? `${p(a[0])}'(${a[1]})` : `${p(a[0])}'`), "Matrix.det": (a) => `\\det ${p(a[0])}`, dist: (a) => `d(${a.join(", ")})`,
  norm: (a) => `\\lVert ${a[0]} \\rVert`, "Polynomial.eval": (a) => `${p(a[1])}(${a[0]})`, "Polynomial.degree": (a) => `\\deg ${p(a[0])}`,
  "Polynomial.natDegree": (a) => `\\deg ${p(a[0])}`, "Nat.choose": (a) => `\\binom{${a[0]}}{${a[1]}}`, "Real.pi": () => "\\pi", "Real.rpow": (a) => `${p(a[0])}^{${a[1]}}`,
  Fin: (a) => (/^\d+$/.test(a[0]) ? (Number(a[0]) <= 6 ? `\\{${[...Array(Number(a[0])).keys()].join(", ")}\\}` : `\\{0, \\dots, ${Number(a[0]) - 1}\\}`) : `\\{0, \\dots, ${a[0]} - 1\\}`), "Nat.totient": (a) => `\\varphi(${a[0]})`, "Nat.divisors": (a) => `\\{d : d \\mid ${a[0]}\\}`,
  "Set.range": (a) => `\\operatorname{range} ${p(a[0])}`, "Finset.sum": (a) => `\\sum_{${a[0]}} ${a[1] ?? ""}`, "Real.cosh": (a) => `\\cosh ${p(a[0])}`,
  ZMod: (a) => `\\mathbb{Z}/${a[0]}\\mathbb{Z}`, Set: (a) => `\\mathcal{P}(${a[0]})`, Finset: (a) => `\\mathcal{P}_{\\mathrm{fin}}(${a[0]})`,
  List: (a) => `\\mathrm{List}(${a[0]})`, Polynomial: (a) => `${a[0]}[X]`,
  Submodule: (a) => (a.length > 1 ? `\\text{submodules of } ${a[1]} \\text{ over } ${a[0]}` : `\\text{submodules over } ${a[0]}`),
  // `(μ : Measure Ω).real s`: the measure of a set, as a real number.
  real: (a) => (a.length === 2 ? `${a[0].replace(/^\\mathrm\{(.*)\}$/, "$1")}(${a[1]})` : `\\operatorname{real}(${a.join(", ")})`),
  "Nat.minFac": (a) => `\\operatorname{minFac}(${a[0]})`, minFac: (a) => `\\operatorname{minFac}(${a[0]})`,
  IsUniform: (a) => (a.length > 1 ? `${a[1]} \\text{ is uniform on } ${a[0]}` : `\\text{uniform on } ${a[0]}`),
  IndepFun: (a) => (a.length > 1 ? `${a[0]} \\text{ and } ${a[1]} \\text{ are independent}` : `${a[0]} \\text{ independent}`),
  // Structures over a type, read as their elements: `Subgroup G` → "subgroups of G".
  Option: (a) => `${p(a[0])} \\cup \\{\\text{none}\\}`, Multiset: (a) => `\\text{finite multisets of } ${a[0]}`,
  Subgroup: (a) => `\\text{subgroups of } ${a[0]}`, AddSubgroup: (a) => `\\text{additive subgroups of } ${a[0]}`,
  Ideal: (a) => `\\text{ideals of } ${a[0]}`, Subring: (a) => `\\text{subrings of } ${a[0]}`, Subfield: (a) => `\\text{subfields of } ${a[0]}`,
  Matrix: (a) => (a.length === 3 ? `${a[2]}^{${a[0]} \\times ${a[1]}}` : `\\text{matrices}`), Equiv: (a) => `${a[0]} \\simeq ${a[1]}`,
  "Function.update": (a) => `${p(a[0])}[${a[1]} \\mapsto ${a[2]}]`, "Function.const": (a) => `\\text{the constant } ${a[a.length - 1]}`,
  "Sum.elim": (a) => `[${a[0]}, ${a[1]}]`, "Sum.inl": (a) => `\\iota_1(${a[0]})`, "Sum.inr": (a) => `\\iota_2(${a[0]})`,
  "Prod.fst": (a) => subOf(p(a[0]), "1"), "Prod.snd": (a) => subOf(p(a[0]), "2"), fst: (a) => subOf(p(a[0]), "1"), snd: (a) => subOf(p(a[0]), "2"),
  "Finset.filter": (a) => `\\{x \\in ${a[1]} \\mid ${a[0]}(x)\\}`, "Finset.image": (a) => `${p(a[0])}(${a[1]})`, "Set.image": (a) => `${p(a[0])}(${a[1]})`,
  "Finset.Ioc": (a) => `\\{${a[0]} + 1, \\dots, ${a[1]}\\}`, "Finset.Ioo": (a) => `\\{${a[0]} + 1, \\dots, ${a[1]} - 1\\}`,
  "Int.floor": (a) => `\\lfloor ${a[0]} \\rfloor`, "Int.ceil": (a) => `\\lceil ${a[0]} \\rceil`, "Int.fract": (a) => `\\{${a[0]}\\}`,
  "Nat.sqrt": (a) => `\\lfloor \\sqrt{${a[0]}} \\rfloor`, "Real.logb": (a) => `\\log_{${a[0]}} ${p(a[1])}`, exp: (a) => `e^{${a[0]}}`,
  "Complex.abs": (a) => `|${a[0]}|`, "Complex.re": (a) => `\\operatorname{Re} ${p(a[0])}`, "Complex.im": (a) => `\\operatorname{Im} ${p(a[0])}`,
  "Polynomial.roots": (a) => `\\text{roots of } ${a[0]}`, "Polynomial.X": () => `X`, "Polynomial.C": (a) => a[0],
  "Nat.digits": (a) => `\\text{digits of } ${a[1]} \\text{ in base } ${a[0]}`, "List.sum": (a) => `\\sum ${a[0]}`, "List.length": (a) => `|${a[0]}|`,
  "Nat.primeFactors": (a) => `\\text{prime factors of } ${a[0]}`, "Nat.factorization": (a) => `\\text{factorization of } ${a[0]}`,
  ite: (a) => `\\begin{cases} ${a[1]} & \\text{if } ${a[0]} \\\\ ${a[2]} & \\text{otherwise} \\end{cases}`,
  "⋂₀": (a) => `\\bigcap ${a[0]}`, "⋃₀": (a) => `\\bigcup ${a[0]}`,
  "padicValNat": (a) => `v_{${a[0]}}(${a[1]})`,
  // Intervals with `open Set`; Finset intervals are written with their namespace.
  Icc: (a) => `[${a[0]}, ${a[1]}]`, Ico: (a) => `[${a[0]}, ${a[1]})`, Ioc: (a) => `(${a[0]}, ${a[1]}]`, Ioo: (a) => `(${a[0]}, ${a[1]})`,
  Ici: (a) => `[${a[0]}, \\infty)`, Ioi: (a) => `(${a[0]}, \\infty)`, Iic: (a) => `(-\\infty, ${a[0]}]`, Iio: (a) => `(-\\infty, ${a[0]})`,
  "Set.Iic": (a) => `(-\\infty, ${a[0]}]`, "Set.Iio": (a) => `(-\\infty, ${a[0]})`,
  "Function.LeftInverse": (a) => `${p(a[0])} \\circ ${p(a[1])} = \\mathrm{id}`, LeftInverse: (a) => `${p(a[0])} \\circ ${p(a[1])} = \\mathrm{id}`,
  "Function.RightInverse": (a) => `${p(a[1])} \\circ ${p(a[0])} = \\mathrm{id}`, RightInverse: (a) => `${p(a[1])} \\circ ${p(a[0])} = \\mathrm{id}`,
  // Predicates of two things, said the way a paper says them.
  ContinuousOn: (a) => `${a[0]} \\text{ is continuous on } ${a[1]}`,
  DifferentiableOn: (a) => `${a[a.length - 2]} \\text{ is differentiable on } ${a[a.length - 1]}`,
  MonotoneOn: (a) => `${a[0]} \\text{ is monotone on } ${a[1]}`, AntitoneOn: (a) => `${a[0]} \\text{ is antitone on } ${a[1]}`,
  StrictMonoOn: (a) => `${a[0]} \\text{ is strictly increasing on } ${a[1]}`, StrictAntiOn: (a) => `${a[0]} \\text{ is strictly decreasing on } ${a[1]}`,
  ConvexOn: (a) => `${a[a.length - 1]} \\text{ is convex on } ${a[a.length - 2]}`, ConcaveOn: (a) => `${a[a.length - 1]} \\text{ is concave on } ${a[a.length - 2]}`,
  StrictConvexOn: (a) => `${a[a.length - 1]} \\text{ is strictly convex on } ${a[a.length - 2]}`,
  IsGreatest: (a) => `${a[1]} \\text{ is the greatest element of } ${a[0]}`, IsLeast: (a) => `${a[1]} \\text{ is the least element of } ${a[0]}`,
  IsLUB: (a) => `${a[1]} = \\sup ${a[0]}`, IsGLB: (a) => `${a[1]} = \\inf ${a[0]}`,
  IsLocalMin: (a) => `${a[0]} \\text{ has a local minimum at } ${a[1]}`, IsLocalMax: (a) => `${a[0]} \\text{ has a local maximum at } ${a[1]}`,
  IsMinOn: (a) => `${a[0]} \\text{ has its minimum on } ${a[1]} \\text{ at } ${a[2]}`, IsMaxOn: (a) => `${a[0]} \\text{ has its maximum on } ${a[1]} \\text{ at } ${a[2]}`,
  Periodic: (a) => `${a[0]} \\text{ is periodic with period } ${a[1]}`, "Function.Periodic": (a) => `${a[0]} \\text{ is periodic with period } ${a[1]}`,
  Antiperiodic: (a) => `${a[0]}(x + ${a[1]}) = -${a[0]}(x) \\text{ for all } x`, "Function.Antiperiodic": (a) => `${a[0]}(x + ${a[1]}) = -${a[0]}(x) \\text{ for all } x`,
  Integrable: (a) => (a.length > 1 ? `${a[0]} \\text{ is integrable for } ${a[1]}` : `${a[0]} \\text{ is integrable}`),
  AEMeasurable: (a) => (a.length > 1 ? `${a[0]} \\text{ is a.e. measurable for } ${a[1]}` : `${a[0]} \\text{ is a.e. measurable}`),
  IsSeparable: (a) => (a.length > 1 ? `${a[1]} \\text{ is separable over } ${a[0]}` : `${a[0]} \\text{ is separable}`),
  "Algebra.IsSeparable": (a) => `${a[1]} \\text{ is separable over } ${a[0]}`,
  IsPrimitiveRoot: (a) => `${a[0]} \\text{ is a primitive } ${a[1]}\\text{-th root of unity}`,
  NeZero: (a) => `${a[0]} \\neq 0`,
  IsRoot: (a) => (a.length > 1 ? `${a[1]} \\text{ is a root of } ${a[0]}` : `\\operatorname{IsRoot}(${a.join(", ")})`),
  "Polynomial.IsRoot": (a) => (a.length > 1 ? `${a[1]} \\text{ is a root of } ${a[0]}` : `\\operatorname{IsRoot}(${a.join(", ")})`),
  "Units.map": (a) => `${p(a[0])}^{\\times}${a.length > 1 ? `(${a[1]})` : ""}`, "MonoidHom.id": (a) => idOn(a), "AddMonoidHom.id": (a) => idOn(a),
  Spec: (a) => `\\operatorname{Spec} ${p(a[0])}`, "AlgebraicGeometry.Spec": (a) => `\\operatorname{Spec} ${p(a[0])}`,
  GaloisField: (a) => `\\mathbb{F}_{${supBase(a[0])}^{${a[1]}}}`,
  IsSplittingField: (a) => `${a[1]} \\text{ is a splitting field of } ${a[2] ?? "f"} \\text{ over } ${a[0]}`,
  SemiconjBy: (a) => `${a[0]} ${a[1]} = ${a[2]} ${a[0]}`,
  HasFPowerSeriesAt: (a) => `${a[0]} \\text{ has the power series } ${a[1]} \\text{ at } ${a[2]}`,
  HasFPowerSeriesOnBall: (a) => `${a[0]} \\text{ has the power series } ${a[1]} \\text{ on } B(${a[2]}, ${a[3]})`,
  "Opposite.op": (a) => `${p(a[0])}^{\\mathrm{op}}`, "Opposite.unop": (a) => `${p(a[0])}^{\\mathrm{unop}}`,
  "AlgHom.id": (a) => idOn(a), "RingHom.id": (a) => idOn(a), "LinearMap.id": (a) => idOn(a), "Equiv.refl": (a) => idOn(a),
  "Additive.ofMul": (a) => a[0], "Multiplicative.ofAdd": (a) => a[0], "Additive.toMul": (a) => a[0], "Multiplicative.toAdd": (a) => a[0],
  "EMetric.ball": (a) => `B(${a[0]}, ${a[1]})`, "Metric.eball": (a) => `B(${a[0]}, ${a[1]})`, "EMetric.closedBall": (a) => `\\overline{B}(${a[0]}, ${a[1]})`,
  Indep: (a) => `${a[0]} \\text{ and } ${a[1]} \\text{ are independent}`, IndepSet: (a) => `${a[0]} \\text{ and } ${a[1]} \\text{ are independent}`,
  IndepSets: (a) => `${a[0]} \\text{ and } ${a[1]} \\text{ are independent}`, iIndep: (a) => `${a[0]} \\text{ are independent}`,
  iIndepFun: (a) => `\\text{the } ${a[a.length - 2] ?? a[0]} \\text{ are independent}`,
  ContinuousAt: (a) => `${a[0]} \\text{ is continuous at } ${a[1]}`,
  ContinuousWithinAt: (a) => `${a[0]} \\text{ is continuous at } ${a[2]} \\text{ within } ${a[1]}`,
  DifferentiableAt: (a) => `${a[a.length - 2]} \\text{ is differentiable at } ${a[a.length - 1]}`,
  DifferentiableWithinAt: (a) => `${a[a.length - 3]} \\text{ is differentiable at } ${a[a.length - 1]} \\text{ within } ${a[a.length - 2]}`,
  fderiv: (a) => `D${p(a[a.length - 2])}(${a[a.length - 1]})`, fderivWithin: (a) => `D${p(a[a.length - 3])}(${a[a.length - 1]})`,
  derivWithin: (a) => `${p(a[0])}'(${a[2]})`, "OfNat.ofNat": (a) => a[0], ofNat: (a) => a[0], "Order.succ": (a) => `\\operatorname{succ}(${a[0]})`,
  "Order.pred": (a) => `\\operatorname{pred}(${a[0]})`, det: (a) => `\\det ${p(a[0])}`, conj: (a) => `\\overline{${a[0]}}`,
  re: (a) => `\\operatorname{Re} ${p(a[0])}`, im: (a) => `\\operatorname{Im} ${p(a[0])}`, "RCLike.re": (a) => `\\operatorname{Re} ${p(a[0])}`,
  trace: (a) => `\\operatorname{tr} ${p(a[a.length - 1])}`, rank: (a) => `\\operatorname{rank} ${p(a[a.length - 1])}`,
  "Module.rank": (a) => `\\operatorname{rank}_{${a[0]}} ${a[1]}`, span: (a) => `\\operatorname{span}_{${a[0]}} ${p(a[1])}`,
  "Submodule.span": (a) => `\\operatorname{span}_{${a[0]}} ${p(a[1])}`,
  uIcc: (a) => `[\\min(${a[0]}, ${a[1]}), \\max(${a[0]}, ${a[1]})]`, "Set.uIcc": (a) => `[\\min(${a[0]}, ${a[1]}), \\max(${a[0]}, ${a[1]})]`,
  orderOf: (a) => `\\operatorname{ord}(${a[0]})`, addOrderOf: (a) => `\\operatorname{ord}(${a[0]})`, 
  Sylow: (a) => `\\operatorname{Syl}_{${a[0]}}(${a[1]})`, IsPGroup: (a) => `${a[1]} \\text{ is a } ${a[0]}\\text{-group}`,
  Adj: (a) => (a.length === 3 ? `${a[1]} \\sim_{${a[0]}} ${a[2]}` : `\\operatorname{Adj}(${a.join(", ")})`),
  EqOn: (a) => `${a[0]} = ${a[1]} \\text{ on } ${a[2]}`, "Set.EqOn": (a) => `${a[0]} = ${a[1]} \\text{ on } ${a[2]}`,
  InjOn: (a) => `${a[0]} \\text{ is injective on } ${a[1]}`, "Set.InjOn": (a) => `${a[0]} \\text{ is injective on } ${a[1]}`,
  SurjOn: (a) => `${a[0]}(${a[1]}) \\supseteq ${a[2]}`, "Set.SurjOn": (a) => `${a[0]}(${a[1]}) \\supseteq ${a[2]}`,
  MapsTo: (a) => `${a[0]}(${a[1]}) \\subseteq ${a[2]}`, "Set.MapsTo": (a) => `${a[0]}(${a[1]}) \\subseteq ${a[2]}`,
  HasSum: (a) => `\\sum ${p(a[0])} = ${a[1]}`, HasProd: (a) => `\\prod ${p(a[0])} = ${a[1]}`,
  HasDerivAt: (a) => `${p(a[0])} \\text{ has derivative } ${a[1]} \\text{ at } ${a[2]}`,
  HasDerivWithinAt: (a) => `${p(a[0])} \\text{ has derivative } ${a[1]} \\text{ at } ${a[3]} \\text{ within } ${a[2]}`,
  HasStrictDerivAt: (a) => `${p(a[0])} \\text{ has derivative } ${a[1]} \\text{ at } ${a[2]}`,
  HasFDerivAt: (a) => `${p(a[0])} \\text{ has derivative } ${a[1]} \\text{ at } ${a[2]}`,
  HasFDerivWithinAt: (a) => `${p(a[0])} \\text{ has derivative } ${a[1]} \\text{ at } ${a[3]} \\text{ within } ${a[2]}`,
  Filter: (a) => `\\text{filters on } ${a[0]}`, Measure: (a) => `\\text{measures on } ${a[0]}`, "MeasureTheory.Measure": (a) => `\\text{measures on } ${a[0]}`,
  MeasurableSpace: (a) => `\\sigma\\text{-algebras on } ${a[0]}`, SimpleGraph: (a) => `\\text{simple graphs on } ${a[0]}`,
  Sym2: (a) => `\\text{unordered pairs in } ${a[0]}`, ringChar: (a) => `\\operatorname{char}(${a[0]})`, normalizer: (a) => `N(${a[0]})`,
  zpowers: (a) => `\\langle ${a[0]} \\rangle`, "Subgroup.zpowers": (a) => `\\langle ${a[0]} \\rangle`, 
  interior: (a) => `\\operatorname{int} ${p(a[0])}`, frontier: (a) => `\\partial ${p(a[0])}`, "Metric.ball": (a) => `B(${a[0]}, ${a[1]})`,
  "Metric.closedBall": (a) => `\\overline{B}(${a[0]}, ${a[1]})`, ball: (a) => `B(${a[0]}, ${a[1]})`, closedBall: (a) => `\\overline{B}(${a[0]}, ${a[1]})`,
  "Real.arcsin": (a) => `\\arcsin ${p(a[0])}`, "Real.arccos": (a) => `\\arccos ${p(a[0])}`, "Real.sinh": (a) => `\\sinh ${p(a[0])}`,
  "Complex.log": (a) => `\\log ${p(a[0])}`, "Complex.sin": (a) => `\\sin ${p(a[0])}`, "Complex.cos": (a) => `\\cos ${p(a[0])}`,
  log: (a) => `\\log ${p(a[0])}`, sin: (a) => `\\sin ${p(a[0])}`, cos: (a) => `\\cos ${p(a[0])}`, tan: (a) => `\\tan ${p(a[0])}`,
  "Finset.prod": (a) => `\\prod_{${a[0]}} ${a[1] ?? ""}`, finrank: (a) => `\\dim_{${a[0]}} ${a[1]}`, "Module.finrank": (a) => `\\dim_{${a[0]}} ${a[1]}`,
  // f^[n] x: the n-th derivative is p^{(n)}; any other map is composed with itself n times.
  "iterate:": (a) =>
    /derivative|deriv\b/.test(a[0])
      ? a.length > 2 ? `${supBase(p(a[2]))}^{(${a[1]})}` : `\\mathrm{D}^{${a[1]}}`
      : `${supBase(a[0])}^{\\circ ${a[1]}}${a.length > 2 ? `(${a.slice(2).join(", ")})` : ""}`,
  "Module.Finite": (a) => `${a[1]} \\text{ is a finitely generated } ${a[0]}\\text{-module}`,
  "Module.Free": (a) => `${a[1]} \\text{ is a free } ${a[0]}\\text{-module}`,
  "Module.Projective": (a) => `${a[1]} \\text{ is a projective } ${a[0]}\\text{-module}`,
  FiniteDimensional: (a) => `${a[1]} \\text{ is finite-dimensional over } ${a[0]}`,
  "Matrix.IsHermitian": (a) => `${a[0]} = ${supBase(a[0])}^{*}`,
  "Matrix.IsSymm": (a) => `${a[0]} = ${supBase(a[0])}^{T}`,
  IsSymm: (a) => `${a[0]} = ${supBase(a[0])}^{T}`,
  IsHermitian: (a) => `${a[0]} = ${supBase(a[0])}^{*}`, PosDef: (a) => `${a[0]} \\succ 0`, PosSemidef: (a) => `${a[0]} \\succeq 0`,
  "Matrix.PosDef": (a) => `${a[0]} \\succ 0`,
  "Matrix.PosSemidef": (a) => `${a[0]} \\succeq 0`,
  "Polynomial.derivative": (a) => `${p(a[0])}'`, derivative: (a) => `${p(a[0])}'`, "Matrix.trace": (a) => `\\operatorname{tr} ${p(a[0])}`,
  "Matrix.transpose": (a) => `${p(a[0])}^{T}`, inner: (a) => `\\langle ${a.slice(-2).join(", ")} \\rangle`, 
   "Cardinal.mk": (a) => `\\#${p(a[0])}`, "Nat.primeCounting": (a) => `\\pi(${a[0]})`, "Nat.log": (a) => `\\lfloor \\log_{${a[0]}} ${a[1]} \\rfloor`,
});

/** Standard functions named on their own (not applied), as in `log '' s` or `Periodic cos (2π)`. */
const OPNAME: Record<string, string> = table({
  log: "\\log", "Real.log": "\\log", exp: "\\exp", "Real.exp": "\\exp", "Complex.exp": "\\exp", sin: "\\sin", "Real.sin": "\\sin",
  cos: "\\cos", "Real.cos": "\\cos", tan: "\\tan", "Real.tan": "\\tan", sinh: "\\sinh", cosh: "\\cosh", arctan: "\\arctan",
  "Real.arctan": "\\arctan", arcsin: "\\arcsin", arccos: "\\arccos", "Real.sqrt": "\\sqrt{\\cdot}", sqrt: "\\sqrt{\\cdot}",
});

/** Parenthesize a printed expression if it is not a single symbol. */
/** `base_{sub}`, bracing a base that already has a subscript: σ₁.1 is {σ₁}₁, not the invalid σ_1_1. */
function subOf(base: string, sub: string): string {
  return /_(\{[^{}]*\}|\w)$/.test(base) ? `{${base}}_{${sub}}` : `${base}_{${sub}}`;
}

/** The identity map, on the space named last when one is given: id_H, not id(H). */
function idOn(a: string[]): string {
  const on = a[a.length - 1];
  return on && /^[\w\\{}^']+$/.test(on) ? `\\mathrm{id}_{${on}}` : `\\mathrm{id}`;
}

function p(s: string): string {
  // |x|, ‖x‖, ⌊x⌋ are already delimited.
  if (/^\\(left\||lVert|lfloor|lceil|langle)/.test(s) && /\\(right\||rVert|rfloor|rceil|rangle)$/.test(s)) return s;
  if (!(/^[\w\\{}^'.]+$/.test(s) && !/[+\-=<>]/.test(s))) return `(${s})`;
  // Raising lts^{rev} again needs brackets: (lts^{rev})^{rev}.
  return supBase(s);
}

/** Mathlib's superscript suffixes on a name: Mˣ (units), Gᵐᵒᵖ (opposite), αᵒᵈ (order dual), Aᵀ. */
const SUP_SUFFIX: [string, string][] = [
  ["ᵐᵒᵖ", "\\mathrm{mop}"], ["ᵃᵒᵖ", "\\mathrm{aop}"], ["ᵒᵖ", "\\mathrm{op}"], ["ᵒᵈ", "\\mathrm{od}"], ["ˣ", "\\times"], ["ᵀ", "T"], ["ᴴ", "H"], ["ᶜ", "c"], ["ᗮ", "\\perp"],
];

function ident(v: string): string {
  if (TYPES[v]) return TYPES[v];
  if (v === "𝟙" || v === "𝟙_") return "\\mathbb{1}";
  if (v === "λ_" || v === "ρ_" || v === "α_") return { "λ_": "\\lambda", "ρ_": "\\rho", "α_": "\\alpha" }[v]!;
  const suffix = SUP_SUFFIX.find(([s]) => v.length > s.length && v.endsWith(s));
  if (suffix) return `${supBase(ident(v.slice(0, -suffix[0].length)))}^{${suffix[1]}}`;
  const base = v.replace(/^.*\./, ""); // drop namespaces in display
  let out = "";
  let sub = "";
  for (const ch of base) {
    if (SUB[ch]) sub += SUB[ch];
    else if (GREEK[ch]) out += GREEK[ch] + " ";
    else out += ch;
  }
  out = out.trim().replace(/ '/g, "'");
  if (out === "π") out = "\\pi";
  // s1, h2, r12: a letter numbered with plain digits reads like s₁.
  const numbered = /^([A-Za-z]|\\[a-zA-Z]+)(\d+)$/.exec(out);
  if (numbered && !sub) return `${numbered[1]}_{${numbered[2]}}`;
  if (/^[A-Za-z]$/.test(out) || /^\\[a-zA-Z]+$/.test(out)) return sub ? `${out}_{${sub}}` : out;
  // x', α'': a letter with primes.
  if (/^(?:[A-Za-z]|\\[a-zA-Z]+)'+$/.test(out)) return sub ? `${out}_{${sub}}` : out;
  const esc = out.replace(/_/g, "\\_").replace(/'/g, "'");
  return `\\mathrm{${esc}}${sub ? `_{${sub}}` : ""}`;
}

interface Ctx {
  unknown: number;
  /** Show Lean's conversions (↑x, (x : T)) instead of hiding them as paper does. */
  casts?: boolean;
  /** Names and symbols the rules had no translation for: candidates for new rules. */
  misses: Set<string>;
}

/* What needs brackets on paper although Lean's precedence does not ask for them. */
const TRIG = /^\\(sin|cos|tan|cot|sinh|cosh|tanh)\s+/;
/** Operators written without brackets around their argument: log x, det M. What follows would join the argument. */
const OPEN_FN = /^\\(?:sin|cos|tan|cot|sinh|cosh|tanh|arcsin|arccos|arctan|log|ln|exp|det|deg|dim|ker)\s+\S/;
const isOp = (n: Node, op: string): boolean => n.k === "bin" && n.op === op;
const SET_OPS = new Set(["∪", "∩", "\\"]);
/** s ∖ t ∪ u, s ∪ t ∩ u: mixed set operations have no agreed order. */
const mixedSets = (op: string, x: Node): boolean => SET_OPS.has(op) && x.k === "bin" && SET_OPS.has(x.op) && (x.op !== op || op === "\\");
/** Whether a factor ends in an unbracketed argument: log x, 2 log x. */
function openEnded(n: Node, c: Ctx): boolean {
  if (n.k === "app") return OPEN_FN.test(printApp(n, c, 70));
  return n.k === "bin" && n.op === "*" && openEnded(n.r, c);
}
/** ℕ → ℝ, Finset α → β: a type of functions, not an implication. Single letters stay undecided (A → B may be logic). */
const TYPE_MAKERS = /^(Finset|Set|Fin|List|Multiset|Option|Matrix|EuclideanSpace|Submodule|Polynomial|ZMod|Bool|Type|Prop)$/;
function isTypeArrow(n: Node): boolean {
  const isType = (x: Node): boolean =>
    x.k === "id" ? x.v in TYPE_WORDS || TYPE_MAKERS.test(x.v) : x.k === "app" ? x.f.k === "id" && TYPE_MAKERS.test(x.f.v) : x.k === "bin" && (x.op === "×" || x.op === "→") && (isType(x.l) || isType(x.r));
  return n.k === "bin" && (isType(n.l) || isType(n.r));
}
/** The conditions under a sum: B ∈ D ∧ B ⊆ A is "B ∈ D, B ⊆ A". */
const underSum = (n: Node, c: Ctx): string => conjuncts(n).map((x) => print(x, c, 31)).join(",\\ ");
/** ∑ f(i) + c: does c belong to the sum? */
const endsInBig = (n: Node): boolean => n.k === "big" || (n.k === "bin" && (n.op === "+" || n.op === "-" || n.op === "*") && endsInBig(n.r));
const startsWithBig = (n: Node): boolean => n.k === "big" || (n.k === "bin" && startsWithBig(n.l));
/** Whether the first \\left( closes at the very end. */
function wholeBracket(s: string): boolean {
  let depth = 0;
  for (const m of s.matchAll(/\\(left|right)(?![a-z])/g)) {
    depth += m[1] === "left" ? 1 : -1;
    if (depth === 0) return m.index! + m[0].length + 1 === s.length;
  }
  return false;
}
/** Names a set comprehension may bind when Lean left the variable out: (i ∈ ·). */
const FRESH = ["x", "y", "z", "u", "w"];
function fresh(n: Node[]): string {
  const src = JSON.stringify(n);
  return FRESH.find((v) => !localNames.has(v) && !src.includes(`"${v}"`)) ?? "\\xi";
}
function fillHole(n: Node, v: string): Node {
  if (n.k === "id") return n.v === "·" ? { k: "id", v } : n;
  if (n.k === "bin") return { ...n, l: fillHole(n.l, v), r: fillHole(n.r, v) };
  if (n.k === "un" || n.k === "post" || n.k === "wrap" || n.k === "cast") return { ...n, e: fillHole(n.e, v) };
  if (n.k === "app") return { ...n, f: fillHole(n.f, v), args: n.args.map((a) => fillHole(a, v)) };
  return n;
}
/** s.filter p, Finset.filter p s: the set { x ∈ s | p x }. */
function comprehension(pred: Node, set: Node, c: Ctx): string {
  const v = pred.k === "bind" && pred.q === "λ" && pred.vars.length === 1 ? pred.vars[0] : fresh([pred, set]);
  const holed = fillHole(pred, v);
  const body = pred.k === "bind" && pred.q === "λ" ? pred.body : JSON.stringify(holed) !== JSON.stringify(pred) ? holed : ({ k: "app", f: pred, args: [{ k: "id", v }] } as Node);
  const all = set.k === "id" && /^(Finset\.)?univ$/.test(set.v);
  return `\\{ ${ident(v)}${all ? "" : ` \\in ${print(set, c, 51)}`} \\mid ${print(body, c)} \\}`;
}

/* ---- Division of whole numbers. In Lean 7 / 2 = 3 on ℕ and ℤ: on paper that is ⌊7/2⌋, not 7/2. ---- */

/** "N" or "Z": certainly a whole number. "x": another type, or not known. null: a numeral, which takes the type of what is beside it. */
type Whole = "N" | "Z" | "x" | null;
const ARITH = new Set(["+", "-", "*", "/", "%"]);
const COMPARE = new Set(["=", "≠", "<", ">", "≤", "≥", "∣"]);
const wholeType = (t: Node): Whole => (t.k === "id" && /^(ℕ|Nat)$/.test(t.v) ? "N" : t.k === "id" && /^(ℤ|Int)$/.test(t.v) ? "Z" : "x");
/** Functions whose value is a natural number whatever they are given. */
const COUNTS = /(^|\.)(card|ncard|natAbs|toNat|length|natDegree|finrank)$|^Nat\.(choose|factorial|log|sqrt|gcd|lcm|succ|pred|totient)$/;
const joinWhole = (a: Whole, b: Whole): Whole => (a === "x" || b === "x" ? "x" : a === null ? b : b === null ? a : a === "Z" || b === "Z" ? "Z" : "N");

/** The type of the arithmetic at n. Lean gives a whole tree of + - * / and its comparison one type, the largest among its leaves. */
function wholeNumbers(n: Node): Whole {
  switch (n.k) {
    case "num":
      return /^\d+$/.test(n.v) ? null : "x";
    case "id":
      return localWhole.get(n.v) ?? (COUNTS.test(n.v) ? "N" : "x");
    case "cast":
      return wholeType(n.ty);
    case "un":
      return n.op === "-" ? wholeNumbers(n.e) : "x";
    case "post":
      return n.op === "!" ? "N" : "x";
    case "app":
      return n.f.k === "id" && COUNTS.test(n.f.v) ? "N" : "x";
    case "big":
      return n.op === "∑" || n.op === "∏" ? withBound(n, () => wholeNumbers(n.body)) : "x";
    case "bin":
      return n.op === "^" ? wholeNumbers(n.l) : ARITH.has(n.op) || COMPARE.has(n.op) ? joinWhole(wholeNumbers(n.l), wholeNumbers(n.r)) : "x";
    default:
      return "x";
  }
}

/** The same tree with every arithmetic step marked as on whole numbers, or not. Its leaves are separate trees. */
function markWhole(n: Node, int: boolean): Node {
  if (n.k === "un" && n.op === "-") return { ...n, e: markWhole(n.e, int) };
  if (n.k !== "bin") return n;
  if (n.op === "^") return { ...n, int, l: markWhole(n.l, int) };
  return ARITH.has(n.op) || COMPARE.has(n.op) ? { ...n, int, l: markWhole(n.l, int), r: markWhole(n.r, int) } : n;
}

/**
 * Settles, right after parsing, which arithmetic is on whole numbers. The readers drop conversions such as
 * (n : ℝ) before they print, and with them the only sign that 1 / (n : ℝ) is not rounded.
 */
function settleWhole(n: Node, owned = false): void {
  const mark = (x: Node, int: boolean): void => {
    if (x.k === "un" && x.op === "-") mark(x.e, int);
    if (x.k !== "bin" || !(x.op === "^" || ARITH.has(x.op) || COMPARE.has(x.op))) return;
    x.int = int;
    mark(x.l, int);
    if (x.op !== "^") mark(x.r, int);
  };
  if (n.k === "cast") {
    mark(n.e, wholeType(n.ty) !== "x");
    return settleWhole(n.e, true);
  }
  if (n.k === "un" && n.op === "-") return settleWhole(n.e, owned);
  if (n.k === "bin" && (n.op === "^" || ARITH.has(n.op) || COMPARE.has(n.op))) {
    if (!owned) {
      const t = wholeNumbers(n);
      mark(n, t === "N" || t === "Z");
    }
    settleWhole(n.l, true);
    return settleWhole(n.r, n.op !== "^");
  }
  const inside = (x: unknown): void => {
    if (Array.isArray(x)) x.forEach(inside);
    else if (x && typeof x === "object") {
      if ("k" in x) settleWhole(x as Node);
      else Object.values(x).forEach(inside);
    }
  };
  withBound(n, () => Object.values(n).forEach(inside));
}

/** Runs f with the variables n binds given their types: ∀ k : ℕ, and ∑ i ∈ range n, where i is a natural number. */
function withBound<T>(n: Node, f: () => T): T {
  const vars = n.k === "bind" ? n.vars : n.k === "big" || n.k === "setb" ? [n.v] : [];
  if (!vars.length) return f();
  let t: Whole = (n.k === "bind" || n.k === "big" || n.k === "setb") && n.ty ? wholeType(n.ty) : "x";
  const range = n.k === "big" && n.dom?.op === "∈" && n.dom.e.k === "app" && n.dom.e.f.k === "id" ? n.dom.e : null;
  if (range && range.f.k === "id") {
    if (/^(Finset\.)?range$/.test(range.f.v)) t = "N";
    else if (/^(Finset\.)?(Icc|Ico|Ioc|Ioo)$/.test(range.f.v)) t = range.args.map(wholeNumbers).reduce(joinWhole, null) ?? "x";
  }
  const before = localWhole;
  localWhole = new Map(before);
  for (const v of vars) localWhole.set(v, t);
  try {
    return f();
  } finally {
    localWhole = before;
  }
}

/** a / b on whole numbers: ⌊a/b⌋. A product of neighbours over 2 divides exactly, so it stays n(n − 1)/2. */
function wholeQuotient(n: Node & { k: "bin" }, c: Ctx): string {
  const plain = `\\frac{${print(n.l, c)}}{${print(n.r, c)}}`;
  const bare = (x: Node): Node => (x.k === "wrap" && x.l === "(" ? x.e : x);
  if (n.r.k === "num" && n.r.v === "2" && n.l.k === "bin" && n.l.op === "*") {
    const same = (x: Node, y: Node) => termLatex(x).latex === termLatex(y).latex;
    const [a, b] = [bare(n.l.l), bare(n.l.r)];
    const next = (x: Node, y: Node) => x.k === "bin" && (x.op === "+" || x.op === "-") && x.r.k === "num" && x.r.v === "1" && same(x.l, y);
    if (next(a, b) || next(b, a)) return plain;
  }
  // On ℤ Lean's quotient is the floor only when the divisor is positive, which a numeral shows.
  return wholeNumbers(n.r) === "N" || n.r.k === "num" ? `\\left\\lfloor ${plain} \\right\\rfloor` : plain;
}

function print(n: Node, c: Ctx, prec = 0): string {
  if (n.k === "bind" || n.k === "big" || n.k === "setb") return withBound(n, () => printNode(n, c, prec));
  if (n.k === "bin" && n.int === undefined && (ARITH.has(n.op) || COMPARE.has(n.op))) {
    const t = wholeNumbers(n);
    return printNode(markWhole(n, t === "N" || t === "Z"), c, prec);
  }
  // (n / 2 : ℕ): the type written says which division it is.
  if (n.k === "cast") return printNode({ ...n, e: markWhole(n.e, wholeType(n.ty) !== "x") }, c, prec);
  return printNode(n, c, prec);
}

function printNode(n: Node, c: Ctx, prec = 0): string {
  // ∀ [Field F], P: the instance is in the setting, not in the formula.
  if (n.k === "bin" && n.inst) return print(n.r, c, prec);
  switch (n.k) {
    case "num": {
      const sci = /^([0-9.]+)[eE]([-+]?)0*([0-9]+)$/.exec(n.v);
      return sci ? `${sci[1]} \\times 10^{${sci[2] === "-" ? "-" : ""}${sci[3]}}` : n.v;
    }
    case "raw":
      // A string literal ("x") is data, set as quoted text: read, not left over.
      if (/^"[^"\\{}$&#%_^~]*"$/.test(n.v)) return `\\text{\u201c${n.v.slice(1, -1)}\u201d}`;
      c.unknown++;
      if (n.v) c.misses.add(n.v.slice(0, 40));
      if (!n.v) return "";
      // Text mode cannot set math symbols (≠, ⨁): those go in a math-mode typewriter face instead.
      return `\\${/[^\x00-\x7f]/.test(n.v) ? "mathtt" : "texttt"}{${n.v.replace(/[\\{}$&#%_^~]/g, (m) => `\\${m === "\\" ? "backslash " : m}`)}}`;
    case "id":
      if (n.v === "∅") return "\\emptyset";
      if (n.v === "∞") return "\\infty";
      if (n.v === "⊤") return "\\top";
      if (n.v === "⊥") return "\\bot";
      if (n.v === "·") return "\\cdot";
      if (n.v === "True") return "\\text{true}";
      if (n.v === "False") return "\\text{false}";
      if (n.v === "Set.univ" || n.v === "Finset.univ" || n.v === "univ") return "\\text{everything}";
      if (n.v === "Real.pi" || n.v === "π") return "\\pi";
      if (n.v === "Filter.atTop" || n.v === "atTop") return "\\infty";
      if (n.v === "Complex.I") return "i";
      if (n.v === "↑") return "\\iota";
      if (OPNAME[n.v]) return OPNAME[n.v];
      if (/^𝓝\[/.test(n.v)) return `\\mathcal{N}_{${leanToLatex(n.v.slice(2, -1)).latex}}`;
      {
        const r = splitReceiver(n.v);
        if (r) return printApp({ k: "app", f: { k: "id", v: `.${r.field}` }, args: [{ k: "id", v: r.recv }] }, c, prec);
        // poly.fs beside a variable fs: written in full, so the two are not confused.
        const dot = n.v.lastIndexOf(".");
        if (dot > 0 && localNames.has(n.v.slice(dot + 1)) && /^\p{Ll}/u.test(n.v)) return `${ident(n.v.slice(0, dot))}.${ident(n.v.slice(dot + 1))}`;
      }
      return ident(n.v);
    case "un":
      if (n.op === "↑") return c.casts ? `{\\uparrow}${print(n.e, c, 95)}` : print(n.e, c, prec); // casts are invisible on paper
      if (n.op === "¬") return `\\neg ${print(n.e, c, 90)}`;
      if (n.op !== "-") return `${opTex(n.op).replace(/^\\mathbin/, "\\mathop")}${print(n.e, c, 95)}`;
      // (-x)², a · (-b), a - (-b): a negated term beside another operator keeps its brackets.
      return prec > 65 ? `\\left(-${print(n.e, c, 90)}\\right)` : `-${print(n.e, c, 90)}`;
    case "post":
      if (n.op === "!") return `${print(n.e, c, 95)}!`;
      if (n.op === "⁻¹") return `${supBase(print(n.e, c, 95))}^{-1}`;
      if (n.op === "ᶜ") return `${supBase(print(n.e, c, 95))}^{c}`;
      if (n.op === "†") return `\\overline{${print(n.e, c)}}`;
      if (n.op === "⁺") return `${print(n.e, c, 95)}^{+}`;
      // Any other symbol written after a term (l∗, a⫠, f′) is set as a superscript.
      return `${supBase(print(n.e, c, 95))}^{${POST_TEX[n.op] ?? UNI_OP[n.op] ?? `\\text{${textSafe(n.op)}}`}}`;
    case "cast":
      if (c.casts) return `(${print(n.e, c)} : ${print(n.ty, c)})`;
      return print(n.e, c, prec); // (x : ℝ) is x, seen as a real number
    case "wrap":
      return `${n.l} ${n.e.k === "tuple" ? n.e.items.map((x) => print(x, c)).join(", ") : print(n.e, c)} ${n.r}`;
    case "tuple":
      return `(${n.items.map((x) => print(x, c)).join(", ")})`;
    case "setl":
      return `\\{${n.items.map((x) => print(x, c)).join(", ")}\\}`;
    case "setb":
      return `\\{ ${ident(n.v)}${n.ty ? ` \\in ${print(n.ty, c)}` : ""} \\mid ${print(n.body, c)} \\}`;
    case "big": {
      if (n.op === "∫") {
        const x = ident(n.v || "x");
        const lim = n.hi && n.dom ? `_{${print(n.dom.e, c)}}^{${print(n.hi, c)}}` : n.dom ? `_{${print(n.dom.e, c)}}` : "";
        const m = n.meas ? print(n.meas, c) : "";
        const d = m && m !== "\\mathrm{volume}" ? `\\,d${p(m)}(${x})` : `\\,d${x}`;
        const out = `\\int${lim} ${print(n.body, c, 66)}${d}`;
        return prec > 65 ? `\\left(${out}\\right)` : out;
      }
      if (n.op === "⨍") {
        // ⨍ x in s, f x: the average of f over s (its integral divided by the measure of s).
        const x = ident(n.v || "x");
        const over = n.hi && n.dom ? `_{${x} \\in [${print(n.dom.e, c)}, ${print(n.hi, c)}]}` : n.dom ? `_{${x} \\in ${print(n.dom.e, c)}}` : `_{${x}}`;
        const out = `\\operatorname*{avg}${over} ${print(n.body, c, 66)}`;
        return prec > 65 ? `\\left(${out}\\right)` : out;
      }
      const sym = { "∑": "\\sum", "∏": "\\prod", "⋃": "\\bigcup", "⋂": "\\bigcap", "∑'": "\\sum", "∏'": "\\prod", "⨆": "\\sup", "⨅": "\\inf", "∑ᶠ": "\\sum", "∏ᶠ": "\\prod" }[n.op] ?? "\\sum";
      const v = ident(n.v || "i");
      // ∑ x, if p then a else 0 is the sum of a over the x with p (and ∏ … else 1 the product).
      const ite = n.body.k === "app" && n.body.f.k === "id" && n.body.f.v === "ite" && n.body.args.length === 3 ? n.body.args : null;
      const neutral = ite?.[2].k === "num" ? ite[2].v : "";
      if (ite && ((/^∑/.test(n.op) && neutral === "0") || (/^∏/.test(n.op) && neutral === "1"))) {
        const range = n.dom ? `${v} ${REL[n.dom.op] ?? n.dom.op} ${print(n.dom.e, c)}` : n.ty ? `${v} \\in ${print(n.ty, c)}` : v;
        const out = `${sym}_{${n.dom || n.ty ? `${range},\\ ` : `${v} :\\ `}${underSum(ite[0], c)}} ${print(ite[1], c, ite[1].k === "big" ? 0 : 66)}`;
        return prec > 65 ? `\\left(${out}\\right)` : out;
      }
      // ⨆ B : {B // B ∈ D ∧ B ⊆ A}: the conditions are the range.
      const sub = !n.dom && n.ty?.k === "setb" && n.ty.v === n.v ? n.ty : null;
      const lim = sub ? `_{${underSum(sub.body, c)}}` : n.dom
        ? n.dom.op === "∈" ? `_{${v} \\in ${print(n.dom.e, c)}}` : `_{${v} ${REL[n.dom.op] ?? n.dom.op} ${print(n.dom.e, c)}}`
        // ∑' over ℕ runs from 0 to ∞; over any other type (or one not written) it is a sum over all of it.
        : n.ty && n.op === "∑'" && n.ty.k === "id" && n.ty.v === "ℕ" ? `_{${v}=0}^{\\infty}`
        : n.ty ? `_{${v} \\in ${print(n.ty, c)}}` : `_{${v}}`;
      // A sum of a sum needs no brackets; a sum of a difference does.
      const out = `${sym}${lim} ${print(n.body, c, n.body.k === "big" ? 0 : 66)}`;
      return prec > 65 ? `\\left(${out}\\right)` : out;
    }
    case "bind": {
      if (n.q === "λ") {
        // (a ↦ f(a)) = g: a function beside an operator is bracketed, or "a ↦ f(a) = g" reads as a function to an equation.
        // fun _ => c ignores its argument: the constant function c (IR's ConstFun).
        const fn = n.vars.every((v) => v === "_")
          ? `\\text{the constant function } ${print(n.body, c, 70)}`
          : `${n.vars.length > 1 ? `(${n.vars.map(ident).join(", ")})` : n.vars.map(ident).join(", ")} \\mapsto ${print(n.body, c)}`;
        return prec > 0 ? `\\left(${fn}\\right)` : fn;
      }
      if (n.q === "∀ᶠ" || n.q === "∃ᶠ") {
        const vs = n.vars.map(ident).join(", ");
        const out = `\\text{${eventually(n.q, n.bound?.e)} }${vs}${nearPoint(n.bound?.e, c, n.q)},\\ ${print(n.body, c)}`;
        return prec > 0 ? `\\left(${out}\\right)` : out;
      }
      if (n.q === "∀ᵐ" || n.q === "∃ᵐ") {
        const vs = n.vars.map(ident).join(", ");
        const wrt = n.bound ? ` \\text{ (for } ${print(n.bound.e, c)}\\text{)}` : "";
        const out = `\\text{${n.q === "∀ᵐ" ? "for almost every" : "for a non-null set of"} }${vs}${wrt},\\ ${print(n.body, c)}`;
        return prec > 0 ? `\\left(${out}\\right)` : out;
      }
      const sym = n.q === "∀" ? "\\forall" : n.q === "∃!" ? "\\exists!" : "\\exists";
      const vs = n.vars.filter((v) => v !== "_").map(ident).join(", ");
      const fnType = n.ty?.k === "bin" && n.ty.op === "→";
      const dom = n.bound
        ? ` ${REL[n.bound.op] ?? n.bound.op} ${print(n.bound.e, c)}`
        : n.ty
          ? fnType
            ? ` : ${print(n.ty, c).replace(/\\implies/g, "\\to")}`
            : ` \\in ${print(n.ty, c)}`
          : "";
      const out = `${sym} ${vs}${dom},\\ ${print(n.body, c)}`;
      return prec > 0 ? `\\left(${out}\\right)` : out;
    }
    case "bin": {
      const bp = infixOf(n.op)?.[0] ?? 50;
      let out: string;
      if (n.op === "→") out = `${print(n.l, c, bp + 1)} ${isTypeArrow(n) ? "\\to" : "\\implies"} ${print(n.r, c, bp)}`;
      // cos² θ, as on paper: cos θ² would be the cosine of θ².
      else if (n.op === "^" && n.r.k === "num" && /^[2-9]$/.test(n.r.v) && TRIG.test(print(n.l, c, 96))) out = print(n.l, c, 96).replace(TRIG, `\\$1^{${n.r.v}} `);
      else if (n.op === "^") out = `${supBase(print(n.l, c, 96))}^{${print(n.r, c)}}`;
      else if (n.op === "/" && n.int) out = wholeQuotient(n, c);
      else if (n.op === "/") out = `\\frac{${print(n.l, c)}}{${print(n.r, c)}}`;
      else if (n.op === "on") {
        // r on f relates a and b when r relates f a and f b.
        const f = print(n.r, c, 95);
        const at = n.r.k === "id" ? `${f}(\\cdot)` : `(${f})(\\cdot)`;
        const dot = (x: Node) => x.k === "id" && x.v === "·";
        // (· < ·) on f: the two dots become f(·), giving f(·) < f(·).
        out = n.l.k === "bin" && dot(n.l.l) && dot(n.l.r) ? print(n.l, c).split("\\cdot").join(at) : `${print(n.l, c, 95)}(${at}, ${at})`;
      } else if (n.op === "''" && n.l.k === "bind" && n.l.q === "λ" && n.l.vars.length === 1)
        // (fun b => b * a) '' s is the set { b·a | b ∈ s }
        out = `\\{ ${print(n.l.body, c)} \\mid ${ident(n.l.vars[0])} \\in ${print(n.r, c)} \\}`;
      else if (n.op === "''") out = `${print(n.l, c, 95)}(${print(n.r, c)})`;
      else if (n.op === "⁻¹'") out = `${print(n.l, c, 95)}^{-1}(${print(n.r, c)})`;
      else if (n.op === "*" && juxtaposable(n.l, n.r)) {
        const r = print(n.r, c, bp + 1);
        const l = openEnded(n.l, c) ? `\\left(${print(n.l, c)}\\right)` : print(n.l, c, bp);
        // 2·2⁻¹ must not read "22", and \varepsilon followed by r must not become the command \varepsilonr.
        // A number after anything else is a factor, not a subscript: ε · 3^{d+1}, not ε3^{d+1}.
        const gap = (/^[\d.]/.test(r) || /^\|/.test(r)) && n.l.k !== "num" ? " \\cdot "
          : /\d\}*$/.test(l) && /^[\d.]/.test(r) ? " \\cdot "
          : (n.r.k === "id" && n.l.k !== "num") || /^\\(mathrm|operatorname)/.test(r) ? "\\,"
          : /\\[a-zA-Z]+$/.test(l) ? " " : "";
        out = `${l}${gap}${r}`;
      }
      else if (n.op === "▸") return print(n.r, c, prec); // h ▸ e is e, moved along an equation: bookkeeping
      else if (n.op === "<|") out = print(n.l.k === "app" ? { ...n.l, args: [...n.l.args, n.r] } : { k: "app", f: n.l, args: [n.r] }, c, prec);
      else if (n.op === "MOD") out = `${print(n.l, c, 6)} \\pmod{${print(n.r, c)}}`;
      else if (n.op === "|>") out = print({ k: "app", f: n.r, args: [n.l] }, c, prec);
      else {
        // `f ≫ g ≫ h` groups to the right: only a left side of the same strength needs brackets.
        const right = infixOf(n.op)?.[1] === "r";
        const plusMinus = n.op === "+" || n.op === "-" || n.op === "*";
        // c + ∑ f(i): nothing follows the sum, so it needs no brackets.
        const [l, r] = [print(n.l, c, right ? bp + 1 : bp), print(n.r, c, plusMinus && n.r.k === "big" ? 0 : right ? bp : bp + 1)];
        const boxed = (x: string) => (/^\\left\(/.test(x) && wholeBracket(x) ? x : `\\left(${x}\\right)`);
        const bl = mixedSets(n.op, n.l) || (n.op === "∨" && isOp(n.l, "∧")) || (n.op === "*" && openEnded(n.l, c)) || (plusMinus && endsInBig(n.l) && !startsWithBig(n.r));
        const br = mixedSets(n.op, n.r) || (n.op === "∨" && isOp(n.r, "∧"));
        out = `${bl ? boxed(l) : l} ${REL[n.op] ?? opTex(n.op)} ${br ? boxed(r) : r}`;
        // (a mod b) + c: without brackets it reads as a mod (b + c).
        if (n.op === "%" && prec >= 65) return `\\left(${out}\\right)`;
      }
      // A fraction or a power raised to a power needs brackets: (a/b)², (aᵇ)ᶜ.
      return prec > bp && ((n.op !== "/" && n.op !== "^") || prec >= 96) ? `\\left(${out}\\right)` : out;
    }
    case "app":
      return printApp(n, c, prec);
  }
}

/**
 * Mathlib's notation for calculus on manifolds (Geometry/Manifold/Notation.lean) written as the
 * function it stands for. The notation leaves out the two models with corners I, J; they are put
 * back as `_` so that `ContMDiffWithinAt I J n f s x` and `CMDiffAt[s] n f x` read alike.
 * Each entry: the function, how many models it takes, and where each written argument goes.
 */
const DIFF_GEO: Record<string, [string, number, number[]]> = table({
  MDiff: ["MDifferentiable", 2, [0]],
  MDiffAt: ["MDifferentiableAt", 2, [0, 1]],
  CMDiff: ["ContMDiff", 2, [0, 1]],
  CMDiffAt: ["ContMDiffAt", 2, [0, 1, 2]],
  "mfderiv%": ["mfderiv", 2, [0, 1]],
  "HasMFDerivAt%": ["HasMFDerivAt", 2, [0, 1, 2]],
  "TangentSpace%": ["TangentSpace", 1, [0]],
  "tangentMap%": ["tangentMap", 2, [0]],
  // [s] comes first in the notation and after f in the function: MDiffAt[s] f x is MDifferentiableWithinAt I J f s x.
  "MDiff[": ["MDifferentiableOn", 2, [1, 0]],
  "MDiffAt[": ["MDifferentiableWithinAt", 2, [1, 0, 2]],
  "CMDiff[": ["ContMDiffOn", 2, [1, 2, 0]],
  "CMDiffAt[": ["ContMDiffWithinAt", 2, [1, 2, 0, 3]],
  "mfderiv[": ["mfderivWithin", 2, [1, 0, 2]],
  "HasMFDerivAt[": ["HasMFDerivWithinAt", 2, [1, 0, 2, 3]],
  "tangentMap[": ["tangentMapWithin", 2, [1, 0]],
  "UniqueMDiff[": ["UniqueMDiffOn", 1, [0]],
  "UniqueMDiffAt[": ["UniqueMDiffWithinAt", 1, [0, 1]],
});

function diffGeo(n: Node): Node {
  if (n.k !== "app" || n.f.k !== "id") return n;
  const d = DIFF_GEO[n.f.v];
  if (!d || n.args.length < d[2].length) return n;
  const [name, models, order] = d;
  const placed = order.map((k) => n.args[k]);
  const models_ = Array.from({ length: models }, (): Node => ({ k: "id", v: "_" }));
  return { k: "app", f: { k: "id", v: name }, args: [...models_, ...placed, ...n.args.slice(order.length)] };
}

/** Where a limit goes: 𝓝 a is a, 𝓝[>] a is a⁺, 𝓝[<] a is a⁻, atTop is ∞. */
function limitPoint(l: Node, c: Ctx): string {
  if (l.k === "id" && /atTop$/.test(l.v)) return "\\infty";
  if (l.k === "id" && /atBot$/.test(l.v)) return "-\\infty";
  if (l.k === "app" && l.f.k === "id" && l.args[0]) {
    const h = l.f.v.replace(/^.*\./, "");
    const a = print(l.args[0], c, 96);
    if (h === "nhds" || h === "𝓝") return print(l.args[0], c);
    if (h === "𝓝[>]") return `${a}^{+}`;
    if (h === "𝓝[<]") return `${a}^{-}`;
    if (h === "𝓝[≠]") return `${a},\\ \\text{not at } ${a}`;
    const w = /^𝓝\[(.*)\]$/.exec(h);
    if (w) return `${a} \\text{ within } ${leanToLatex(w[1]).latex}`;
  }
  return print(l, c);
}

/** " as x → ∞", " near a", or " along l": where an asymptotic relation holds. */
function alongWords(l: Node, c: Ctx): string {
  if (l.k === "id" && /atTop$/.test(l.v)) return " \\text{ as } x \\to \\infty";
  if (l.k === "id" && /atBot$/.test(l.v)) return " \\text{ as } x \\to -\\infty";
  if (l.k === "app" && l.f.k === "id" && /^(nhds|𝓝|𝓝\[.*\])$/.test(l.f.v.replace(/^.*\./, ""))) return ` \\text{ as } x \\to ${limitPoint(l, c)}`;
  return ` \\text{ along } ${print(l, c)}`;
}

/** ∀ᶠ x in l / ∃ᶠ x in l, in words: "for all large", "for infinitely many", "for all … near". */
function eventually(q: string, l: Node | undefined): string {
  const atTop = l?.k === "id" && /atTop$/.test(l.v);
  const near = l?.k === "app" && /(^|\.)(nhds|𝓝|nhdsWithin|𝓝\[≠\])$/.test(headName(l.f) ?? "");
  if (q === "∀ᶠ") return atTop ? "for all large" : "for all";
  return atTop ? "for infinitely many" : near ? "arbitrarily near, for some" : "for";
}

/** " near a" for a neighbourhood of a point, " eventually in l" for another filter, "" for atTop. */
function nearPoint(l: Node | undefined, c: Ctx, q = "∀ᶠ"): string {
  if (!l || (l.k === "id" && /atTop$/.test(l.v))) return "";
  if (l.k === "app" && /(^|\.)(nhds|𝓝)$/.test(headName(l.f) ?? "") && l.args[0]) return ` \\text{ near } ${print(l.args[0], c)}`;
  return ` \\text{ ${q === "∀ᶠ" ? "eventually" : "frequently"} in } ${print(l, c)}`;
}

/** `p.Prime`, `A.card`, `hx.1`: a variable followed by a field. Namespaces (Nat, Real, Set…) are capitalised words. */
const LEAN3_NAMESPACES = /^(nat|int|rat|real|complex|finset|set|list|multiset|polynomial|power_series|mv_polynomial|zmod|padic_int|padic|function|filter|measure_theory|matrix|module|submodule|ideal|subgroup|equiv|fin|finsupp|is_unit|algebra|ring_hom|linear_map)$/;

const UNARY_FIELDS = new Set(["norm", "nnnorm", "card", "ncard", "natAbs", "sqrt", "factorial", "toReal", "toNat", "succ", "abs"]);

function splitReceiver(name: string): { recv: string; field: string } | null {
  // poly.fs, where the statement also has a variable fs: the field of poly, not fs applied to poly.
  if (localNames.has(name.slice(name.lastIndexOf(".") + 1)) && !localNames.has(name)) return null;
  const dot = name.indexOf(".");
  if (dot <= 0) return null;
  const first = name.slice(0, dot);
  // Lean 3's library namespaces were lowercase (nat.prime, finset.range): a library name, not a variable's field.
  if (LEAN3_NAMESPACES.test(first) && !localNames.has(first)) return null;
  const receiverLike = /^[\p{L}][₀-₉'ᵢ-ᵪ]*$/u.test(first) || /^\p{Ll}/u.test(first);
  if (!receiverLike) return null;
  // A chain (lts.reverse.MTr): the receiver is everything before the last link, read in turn.
  const last = name.lastIndexOf(".");
  return { recv: name.slice(0, last), field: name.slice(last + 1) };
}

/**
 * A base that already carries a superscript (2⁻¹, eˣ, Aᶜ) gets brackets before it is raised again:
 * (2^{-1})^{n}, not 2^{-1}^{n}, which KaTeX rejects and a reader cannot parse either.
 */
function supBase(s: string): string {
  // FN printers given too few arguments pass undefined; the caller detects that and falls back.
  if (typeof s !== "string") return s;
  if (/^\\left\(.*\\right\)$/.test(s)) return s;
  if (OPEN_FN.test(s)) return `\\left(${s}\\right)`;
  if (/^\\sqrt\{.*\}$/.test(s)) return `\\left(${s}\\right)`;
  // a' squared is {a'}^{2}, as in print; brackets would read as a product.
  if (/^[\p{L}\\{}\w]+'+$/u.test(s) && !s.includes("^")) return `{${s}}`;
  let depth = 0;
  for (let i = s.length - 1; i >= 0; i--) {
    const ch = s[i];
    if (ch === "}") depth++;
    else if (ch === "{") depth--;
    else if (depth === 0 && (ch === "^" || ch === "'")) return `\\left(${s}\\right)`;
    else if (depth === 0 && ch !== " ") break;
  }
  return s;
}

/** 2x, K|A|, n(n+1), πi: write a product without a dot when the factors are simple. */
function juxtaposable(l: Node, r: Node): boolean {
  const simpleL = l.k === "num" || l.k === "id" || l.k === "wrap" || (l.k === "app" && l.f.k === "id");
  const simpleR = r.k === "id" || r.k === "wrap" || (r.k === "bin" && r.op === "+") || (r.k === "app" && r.f.k === "id") || (r.k === "bin" && r.op === "^");
  return simpleL && simpleR;
}

function headName(f: Node): string | null {
  return f.k === "id" ? f.v : null;
}

function printApp(n: Extract<Node, { k: "app" }>, c: Ctx, prec: number): string {
  let name = headName(n.f);
  let args = n.args;
  // H[X ; μ # Y ; μ']: a project's bracket notation, written as the project writes it.
  const bk = name ? bracketName(name) : null;
  if (bk && args.length === bk.seps.length + 1) {
    const sep: Record<string, string> = { ";": " ; ", "#": " \\mathbin{\\#} ", "|": " \\mid ", ":": " : ", "←": " \\leftarrow " };
    const m = /^(.*?)([⁺⁻]?)$/u.exec(bk.name)!;
    const base = m[1].replace(/'$/, "");
    const label = (/^[A-Za-z]{2,}$/.test(base) ? `\\mathrm{${base}}` : ident(base)) + (m[1].endsWith("'") ? "'" : "") + (m[2] ? `^{${m[2] === "⁺" ? "+" : "-"}}` : "");
    return `${label}[${args.map((a, i) => (i ? sep[bk.seps[i - 1]] : "") + print(a, c, 0)).join("")}]`;
  }
  // Dot notation: s.card, p.Prime, (expr).foo, x.1
  if (name && name.startsWith(".")) {
    name = name.slice(1);
  } else if (name && !FN[name] && !PRED[name]) {
    const r = splitReceiver(name);
    // A function of one argument already given one (mixedEmbedding.norm x): a namespace, not a receiver's field.
    if (r && args.length && UNARY_FIELDS.has(r.field) && !localNames.has(r.recv)) {
      name = r.field;
    } else if (r) {
      name = r.field;
      args = [{ k: "id", v: r.recv }, ...args];
    }
  }
  if (name && /^\d+$/.test(name)) {
    const comp = subOf(print(args[0], c, 95), name);
    return args.length > 1 ? `${comp}(${args.slice(1).map((a) => print(a, c)).join(", ")})` : comp;
  }
  // i.val, X.val: the element itself, seen in the larger type. Hidden like every other conversion.
  if (name === "val" && args.length && !c.casts && n.f.k === "id" && (n.f.v.startsWith(".") || splitReceiver(n.f.v))) {
    return args.length === 1 ? print(args[0], c, prec) : `${print(args[0], c, 96)}(${args.slice(1).map((a) => print(a, c)).join(", ")})`;
  }
  // Finset.univ.filter p: the set { x | p x }.
  if (name && /^(Finset\.)?univ\.filter$/.test(name) && args.length === 1) return comprehension(args[0], { k: "id", v: "Finset.univ" }, c);
  // s.sum f, s.prod f: ∑ over s. s.image f: f(s), or { f(x) | x ∈ s } for a formula.
  if ((args.length === 2 || (args.length === 1 && /^(Finset\.)?univ\./.test(n.f.k === "id" ? n.f.v : ""))) && n.f.k === "id" && /\.(sum|prod|image)$/.test(n.f.v) && !/^(Finset|Set|Multiset|List)\.(sum|prod|image)$/.test(n.f.v)) {
    const univ = /^(Finset\.)?univ\./.test(n.f.v);
    const [set, f]: Node[] = univ ? [{ k: "id", v: "Finset.univ" }, args[args.length - 1]] : args;
    const field = n.f.v.replace(/^.*\./, "");
    if (!(set.k === "id" && localLists.has(set.v))) {
      const lam = f.k === "bind" && f.q === "λ" && f.vars.length === 1 ? f : null;
      const v = lam ? lam.vars[0] : fresh([set, f]);
      const body: Node = lam ? lam.body : { k: "app", f, args: [{ k: "id", v }] };
      const all = set.k === "id" && /^(Finset\.)?univ$/.test(set.v);
      if (field !== "image") return print({ k: "big", op: field === "sum" ? "∑" : "∏", v, ...(all ? {} : { dom: { op: "∈", e: set } }), body }, c, prec);
      if (!lam && !all) return `${print(f, c, 96)}(${print(set, c)})`;
      return `\\{ ${print(body, c)} \\mid ${ident(v)}${all ? "" : ` \\in ${print(set, c, 51)}`} \\}`;
    }
  }
  if (name && /^(Finset\.|Set\.)?filter$/.test(name) && args.length === 2) {
    const onSet = n.f.k === "id" && n.f.v !== "Finset.filter" && n.f.v !== "filter";
    const [set, pred] = onSet ? args : [args[1], args[0]];
    if (!(set.k === "id" && localLists.has(set.v))) return comprehension(pred, set, c);
  }

  if (name) {
    // Tendsto f atTop (𝓝 l): lim f = l
    if (/(^|\.)Tendsto$/.test(name) && args.length >= 3) {
      const lam = args[0].k === "bind" && args[0].q === "λ" && args[0].vars.length === 1 ? args[0] : null;
      const lim = limitPoint(args[2], c);
      // The variable: n for a sequence (to ∞), x for a function of a real variable.
      const v = lam ? ident(lam.vars[0]) : args[1].k === "id" && /atTop$/.test(args[1].v) ? "n" : "x";
      const fname = args[0].k === "id" ? args[0].v : null;
      const known = fname ? FN[fname] ?? FN[fname.replace(/^.*\./, "")] : undefined;
      const f = lam ? print(lam.body, c, 66) : known ? known([v]) : `${print(args[0], c, 96)}(${v})`;
      const at = args[1].k === "id" && /atTop$/.test(args[1].v)
        ? `${v} \\to \\infty`
        : args[1].k === "id" && /atBot$/.test(args[1].v)
          ? `${v} \\to -\\infty`
          : args[1].k === "app" && /^(nhds|𝓝|𝓝\[.*\])$/.test((headName(args[1].f) ?? "").replace(/^.*\./, ""))
            ? `${v} \\to ${limitPoint(args[1], c)}`
            : print(args[1], c);
      return `\\lim_{${at}} ${f} = ${lim}`;
    }
    // `flip r` is the converse relation. Only the bare function: `(f).flip` is LinearMap.flip and friends.
    if (["flip", "Function.flip"].includes(headName(n.f) ?? "") && args.length === 1) return `${p(print(args[0], c))}^{-1}`;
    if (name.startsWith("sysrel:") && args.length >= 4) {
      const [l, r, approx, ...systems] = args;
      const sym = sysRelSym(
        name.slice(7),
        systems.map((a) => print(a, c)),
        approx.k === "id" && !approx.v ? undefined : print(approx, c),
      );
      // (· ~[lts] ·) is the relation itself.
      const hole = (x: Node) => x.k === "id" && x.v === "·";
      if (hole(l) && hole(r)) return sym;
      return `${print(l, c, 51)} ${sym} ${print(r, c, 51)}`;
    }
    if (name.startsWith("along:") && args.length === 3) {
      const rel = name.slice(6);
      const [f, l, g] = args;
      // Functions are shown as expressions in their variable: x^n = o(e^x), not (x ↦ x^n) = o(exp).
      const lamOf = (x: Node) => (x.k === "bind" && x.q === "λ" && x.vars.length === 1 ? x : null);
      const v = ident(lamOf(f)?.vars[0] ?? lamOf(g)?.vars[0] ?? "x");
      const asExpr = (x: Node) => {
        const lam = lamOf(x);
        if (lam) return print(lam.body, c, 51);
        const known = x.k === "id" ? FN[x.v] ?? FN[x.v.replace(/^.*\./, "")] : undefined;
        return known ? known([v]) : print(x, c, 51);
      };
      const fp = asExpr(f), gp = asExpr(g);
      const as = alongWords(l, c).replace(/ x \\to/, ` ${v} \\to`);
      if (rel === "=o") return `${fp} = o(${gp})${as}`;
      if (rel === "=O") return `${fp} = O(${gp})${as}`;
      if (rel === "=Θ") return `${fp} = \\Theta(${gp})${as}`;
      if (rel === "~") return `${fp} \\sim ${gp}${as}`;
      // f ⟂ᵢ[μ] g: independent random variables; f =ᵐ[μ] g: equal almost everywhere.
      if (rel === "⟂ᵢ") return `${print(f, c, 51)} \\text{ and } ${print(g, c, 51)} \\text{ are independent}`;
      if (rel === "=ᵐ") return `${print(f, c, 51)} = ${print(g, c, 51)} \\text{ almost everywhere}`;
      if (rel === "≤ᵐ") return `${print(f, c, 51)} \\le ${print(g, c, 51)} \\text{ almost everywhere}`;
      const sym = { "=ᶠ": "=", "≤ᶠ": "\\le", "≥ᶠ": "\\ge", "<ᶠ": "<" }[rel] ?? "=";
      return `${fp} ${sym} ${gp} \\text{ eventually}${as.replace(/^\\text\{ as /, "\\text{ as ")}`;
    }
    const short = name.replace(/^.*\./, "");
    // Module.Finite R M has its own wording; the short name's ("finite") is for Set.Finite and kin.
    const pred = FN[name] ? undefined : PRED[name] ?? PRED[short];
    // "a unit", "an isomorphism": said of one thing. Two subjects there means the arguments were
    // misread (Γ(X, U) is one object), so the plain form is safer than "Γ and (X, U) are a ring".
    const singular = !!pred && /^an? /.test(pred) && dropField(args).length > 1;
    if (pred && args.length >= 1 && !singular) {
      const subjects = dropField(args).map((a) => print(a, c, 96));
      const subject = subjects.length === 1 ? subjects[0] : `${subjects.slice(0, -1).join(", ")} \\text{ and } ${subjects[subjects.length - 1]}`;
      const out = `${subject} \\text{ ${subjects.length === 1 ? "is" : "are"} ${pred}}`;
      return prec > 50 ? `(${out})` : out;
    }
    if (pred && args.length === 0) return `\\text{${pred}}`;
    const fn = FN[name] ?? FN[short];
    if (fn) {
      const out = fn(args.map((a) => print(a, c)));
      if (!/undefined/.test(out)) return out;
    }
    if (name === "Nat.cast" || name === "Int.cast" || name === "Rat.cast") return print(args[0], c, prec);
  }
  // A library name shown as plain \mathrm{name}(…): it has no rule yet.
  if (name && (/^\p{Lu}[\p{L}\d_']*\./u.test(name) || /^\p{Lu}[\p{L}\d_']{2,}$/u.test(name))) c.misses.add(name);
  const head = name ? ident(name) : print(n.f, c, 96);
  const shown = args.filter((a) => !(a.k === "id" && /^(ℝ|ℂ|ℚ)$/.test(a.v) && name && /Differentiable|Continuous/.test(name)));
  return `${head}(${shown.map((a) => print(a, c)).join(", ")})`;
}

/* ---------------- Public API ---------------- */

export interface Translated {
  latex: string;
  /** How much was understood: 1 = everything, lower = some pieces shown as code. */
  confidence: number;
  /** Names and symbols without a rule. */
  misses: string[];
}

/** Lean comments (`-- …` to the end of the line, `/- … -/`) are not part of a statement. */
export function stripComments(src: string): string {
  return src.replace(/\/-[\s\S]*?-\//g, " ").replace(/--[^\n]*/g, " ");
}

/** Translate one Lean term to LaTeX (no dollar signs). */
/** `![a, b, c]` (a vector literal) reads as the tuple (a, b, c). */
// ![a, b] (a vector) reads as (a, b); !![a, b; c, d] is a matrix, kept for the parser.
// Lean's Boolean operators (x == 0 || y != 1) read as the claims they test.
const boolOps = (s: string) => s.replace(/ == /g, " = ").replace(/ != /g, " ≠ ").replace(/ \|\| /g, " ∨ ").replace(/ && /g, " ∧ ");
const vectors = (s: string) => bracketNotation(boolOps(s).replace(/(?<!!)!\[([^\[\]]*)\]/g, "($1)"));

/**
 * A project's bracket notation, as PFR writes entropy and distance: H[X ; μ], d[X ; μ # Y ; μ'], I[X : Y | Z ; μ].
 * A short capitalized or one-letter name right before "[", with ";", "#", "|" or " : " between its parts, is such
 * a notation, not list indexing. It becomes «H[;#;]» (X) (μ) (Y) (μ'): one name that keeps the separators, applied
 * to the parts, which printApp writes back as H[X ; μ # Y ; μ'].
 */
function bracketNotation(src: string): string {
  // H[, d[, ρ⁺[, and a measure conditioned on an event, μ[|Y ← y] or μ'[|W ← w].
  const head = /(?<![\p{L}\p{N}_.'₀-₉»])([A-Za-z][A-Za-z]?k?[⁺⁻]?|[α-ωℙ][⁺⁻']?)\[/gu;
  let out = "";
  let last = 0;
  for (let m = head.exec(src); m; m = head.exec(src)) {
    const open = m.index + m[0].length;
    const parts: string[] = [];
    const seps: string[] = [];
    let depth = 0;
    let from = open;
    let end = -1;
    for (let i = open; i < src.length; i++) {
      const c = src[i];
      if ("([{⟨".includes(c)) depth++;
      else if (")]}⟩".includes(c)) {
        if (depth === 0) {
          if (c === "]") end = i;
          break;
        }
        depth--;
      } else if (depth === 0 && (c === ";" || c === "#" || c === "|" || c === "←" || (c === ":" && src[i - 1] === " " && src[i + 1] === " "))) {
        parts.push(src.slice(from, i));
        seps.push(c);
        from = i + 1;
      }
    }
    if (end < 0 || !seps.length) continue;
    parts.push(src.slice(from, end));
    // μ[|Y ← y]: the measure conditioned on Y = y, written μ[· | Y ← y].
    if (!parts[0].trim() && seps[0] === "|") parts[0] = "·";
    if (parts.some((p) => !p.trim())) continue;
    const code = seps.map((c) => ({ ";": "s", "#": "h", "|": "b", ":": "c", "←": "a" })[c]).join("");
    out += `${src.slice(last, m.index)}(«${m[1]}[${code}]» ${parts.map((p) => `(${bracketNotation(p.trim())})`).join(" ")})`;
    last = end + 1;
    head.lastIndex = end + 1;
  }
  return out + src.slice(last);
}

/** «H[sh]» from bracketNotation: the name and its separators. */
export function bracketName(name: string): { name: string; seps: string[] } | null {
  const m = /^«([^«»[\]\s]{1,4})\[([shbca]+)\]»$/.exec(name);
  return m ? { name: m[1], seps: [...m[2]].map((c) => ({ s: ";", h: "#", b: "|", c: ":", a: "←" })[c]!) } : null;
}

export function leanToLatex(src: string): Translated {
  const toks = tokenize(letLines(vectors(stripComments(src))).replace(/\s+/g, " ").trim());
  if (!toks.length) return { latex: "", confidence: 0, misses: [] };
  try {
    const parser = new Parser(toks);
    const tree = parser.expr(0);
    const c: Ctx = { unknown: parser.unknown, misses: new Set() };
    let latex = print(tree, c);
    if (!parser.done()) {
      c.unknown += toks.length - parser.i;
      latex += ` \\ \\texttt{…}`;
    }
    const confidence = Math.max(0, 1 - c.unknown / Math.max(4, toks.length / 2));
    return { latex, confidence, misses: [...c.misses] };
  } catch {
    return { latex: `\\texttt{${src.slice(0, 80).replace(/[\\{}$&#%_^~]/g, " ")}}`, confidence: 0, misses: ["(could not parse)"] };
  }
}

/* ---------------- Sentences: the top of a formula in words ---------------- */

/** Number systems and the words for their elements: `∃ n : ℕ` → "a natural number n". */
const TYPE_WORDS: Record<string, [string, string]> = table({
  ℕ: ["natural number", "natural numbers"], Nat: ["natural number", "natural numbers"],
  ℤ: ["integer", "integers"], Int: ["integer", "integers"],
  ℚ: ["rational number", "rational numbers"], Rat: ["rational number", "rational numbers"],
  ℝ: ["real number", "real numbers"], Real: ["real number", "real numbers"],
  ℂ: ["complex number", "complex numbers"], Complex: ["complex number", "complex numbers"],
  Prop: ["statement", "statements"], Bool: ["boolean", "booleans"],
  "ℕ+": ["positive natural number", "positive natural numbers"], PNat: ["positive natural number", "positive natural numbers"],
  "ℝ≥0": ["non-negative real number", "non-negative real numbers"], NNReal: ["non-negative real number", "non-negative real numbers"],
  "ℝ≥0∞": ["element of $[0, \\infty]$", "elements of $[0, \\infty]$"], ENNReal: ["element of $[0, \\infty]$", "elements of $[0, \\infty]$"],
  "ℚ≥0": ["non-negative rational number", "non-negative rational numbers"], NNRat: ["non-negative rational number", "non-negative rational numbers"],
  EReal: ["extended real number", "extended real numbers"],
});

/** Words for the elements of a type: "natural numbers", "subsets of X", or null to keep `x ∈ T`. */
/** `LTS State Label` → "a labelled transition system with states in State and labels in Label"; lists and ω-sequences. */
function nounType(t: string, many: boolean): string | null {
  const arg = String.raw`([^\s()]+|\([^()]*\))`;
  const sys = new RegExp(`^(F?LTS)\\s+${arg}\\s+${arg}$`).exec(t);
  const tr = (x: string) => `$${leanToLatex(x.replace(/^\((.*)\)$/, "$1")).latex}$`;
  if (sys) {
    const kind = `${sys[1] === "FLTS" ? "deterministic " : ""}labelled transition system${many ? "s" : ""}`;
    return `${many ? "" : "a "}${kind} with states in ${tr(sys[2])} and labels in ${tr(sys[3])}`;
  }
  // r : α → β → Prop is a relation, p : α → Prop a property: saying so beats "a function to Prop".
  const rel = new RegExp(`^${arg}\\s*→\\s*${arg}\\s*→\\s*Prop$`).exec(t);
  if (rel) {
    const kind = many ? "relations" : "a relation";
    return rel[1] === rel[2] ? `${kind} on ${tr(rel[1])}` : `${kind} between ${tr(rel[1])} and ${tr(rel[2])}`;
  }
  const pred = new RegExp(`^${arg}\\s*→\\s*Prop$`).exec(t);
  if (pred) return `${many ? "properties" : "a property"} of elements of ${tr(pred[1])}`;
  const one = new RegExp(`^(List|ωSequence)\\s+${arg}$`).exec(t);
  if (one) {
    const kind = one[1] === "List" ? (many ? "lists" : "a list") : many ? "infinite sequences" : "an infinite sequence";
    return `${kind} of elements of ${tr(one[2])}`;
  }
  return null;
}

function typeWords(ty: Node | undefined, plural: boolean, c: Ctx): string | null {
  if (!ty) return null;
  if ((ty.k === "id" && /^(Type|Sort)\*?$/.test(ty.v)) || (ty.k === "app" && ty.f.k === "id" && /^(Type|Sort)$/.test(ty.f.v))) return plural ? "types" : "type";
  if (ty.k === "id" && TYPE_WORDS[ty.v]) return TYPE_WORDS[ty.v][plural ? 1 : 0];
  if (ty.k === "app" && ty.f.k === "id" && ty.args.length === 1) {
    const head = ty.f.v.replace(/^.*\./, "");
    const of = `$${print(ty.args[0], c)}$`;
    if (head === "Set") return `${plural ? "subsets" : "subset"} of ${of}`;
    if (head === "Finset") return `${plural ? "finite subsets" : "finite subset"} of ${of}`;
    if (head === "List") return `${plural ? "lists" : "list"} of elements of ${of}`;
    if (head === "ωSequence") return `infinite ${plural ? "sequences" : "sequence"} of elements of ${of}`;
    if (head === "Polynomial") return `${plural ? "polynomials" : "polynomial"} over ${of}`;
  }
  if (ty.k === "app" && ty.f.k === "id" && ty.args.length === 2 && /^F?LTS$/.test(ty.f.v)) {
    const kind = `${ty.f.v === "FLTS" ? "deterministic " : ""}labelled transition system${plural ? "s" : ""}`;
    return `${kind} with states in $${print(ty.args[0], c)}$ and labels in $${print(ty.args[1], c)}$`;
  }
  return null;
}

/** The conjuncts of `A ∧ B ∧ C`, in order. */
function conjuncts(n: Node): Node[] {
  return n.k === "bin" && n.op === "∧" ? [...conjuncts(n.l), ...conjuncts(n.r)] : [n];
}

function listWords(xs: string[], last = "and"): string {
  if (xs.length <= 1) return xs.join("");
  return `${xs.slice(0, -1).join(", ")} ${last} ${xs[xs.length - 1]}`;
}

/** `p.Prime` / `Nat.Prime p` as its predicate words and subjects, when n is one. */
/** `Differentiable ℝ f`, `Convex 𝕜 s`: the field comes first and is not a subject on paper. */
function dropField(args: Node[]): Node[] {
  return args.length > 1 && args[0].k === "id" && /^(ℝ|ℂ|ℚ|𝕜|𝕂)$/.test(args[0].v) ? args.slice(1) : args;
}

/** Words of a name that are people's names (Dedekind, Noetherian) or set terms, kept capitalized. */
const PROPER = new Set([
  "Dedekind", "Noetherian", "Artinian", "Hadamard", "Hausdorff", "Cauchy", "Galois", "Jacobson", "Krull", "Lebesgue", "Borel", "Banach",
  "Hilbert", "Lipschitz", "Euclidean", "Sylow", "Fermat", "Gauss", "Gaussian", "Riemann", "Bernoulli", "Markov", "Haar", "Radon", "Zariski",
  "Coxeter", "Dirichlet", "Euler", "Lie", "Pell", "Wilson", "Lagrange", "Cayley", "Bezout", "Chebyshev", "Hermite", "Jordan", "Ore", "Prufer",
  "Wedderburn", "Frobenius", "Klein", "Kummer", "Cohen", "Macaulay", "Gorenstein", "Henselian", "Bezoutian", "Baire", "Polish", "Stone", "Cech",
]);
/** Last words that make the phrase an adjective ("is reduced"), not a noun ("is a domain"). */
const ADJECTIVE_WORDS = new Set(["free", "simple", "open", "closed", "prime", "normal", "bounded", "finite", "compact", "dense", "adjoint", "flat", "smooth", "exact", "pure", "perfect", "square"]);

/**
 * A reading of a predicate the rules do not know, from its Mathlib name: IsReduced → "reduced",
 * IsDedekindDomain → "a Dedekind domain", IsSelfAdjoint → "self-adjoint". Mathlib names say what they
 * mean, so this is usually right; it stays recorded as a gap so a proper wording can be added.
 */
export function camelWords(name: string): string | null {
  const m = /^Is([A-Z][A-Za-z]*)$/.exec(name.replace(/^.*\./, ""));
  if (!m) return null;
  const parts = m[1].match(/[A-Z][a-z]+|[A-Z]+(?![a-z])/g);
  if (!parts || parts.join("") !== m[1]) return null;
  if (parts.length === 1 && PROPER.has(parts[0])) return null;
  const words = parts.map((w) => (PROPER.has(w) || /^[A-Z]{2,}$/.test(w) ? w : w.toLowerCase()));
  const text = words.join(" ").replace(/^self /, "self-").replace(/^non /, "non-").replace(/\b([a-z]) (?=[a-z])/g, "$1-").replace(/ (four|two|three)$/, "-$1");
  const last = words[words.length - 1].toLowerCase();
  const adjective = /(ed|al|ar|ive|ent|ant|ble|ic|ous|ary|ful|less|ite|ile|ian|oid)$/.test(last) || ADJECTIVE_WORDS.has(last);
  return adjective ? text : `${article(text)} ${text}`;
}

function asPredicate(n: Node): { words: string; subject: Node[]; guessed?: string } | null {
  if (n.k === "id") {
    const r = splitReceiver(n.v);
    const pred = r && (PRED[r.field] ?? PRED[r.field.replace(/^.*\./, "")]);
    return r && pred ? { words: pred, subject: [{ k: "id", v: r.recv }] } : null;
  }
  if (n.k !== "app" || n.f.k !== "id") return null;
  let name = n.f.v;
  let args = n.args;
  if (name.startsWith(".")) name = name.slice(1);
  else if (!PRED[name]) {
    const r = splitReceiver(name);
    if (r) {
      name = r.field;
      args = [{ k: "id", v: r.recv }, ...args];
    }
  }
  const pred = PRED[name] ?? PRED[name.replace(/^.*\./, "")];
  if (pred && args.length >= 1 && !(/^an? /.test(pred) && dropField(args).length > 1)) return { words: pred, subject: dropField(args) };
  // An unknown IsXyz of one thing: read its name.
  const guess = !FN[name] && !FN[name.replace(/^.*\./, "")] ? camelWords(name) : null;
  const subject = dropField(args);
  return guess && subject.length === 1 ? { words: guess, subject, guessed: name } : null;
}

const NEGATED: Record<string, string> = table({ "=": "\\neq", "≠": "=", "<": "\\ge", ">": "\\le", "≤": ">", "≥": "<", "∈": "\\notin", "∉": "\\in", "∣": "\\nmid" });

/** A proposition in words, with the terms in $…$: what a paper would write. */
function prose(n: Node, c: Ctx): string {
  if (n.k === "bin" && n.inst) return prose(n.r, c);
  const m = (x: Node, prec = 0) => `$${print(x, c, prec)}$`;
  switch (n.k) {
    case "id": {
      if (n.v === "True") return "true";
      if (n.v === "False") return "a contradiction";
      const pred = asPredicate(n);
      if (pred) return `${m(pred.subject[0], 96)} is ${pred.words}`;
      break;
    }
    case "un":
      if (n.op === "¬") {
        const e = n.e;
        const pred = asPredicate(e);
        if (pred?.guessed) c.misses.add(pred.guessed);
        if (pred) return `${listWords(pred.subject.map((s) => m(s)))} ${pred.subject.length > 1 ? "are" : "is"} not ${pred.words}`;
        if (e.k === "bin" && NEGATED[e.op]) return `$${print(e.l, c, 51)} ${NEGATED[e.op]} ${print(e.r, c, 51)}$`;
        if (e.k === "bind" && e.q === "∃") return `there is no ${prose(e, c).replace(/^there (is|are) (an? )?/, "")}`;
        return `it is not the case that ${prose(e, c)}`;
      }
      break;
    case "bin": {
      if (n.op === "∧") return listWords(conjuncts(n).map((x) => prose(x, c)));
      if (n.op === "∨") return listWords([n.l, n.r].map((x) => prose(x, c)), "or");
      if (n.op === "↔") return `${prose(n.l, c)} if and only if ${prose(n.r, c)}`;
      if (n.op === "→") {
        const premises = [n.l];
        let concl = n.r;
        while (concl.k === "bin" && concl.op === "→") {
          premises.push(concl.l);
          concl = concl.r;
        }
        const said = premises.map((x, i) => {
          const simple = x.k === "bind" && x.q === "∀" && !x.bound && x.body.k !== "bind" && !(x.body.k === "bin" && ["→", "↔", "∧", "∨"].includes(x.body.op));
          return simple && i < premises.length - 1 ? `${prose(x.body, c)} for every $${x.vars.map(ident).join(", ")}$` : prose(x, c);
        });
        return `if ${listWords(said)}, then ${prose(concl, c)}`;
      }
      break;
    }
    case "bind": {
      if (n.q === "λ") break;
      if (n.q === "∀ᶠ" || n.q === "∃ᶠ") {
        const near = nearPoint(n.bound?.e, c, n.q);
        return `${eventually(n.q, n.bound?.e)} $${n.vars.map(ident).join(", ")}${near}$, ${prose(n.body, c)}`;
      }
      if (n.q === "∀ᵐ" || n.q === "∃ᵐ") {
        const wrt = n.bound ? ` (for the measure $${print(n.bound.e, c)}$)` : "";
        return `${n.q === "∀ᵐ" ? "for almost every" : "for a set of positive measure of"} $${n.vars.map(ident).join(", ")}$${wrt}, ${prose(n.body, c)}`;
      }
      // Nested binders of one kind read as one: ∃ a, ∃ b, P → "there are a and b such that P".
      let body = n.body;
      const groups: { vars: string[]; ty?: Node; bound?: { op: string; e: Node } }[] = [{ vars: n.vars.filter((v) => v !== "_"), ty: n.ty, bound: n.bound }];
      while (body.k === "bind" && body.q === n.q) {
        groups.push({ vars: body.vars.filter((v) => v !== "_"), ty: body.ty, bound: body.bound });
        body = body.body;
      }
      const all = groups.flatMap((g) => g.vars);
      const plural = all.length > 1;
      const describe = (g: (typeof groups)[number]) => {
        const vs = g.vars.map(ident).join(", ");
        if (g.bound) return `$${vs} ${REL[g.bound.op] ?? g.bound.op} ${print(g.bound.e, c)}$`;
        const words = typeWords(g.ty, g.vars.length > 1, c);
        // "subset of $X$" → "subset $u$ of $X$": the name goes right after the noun.
        const split = words ? /^(.+?) ((?:of|over) .+)$/.exec(words) : null;
        if (split) return `${split[1]} $${vs}$ ${split[2]}`;
        if (words) return `${words} $${vs}$`;
        if (g.ty) return `$${vs} ${g.ty.k === "bin" && g.ty.op === "→" ? ":" : "\\in"} ${print(g.ty, c).replace(/\\implies/g, "\\to")}$`;
        return `$${vs}$`;
      };
      if (n.q === "∃" || n.q === "∃!") {
        // "there is a prime p such that n ≤ p": a one-word predicate on the only variable moves in front.
        let parts = conjuncts(body);
        let noun = "";
        if (all.length === 1 && groups.length === 1 && !groups[0].bound && !typeWords(groups[0].ty, false, c)) {
          const i = parts.findIndex((x) => {
            const pr = asPredicate(x);
            return !!pr && pr.subject.length === 1 && pr.subject[0].k === "id" && pr.subject[0].v === all[0] && !/ /.test(pr.words);
          });
          if (i >= 0) {
            noun = asPredicate(parts[i])!.words;
            parts = parts.filter((_, j) => j !== i);
          }
        }
        const single = !plural ? typeWords(groups[0].ty, false, c) : null;
        const who = noun
          ? `${noun} $${ident(all[0])}$`
          : groups
              .map((g) => {
                const w = plural && g.vars.length === 1 && !g.bound ? typeWords(g.ty, false, c) : null;
                return `${w ? `${article(w)} ` : ""}${describe(g)}`;
              })
              .join(" and ");
        const lead = n.q === "∃!" ? "there is exactly one" : plural ? "there are" : "there is";
        const art = n.q === "∃!" ? "" : noun ? `${article(noun)} ` : single ? `${article(single)} ` : "";
        const rest = parts.length ? ` such that ${listWords(parts.map((x) => prose(x, c)))}` : "";
        return `${lead} ${art}${who}${rest}`;
      }
      // ∀: "for every natural number n, …" / "for all x, y ∈ S, if …, then …"
      return `for ${plural ? "all" : "every"} ${groups.map(describe).join(" and ")}, ${prose(body, c)}`;
    }
    case "app": {
      const pred = asPredicate(n);
      if (pred?.guessed) c.misses.add(pred.guessed);
      if (pred) return `${listWords(pred.subject.map((s) => m(s)))} ${pred.subject.length > 1 ? "are" : "is"} ${pred.words}`;
      break;
    }
  }
  return m(n);
}

/** A Lean proposition as a sentence: words for the logic, LaTeX for the terms (in `latex`, with $…$). */
export function leanProse(src: string): Translated {
  const toks = tokenize(letLines(vectors(stripComments(src))).replace(/\s+/g, " ").trim());
  if (!toks.length) return { latex: "", confidence: 0, misses: [] };
  try {
    const parser = new Parser(toks);
    const tree = parser.expr(0);
    const c: Ctx = { unknown: parser.unknown, misses: new Set() };
    let text = prose(tree, c);
    if (!parser.done()) {
      c.unknown += toks.length - parser.i;
      text += " $\\texttt{…}$";
    }
    const confidence = Math.max(0, 1 - c.unknown / Math.max(4, toks.length / 2));
    return { latex: text, confidence, misses: [...c.misses] };
  } catch {
    return { latex: `$\\texttt{${src.slice(0, 80).replace(/[\\{}$&#%_^~]/g, " ")}}$`, confidence: 0, misses: ["(could not parse)"] };
  }
}

/** The negation of a proposition, pushed through one relation: ¬(n ≤ p) is n > p. */
export function negateLean(src: string): string {
  const s = src.trim();
  if (s.startsWith("¬")) return s.slice(1).trim().replace(/^\((.*)\)$/, "$1");
  const m = /^([^<>≤≥=≠∣∧∨→↔∀∃,]+?)\s*(≤|<|≥|>|=|≠)\s*([^<>≤≥=≠∧∨→↔∀∃,]+)$/.exec(s);
  if (m) {
    const flip: Record<string, string> = { "≤": ">", "<": "≥", "≥": "<", ">": "≤", "=": "≠", "≠": "=" };
    return `${m[1].trim()} ${flip[m[2]]} ${m[3].trim()}`;
  }
  return `¬(${s})`;
}

/* ---------------- Statements: Let / Assume / Then ---------------- */

export interface StatementPart {
  role: "variable" | "structure" | "hypothesis" | "conclusion";
  /** Exact Lean text this part comes from (to highlight it in the code). */
  lean: string;
  /** The part in mathematics: words with $…$ math. */
  math: string;
}

export interface RuleStatement {
  /** Names and symbols the rules could not translate (see the coverage page). */
  misses: string[];
  /** One paragraph in the style of a paper, with $…$ math. */
  statement: string;
  parts: StatementPart[];
  confidence: number;
}

/** Type classes read as words: [Group G] → “G is a group”. */
/** `[Module R M]`, `[NormedAlgebra 𝕜 A]`, `[IsNoetherian R M]`: M is a (normed, Noetherian…) R-module. */
const OVER: Record<string, [string, string]> = table({
  Module: ["", "module"], Algebra: ["", "algebra"], NormedAlgebra: ["normed ", "algebra"], IsNoetherian: ["Noetherian ", "module"],
  IsArtinian: ["Artinian ", "module"], NormedSpace: ["", "normed space"], InnerProductSpace: ["", "inner product space"],
});

function structureOver(cls: string, r: string, x: string): string | null {
  const o = OVER[cls];
  if (!o) return null;
  const [adj, kind] = o;
  if (kind.includes(" ")) return `$${x}$ is ${article(kind)} ${kind} over $${r}$`;
  return adj ? `$${x}$ is ${article(adj)} ${adj}$${r}$-${kind}` : `$${x}$ is ${article(r)} $${r}$-${kind}`;
}

const CLASSES: Record<string, string> = table({
  HasTau: "with an internal action $\\tau$", Deterministic: "deterministic", ImageFinite: "image-finite", Terminating: "terminating",
  Acyclic: "acyclic", Total: "total",
  DivisionSemiring: "a division semiring", OrderTopology: "carrying the order topology", DiscreteTopology: "discrete",
  IsZeroOrProbabilityMeasure: "a probability measure or zero", NoZeroDivisors: "without zero divisors", Archimedean: "Archimedean",
  OrderedCancelAddCommMonoid: "an ordered cancellative commutative monoid", T1Space: "T1", T3Space: "regular", NormalSpace: "normal",
  PolishSpace: "Polish", SigmaFinite: "σ-finite", IsFiniteMeasure: "a finite measure",
  Group: "a group", CommGroup: "an abelian group", AddGroup: "an additive group", AddCommGroup: "an abelian group", Monoid: "a monoid",
  CommMonoid: "a commutative monoid", Ring: "a ring", CommRing: "a commutative ring", Field: "a field", DivisionRing: "a division ring",
  Semiring: "a semiring", CommSemiring: "a commutative semiring", IsDomain: "an integral domain", EuclideanDomain: "a Euclidean domain",
  TopologicalSpace: "a topological space", MetricSpace: "a metric space", PseudoMetricSpace: "a pseudometric space",
  NormedAddCommGroup: "a normed abelian group", NormedField: "a normed field", NormedSpace: "a normed space", InnerProductSpace: "an inner product space",
  CompleteSpace: "complete", T2Space: "Hausdorff", CompactSpace: "compact", LinearOrder: "linearly ordered", PartialOrder: "partially ordered",
  Preorder: "preordered", Lattice: "a lattice", Fintype: "finite", Finite: "finite", Infinite: "infinite", Nonempty: "nonempty",
  MeasurableSpace: "a measurable space", MeasureSpace: "a measure space", Module: "a module", Algebra: "an algebra", Countable: "countable",
  CharZero: "of characteristic zero", Semifield: "a semifield", IsMulTorsionFree: "torsion-free", IsAddTorsionFree: "torsion-free",
  NormedRing: "a normed ring", NormedCommRing: "a normed commutative ring", NontriviallyNormedField: "a nontrivially normed field", RCLike: "ℝ or ℂ",
  OrderedAddCommGroup: "an ordered abelian group", LinearOrderedAddCommGroup: "a linearly ordered abelian group", IsStrictOrderedRing: "strictly ordered", IsOrderedRing: "ordered", Nontrivial: "nontrivial",
  NoncompactSpace: "noncompact", SecondCountableTopology: "second countable", IsEmpty: "empty", IsAlgClosed: "algebraically closed",
  ProperSpace: "proper", LocallyCompactSpace: "locally compact", ConnectedSpace: "connected", OrderedSemiring: "an ordered semiring", LinearOrderedField: "an ordered field", OrderedRing: "an ordered ring", SeminormedGroup: "a seminormed group",
  SeminormedAddGroup: "a seminormed additive group", NormedGroup: "a normed group", Fact: "such that", IsProbabilityMeasure: "a probability measure",
  AddCommMonoid: "a commutative additive monoid", AddMonoid: "an additive monoid", StarRing: "a $\\star$-ring",
  IsNoetherianRing: "a Noetherian ring", IsArtinianRing: "an Artinian ring", NoetherianSpace: "a Noetherian space", IsAffine: "affine",
  IsDedekindDomain: "a Dedekind domain", IsPrincipalIdealRing: "a principal ideal ring", IsLocalRing: "a local ring",
  HasZeroMorphisms: "with zero morphisms", Abelian: "abelian", Preadditive: "preadditive",
  // Orders and lattices. Instance arguments arrive by their last name: [Std.Refl r] is Refl.
  OrderBot: "with a least element $\\bot$", OrderTop: "with a greatest element $\\top$", BoundedOrder: "bounded",
  SemilatticeSup: "a join-semilattice", SemilatticeInf: "a meet-semilattice", DistribLattice: "a distributive lattice",
  CompleteLattice: "a complete lattice", CompleteLinearOrder: "a complete linear order", BooleanAlgebra: "a Boolean algebra",
  HeytingAlgebra: "a Heyting algebra", Frame: "a frame", Coframe: "a coframe", CompleteDistribLattice: "a completely distributive lattice",
  Max: "with a maximum $\\sqcup$", Min: "with a minimum $\\sqcap$", Compl: "with a complement $\\cdot^{c}$",
  SDiff: "with a difference $\\setminus$", LE: "with a relation $\\le$", LT: "with a relation $<$",
  WellFoundedLT: "where $<$ is well-founded", WellFoundedGT: "where $>$ is well-founded", DenselyOrdered: "densely ordered",
  NoMaxOrder: "without a greatest element", NoMinOrder: "without a least element", LocallyFiniteOrder: "locally finite",
  FloorSemiring: "with a floor function", FloorRing: "with a floor function",
});

/** Classes of a relation, not of a type: [Std.Refl r], [IsTrans α r]. The relation is the last argument. */
const RELATION_CLASSES: Record<string, string> = table({
  Refl: "reflexive", Symm: "symmetric", Irrefl: "irreflexive", Antisymm: "antisymmetric", Asymm: "asymmetric",
  IsRefl: "reflexive", IsSymm: "symmetric", IsIrrefl: "irreflexive", IsTrans: "transitive", IsAntisymm: "antisymmetric",
  IsAsymm: "asymmetric", IsPreorder: "a preorder", IsPartialOrder: "a partial order", IsEquiv: "an equivalence relation",
  IsStrictOrder: "a strict order", IsLinearOrder: "a linear order", IsWellOrder: "a well-order", IsStrictTotalOrder: "a strict total order",
});

// Plumbing that says how Lean finds structure, not anything a reader must check.
const SKIP_CLASSES = /^(ContinuousSMul|ContinuousMul|ContinuousAdd|Small|Zero|One|IsScalarTower|SMulCommClass|LeAtTop|DecidableEq|Decidable|DecidablePred|DecidableRel|DecidableLE|DecidableLT|Inhabited|Repr|BEq|Hashable|ToString|MeasurableSingletonClass|BorelSpace|FunLike|EquivLike|MonoidHomClass|AddMonoidHomClass|RingHomClass|AlgHomClass|MulHomClass|ZeroHomClass|OneHomClass|ContinuousMapClass|LinearMapClass|SemilinearMapClass|OrderHomClass|MonoidWithZeroHomClass|CoeFun|CoeSort|Coe|NNRatCast|RatCast|IntCast|NatCast|OfNat|Nat\.AtLeastTwo|AtLeastTwo|Fact\b(?=x)|Encodable|Countable\b(?=x)|Unique|Lean\.\w+)$/;

interface Binder {
  open: string;
  text: string;
  names: string[];
  type: string;
}

/** A binder group that is only names: `s t r'`. */
const UNTYPED = /^\s*[\p{L}_][\p{L}\p{N}_'!?₀-₉]*(\s+[\p{L}_][\p{L}\p{N}_'!?₀-₉]*)*\s*$/u;

function splitBinders(src: string): Binder[] {
  const out: Binder[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const close = { "(": ")", "{": "}", "[": "]", "⦃": "⦄" }[c];
    if (!close) {
      i++;
      continue;
    }
    let depth = 0;
    let j = i;
    for (; j < src.length; j++) {
      if ("([{⦃⟨".includes(src[j])) depth++;
      else if (")]}⦄⟩".includes(src[j])) {
        depth--;
        if (depth === 0) break;
      }
    }
    const text = src.slice(i, j + 1);
    const inner = src.slice(i + 1, j);
    const colon = topLevelColon(inner);
    // (μ : Measure Ω := by volume_tac): the default value is not part of the type.
    // Only a := at the top: Foo (n := n) K is a named argument, part of the type.
    const typeOf = (t: string) => {
      let d = 0;
      for (let k = 0; k < t.length; k++) {
        if ("([{⟨".includes(t[k])) d++;
        else if (")]}⟩".includes(t[k])) d--;
        else if (d === 0 && t[k] === ":" && t[k + 1] === "=" && /\s/.test(t[k - 1] ?? "")) return t.slice(0, k).trim();
      }
      return t.trim();
    };
    // [∀ W : T, Fintype (P W)]: an instance for every W, not names "∀ W" of type T.
    const quantified = c === "[" && /^\s*[∀Π]/.test(inner);
    if (colon >= 0 && !quantified) out.push({ open: c, text, names: inner.slice(0, colon).trim().split(/\s+/).filter(Boolean), type: typeOf(inner.slice(colon + 1)) });
    // {s t r'} or (x y): variables whose types Lean infers. Only [·] without a colon is an instance.
    else if (c !== "[" && /^\s*[\p{L}_][\p{L}\p{N}_'₀-₉]*\s*:=/u.test(inner)) out.push({ open: c, text, names: [inner.split(":=")[0].trim()], type: "" });
    else if (c !== "[" && UNTYPED.test(inner)) out.push({ open: c, text, names: inner.trim().split(/\s+/), type: "" });
    else out.push({ open: c, text, names: [], type: inner.trim() });
    i = j + 1;
  }
  return out;
}

function topLevelColon(s: string): number {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if ("([{⟨".includes(s[i])) depth++;
    else if (")]}⟩".includes(s[i])) depth--;
    else if (s[i] === ":" && depth === 0 && s[i + 1] !== "=") return i;
  }
  return -1;
}

/** Heads of propositions that are not in PRED: two-argument predicates and measure-theoretic ones. */
const PROP_HEADS = new Set(["IsUniform", "IndepFun", "Measurable", "AEMeasurable", "Integrable", "HasDerivAt", "ContinuousOn", "DifferentiableAt", "Tendsto", "Filter.Tendsto"]);

/** Does a binder's type look like a proposition (so the binder is a hypothesis, not a variable)? */
function looksLikeProp(type: string): boolean {
  // ℝ≥0 and ℝ≥0∞ are types whose names contain ≥; strip them before looking for a relation.
  type = type.replace(/[ℝℚ]≥0∞?/g, "T");
  const head = /^\s*([\w.']+)/.exec(type)?.[1] ?? "";
  return PROP_HINT.test(type) || head in PRED || PROP_HEADS.has(head) || PROP_HEADS.has(head.replace(/^.*\./, ""));
}

const PROP_HINT = /[=≠<>≤≥∣∈∉⊆↔→∧∨¬∀∃]|^(Nat\.)?Prime\b|\.(Prime|Infinite|Finite|Nonempty)\b|^(Even|Odd|Continuous|Injective|Surjective|Monotone|Tendsto|IsOpen|IsClosed|IsCompact|Irrational|Summable|Differentiable|Squarefree)\b/;

/** Types an indexed family is often made of: (s : ∀ i, Finset (ι i)) is a finite set for each i. */
const FAMILY_HEADS = new Set(["List", "Set", "Finset", "Multiset", "Option", "Array", "Fin", "Matrix", "Polynomial", "Submodule", "Subgroup", "Ideal", "Filter", "Measure", "Type", "ℝ", "ℕ", "ℤ", "ℚ", "ℂ"]);

/**
 * (x : ∀ i, π i) and (l : ∀ a, List (σ a)) declare a family of objects, one for each i: not a claim
 * about every i. What follows the comma tells them apart. A family has a type there (a Greek or
 * capital letter applied to the bound name, or a known type such as List or Finset), with no
 * relation or connective in it. P and Q are left out: they usually name properties.
 * Returns the bound names and the type of each member, or null for a claim.
 */
function familyType(type: string): { vars: string[]; body: string } | null {
  const m = /^\s*∀\s*([^,]+),\s*(.+)$/u.exec(type);
  if (!m) return null;
  const body = m[2].trim();
  if (/[=≠<>≤≥∣∈∉⊆↔∧∨¬∃∀]/.test(body)) return null;
  // E i → F i is a family of maps; IsOpen U → C U is a rule about every U.
  if (/→/.test(body) && body.split("→").some((piece) => looksLikeProp(piece.replace(/→/g, "")) || /^\s*\(?\s*[a-zPQ]\w*\s/.test(piece) && !/^\s*\(?\s*Fin\b/.test(piece))) return null;
  const head = (/^\(?\s*([\p{L}][\p{L}\p{N}_.'₀-₉]*)/u.exec(body)?.[1] ?? "").replace(/^.*\./, "");
  if (head in PRED || PROP_HEADS.has(head)) return null;
  const letter = head.replace(/[₀-₉']+$/, "");
  if (!FAMILY_HEADS.has(head) && !(head in TYPE_WORDS) && !/^[α-ωΑ-Ω]$|^[A-OR-Z]$/u.test(letter)) return null;
  const vars = m[1]
    .replace(/\(([^:()]+):[^()]*\)/g, " $1 ")
    .replace(/:.*$/, "")
    .replace(/[{}()⦃⦄\[\]]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return vars.length ? { vars, body } : null;
}

function isTypeLike(type: string): boolean {
  return /^(Type|Sort)\b|^Type\*|^Sort\*/.test(type);
}

function article(name: string): string {
  if (/^[A-Za-z]$/.test(name)) return /^[aefhilmnorsx]$/i.test(name) ? "an" : "a";
  if (/^(uni|use|usu|uti|eu|one\b)/i.test(name)) return "a";
  return /^[aeiou]/i.test(name) ? "an" : "a";
}

/**
 * A theorem's statement in the style of a paper: “Let n ∈ ℕ. Assume 0 < n. Then …”.
 * Binders become variables, structures and hypotheses; the type after the colon is the conclusion.
 */
/**
 * (H : FacetPresentation P) … H.toPolytope.carrier: a name like a proof's that the statement takes
 * apart by its fields is an object. A proof is taken apart only by its logical pieces (H.1, H.le, H.mp).
 */
export function usedAsData(name: string, statement: string, type = ""): boolean {
  if (/^(?:[\w]+\.)*(?:Is|Has)[A-Z]/.test(type.trim()) || looksLikeProp(type)) return false;
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const mm of statement.matchAll(new RegExp(`(?<![\\w.'])${esc}\\.([A-Za-z_][\\w']*)`, "gu"))) {
    if (mm[1].includes("_")) continue; // H.isClosed_compl: a lemma applied to a proof
    if (!/^(1|2|le|lt|ge|gt|ne|symm|trans|mp|mpr|out|elim|left|right|resolve_left|resolve_right|some|choose|choose_spec|exists|of_\w+|not\w*|imp|antisymm|mono|bot|top|eq|ne'|le'|lt'|subset|trans_le|trans_lt|pos|nonneg|ne_zero)$/.test(mm[1])) return true;
  }
  return false;
}

/**
 * The names the statement being read declares. A reading runs start to finish without interruption,
 * so the parser and printer can consult them: `NAE hm` drops the proof hm, and `poly.fs`, where fs is
 * also a variable, is the field fs of poly, not the function fs applied to poly.
 */
let localNames: Set<string> = new Set();
let localProofs: Set<string> = new Set();
/** Names of lists and multisets: filtering one is not a set comprehension. */
let localLists: Set<string> = new Set();
/** The names that stand for whole numbers, and which ("N", "Z"); "x" for any other bound variable. */
let localWhole: Map<string, Whole> = new Map();
export function setStatementNames(names: Set<string>, proofs: Set<string> = new Set(), lists: Set<string> = new Set(), whole: Map<string, Whole> = new Map()): void {
  localWhole = whole;
  localNames = names;
  localProofs = proofs;
  localLists = lists;
}

/** The names the binders declare as natural numbers or integers. */
export function wholeBinders(bs: { names: string[]; type: string }[]): Map<string, Whole> {
  return new Map(bs.flatMap((b) => b.names.map((n): [string, Whole] => [n, /^(ℕ|Nat)$/.test(b.type.trim()) ? "N" : /^(ℤ|Int)$/.test(b.type.trim()) ? "Z" : "x"])));
}

/**
 * Adds the variables a statement binds itself (∀ k : ℕ, …), so that a reading that opens the quantifier in
 * words still knows their type. A name used with two types counts as not known.
 */
export function learnWhole(tree: Node): void {
  const found = new Map<string, Whole>();
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (!x || typeof x !== "object") return;
    const n = x as Node;
    if (n.k === "bind") {
      const t = n.ty ? wholeType(n.ty) : "x";
      for (const v of n.vars) found.set(v, (found.get(v) ?? localWhole.get(v) ?? t) === t ? t : "x");
    }
    Object.values(n).forEach(walk);
  };
  walk(tree);
  localWhole = new Map([...localWhole, ...found]);
  settleWhole(tree);
}

/** The names the binders declare as lists or multisets. */
export function listBinders(bs: { names: string[]; type: string }[]): Set<string> {
  return new Set(bs.filter((b) => /^(List|Multiset|Array)\b/.test(b.type.trim())).flatMap((b) => b.names));
}

/** Types of objects, never of proofs: (h : List α) is a list that happens to be called h. */
export const isDataType = (type: string): boolean => /^(Set|Finset|List|Array|Vector|Option|Multiset|Fin|Matrix|Polynomial|SimpleGraph)\b/.test(type.trim());

/** The binders whose names stand for proofs: (hm : m ≥ 3), (hP : is_symmetricB P). */
export function proofBinders(binders: string, type: string): Set<string> {
  const out = new Set<string>();
  for (const b of splitBinders(binders)) {
    if (b.open === "[" || !b.names.length || !b.names.every((n) => /^h/.test(n))) continue;
    if (b.type.trim() in TYPE_WORDS || isTypeLike(b.type) || b.names.some((n) => usedAsData(n, type, b.type))) continue;
    if (isDataType(b.type)) continue;
    // h : β → ℝ is a function that happens to be called h: its values are numbers.
    const value = /→\s*([^→]+)$/.exec(b.type)?.[1].trim();
    if (value && !/[=≠<>≤≥∣∈∉⊆↔∧∨¬∀∃]/.test(b.type) && (value in TYPE_WORDS || /^(Set|Finset|List|Fin)\b/.test(value))) continue;
    for (const n of b.names) out.add(n);
  }
  return out;
}

export function ruleStatement(kind: string, name: string, binders: string, type: string, body = ""): RuleStatement {
  setStatementNames(new Set(splitBinders(binders).flatMap((b) => b.names)), proofBinders(binders, type), listBinders(splitBinders(binders)), wholeBinders(splitBinders(binders)));
  const parts: StatementPart[] = [];
  let unknown = 0;
  let total = 0;
  const misses = new Set<string>();
  const tr = (s: string) => {
    const t = leanToLatex(s);
    total++;
    unknown += 1 - t.confidence;
    for (const m of t.misses) misses.add(m);
    return t.latex;
  };
  // A proposition as a sentence (words with $…$), counted the same way.
  const trProse = (s: string) => {
    const t = leanProse(s);
    total++;
    unknown += 1 - t.confidence;
    for (const m of t.misses) misses.add(m);
    return t.latex;
  };

  const types: string[] = [];
  // What each type is: "G" → ["finite", "an abelian group"], to say "Let G be a finite abelian group".
  const about = new Map<string, string[]>();
  const extraStructs: string[] = [];
  for (const b of splitBinders(binders)) {
    const head = /^([\w.]+)/.exec(b.type)?.[1].replace(/^.*\./, "") ?? "";
    const byName = b.open === "{" && b.names.length > 0 && (CLASSES[head] !== undefined || SKIP_CLASSES.test(head) || head === "MeasurableSpace");
    if (b.open === "[" || byName) {
      const each = /^∀\s*([^,]+),\s*([\w.]+)\s+(.+)$/.exec(b.type);
      if (each) {
        const cls = each[2].replace(/^.*\./, "");
        if (SKIP_CLASSES.test(cls)) continue;
        const args = topLevelArgs(each[3]);
        if (CLASSES[cls] && args.length === 1) {
          const vs = each[1].replace(/[()]/g, " ").split(":")[0].trim().split(/\s+/).map((v) => leanToLatex(v).latex).join(", ");
          const math = `$${leanToLatex(args[0].replace(/^\((.*)\)$/, "$1")).latex}$ is ${CLASSES[cls]} for every $${vs}$`;
          extraStructs.push(math);
          parts.push({ role: "structure", lean: b.text, math });
          continue;
        }
      }
      const m = /^([\w.]+)\s+(.*)$/.exec(b.type);
      // [L.LeAtTop] is the class LeAtTop applied to L.
      const cls = m?.[1].replace(/^.*\./, "") ?? b.type.replace(/^.*\./, "");
      if (SKIP_CLASSES.test(cls)) continue;
      if (cls === "Fact" && m) {
        parts.push({ role: "hypothesis", lean: b.text, math: `$${tr(m[2].trim())}$` });
        continue;
      }
      const args = m ? topLevelArgs(m[2]) : /^\p{Ll}[\w₀-₉']*\.[A-Z]\w*$/u.test(b.type) ? [b.type.replace(/\..*$/, "")] : [];
      let math: string;
      if (RELATION_CLASSES[cls] && args.length >= 1 && args.length <= 2) {
        math = `$${leanToLatex(args[args.length - 1].replace(/^\((.*)\)$/, "$1")).latex}$ is ${RELATION_CLASSES[cls]}`;
        extraStructs.push(math);
      } else if (/^(CharP|MulAction|AddAction)$/.test(cls) && args.length === 2) {
        const [x, y] = args.map((a) => leanToLatex(a.replace(/^\((.*)\)$/, "$1")).latex);
        math = cls === "CharP" ? `$${x}$ has characteristic $${y}$` : `$${x}$ acts on $${y}$`;
        extraStructs.push(math);
      } else if (OVER[cls] && args.length === 2) {
        const [r, x] = args.map((a) => leanToLatex(a.replace(/^\((.*)\)$/, "$1")).latex);
        math = structureOver(cls, r, x)!;
        extraStructs.push(math);
      } else if ((CLASSES[cls] || camelWords(cls)) && args.length === 1) {
        const words = CLASSES[cls] ?? camelWords(cls)!;
        math = `$${leanToLatex(args[0]).latex}$ is ${words}`;
        about.set(args[0], [...(about.get(args[0]) ?? []), words]);
      } else {
        math = `$${tr(b.type)}$`;
        extraStructs.push(math);
      }
      parts.push({ role: "structure", lean: b.text, math });
      continue;
    }
    if (!b.type && b.names.length) {
      // Untyped variables: implicit ones are clear from the statement; explicit ones are simply given.
      if (b.open === "(") parts.push({ role: "variable", lean: b.text, math: `$${b.names.map((n) => leanToLatex(n).latex).join(", ")}$ be given` });
      continue;
    }
    if (isTypeLike(b.type)) {
      types.push(...b.names);
      continue;
    }
    const named = b.names.every((n) => /^h|^H|^_/.test(n)) && !(b.type.trim() in TYPE_WORDS) && !isDataType(b.type) && !b.names.some((n) => usedAsData(n, type, b.type));
    const arrowsOnly = /→/.test(b.type) && !/[=≠<>≤≥∣∈∉⊆↔∧∨¬∀∃]/.test(b.type);
    const family = named ? null : familyType(b.type);
    if (family) {
      // "l be a family such that l(a) is a list of elements of σ(a) for every a"
      const at = (n: string) => `${leanToLatex(n).latex}(${family.vars.map((v) => leanToLatex(v).latex).join(", ")})`;
      const each = b.names.map(at).join(", ");
      const many = b.names.length > 1;
      const fnoun = nounType(family.body, many);
      const setOf = /^(Set|Finset)\s+(.+)$/.exec(family.body);
      const member = fnoun
        ? `$${each}$ ${many ? "are" : "is"} ${fnoun}`
        : setOf
          ? `$${each}$ ${many ? "are" : "is"} ${many ? "" : "a "}${setOf[1] === "Finset" ? "finite " : ""}${many ? "subsets" : "subset"} of $${tr(setOf[2])}$`
          : /→/.test(family.body)
            ? `$${each} : ${tr(family.body).replace(/\\implies/g, "\\to")}$`
            : `$${each} \\in ${tr(family.body)}$`;
      const vs = b.names.map((n) => leanToLatex(n).latex).join(", ");
      parts.push({ role: "variable", lean: b.text, math: `$${vs}$ be ${many ? "families" : "a family"} such that ${member} for every $${family.vars.map((v) => leanToLatex(v).latex).join(", ")}$` });
      continue;
    }
    const isProp = named || (!arrowsOnly && looksLikeProp(b.type));
    if (isProp) parts.push({ role: "hypothesis", lean: b.text, math: trProse(b.type) });
    else {
      const vs = b.names.map((n) => leanToLatex(n).latex).join(", ");
      const many = b.names.length > 1;
      const t = b.type.trim();
      const words = TYPE_WORDS[t];
      // Finset α → ℝ is a function, not a finite subset: the arrow must sit inside brackets to belong to the set.
      const outer = t.replace(/\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g, "");
      const setOf = /→/.test(outer) ? null : /^(Set|Finset)\s+(.+)$/.exec(t);
      const noun = nounType(t, many);
      const math = words
        ? `$${vs}$ be ${many ? words[1] : `${article(words[0])} ${words[0]}`}`
        : noun
          ? `$${vs}$ be ${noun}`
          : setOf
          ? `$${vs}$ be ${many ? "" : "a "}${setOf[1] === "Finset" ? "finite " : ""}${many ? "subsets" : "subset"} of $${tr(setOf[2])}$`
          : /→/.test(t) && arrowsOnly
            ? `$${vs} : ${tr(t).replace(/\\implies/g, "\\to")}$ be ${many ? "functions" : "a function"}`
            : `$${vs} \\in ${tr(t)}$`;
      parts.push({ role: "variable", lean: b.text, math });
    }
  }

  const isTheorem = ["theorem", "lemma", "example"].includes(kind);
  if (type && isTheorem) parts.push({ role: "conclusion", lean: type, math: trProse(type) });

  const vars = parts.filter((x) => x.role === "variable").map((x) => x.math);
  const hyps = parts.filter((x) => x.role === "hypothesis").map((x) => x.math);
  const concl = parts.find((x) => x.role === "conclusion")?.math;

  const sentences: string[] = [];
  // "Let G be a finite abelian group", "Let X be a compact metric space", "Let α be a type".
  const subjects = [...new Set([...types, ...about.keys()])];
  const described = subjects.map((t) => {
    const words = about.get(t) ?? [];
    const after = (w: string) => /^(of|without|with|carrying|where)\b/.test(w);
    const adjectives = words.filter((w) => !/^(a|an) /.test(w) && !after(w));
    // "with a maximum ⊔", "with a minimum ⊓" → "with a maximum ⊔ and a minimum ⊓".
    const trailing = words.filter(after).map((w, i, all) => (i > 0 && /^with /.test(w) && /^with /.test(all[i - 1]) ? w.replace(/^with /, "") : w));
    const nouns = words.filter((w) => /^(a|an) /.test(w)).map((w) => w.replace(/^(a|an) /, ""));
    // A second kind of structure reads as "a lattice that is also a bounded order", not "lattice and bounded order".
    const head = nouns.length ? nouns[0] : "type";
    const also = nouns.slice(1).map((n) => `${article(n)} ${n}`);
    const tail = [joinWords(trailing), also.length ? `that is also ${joinWords(also)}` : ""].filter(Boolean).join(" ");
    const phrase = [...adjectives, head, tail].filter(Boolean).join(" ");
    return `$${leanToLatex(t).latex}$ be ${article(phrase)} ${phrase}`;
  });
  if (described.length) sentences.push(`Let ${joinWords(described)}.`);
  if (extraStructs.length) sentences.push(`Assume ${joinWords(extraStructs)}.`);
  if (vars.length) sentences.push(`Let ${joinWords(vars)}.`);
  if (hyps.length) sentences.push(`Assume ${joinWords(hyps)}.`);
  if (concl) sentences.push(sentences.length ? `Then ${concl}.` : `${concl.charAt(0).toUpperCase()}${concl.slice(1)}.`);
  // A definition: its defining formula when it has one (IsDownset(D) :⟺ ∀ A ∈ D, …), else what it defines.
  if (!isTheorem) {
    const head = `\\mathrm{${name.replace(/^.*\./, "").replace(/_/g, "\\_")}}`;
    // Only a formula read in full: leftover code (\texttt) or a symbol set as text would show the reader raw source.
    const readable = (tex: string) => !/\\texttt|\\text\{[^}]*[^\x00-\x7F]/.test(tex);
    const raw = body ? definitionText(kind, name, binders, body) : "";
    const formula = readable(raw) ? raw : "";
    if (formula) sentences.push(`${/^\s*Prop\s*$/.test(type) ? formula.replace(" := ", " :\\iff ") : formula}.`);
    else if (/^\s*Prop\s*$/.test(type)) sentences.push(`Defines the property $${head}$.`);
    else if (type && readable(tr(type))) sentences.push(`Defines $${head} : ${tr(type)}$.`);
    else sentences.push(`Defines $${head}$.`);
  }

  return {
    statement: sentences.join(" ").replace(/\s+/g, " ").trim(),
    parts,
    confidence: total ? Math.max(0, 1 - unknown / total) : 1,
    misses: [...misses],
  };
}

function joinWords(xs: string[]): string {
  if (xs.length <= 1) return xs.join("");
  return `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

/* ---------------- Hidden assumptions and definitions ---------------- */

/** What an instance assumption means, in words. `[DecidableEq α]` → "equality on α can be decided…". */
/** Arguments of an application, split at top level: `(ZMod 2) G` gives ["(ZMod 2)", "G"]. */
function topLevelArgs(src: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of src.trim()) {
    if ("([{⟨".includes(ch)) depth++;
    if (")]}⟩".includes(ch)) depth--;
    if (/\s/.test(ch) && depth === 0) {
      if (cur) out.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

export function describeInstance(text: string): { math: string; note: string } {
  const inner = text.replace(/^\[|\]$/g, "").replace(/^\w+\s*:\s*/, "").trim();
  const m = /^([\w.]+)\s*(.*)$/.exec(inner);
  const cls = m?.[1].replace(/^.*\./, "") ?? inner;
  const arg = m?.[2] ?? "";
  // `(ℙ : Measure Ω)` names ℙ; the type ascription only helps Lean.
  const shown = arg.replace(/^\(\s*([^\s:()]+)\s*:\s*[^()]*\)$/, "$1");
  const a = shown ? `$${leanToLatex(shown).latex}$` : "";
  const TECH: Record<string, string> = {
    DecidableEq: `equality on ${a} can be decided by computation. Always true in classical mathematics; it only lets Lean compute.`,
    Decidable: `the statement ${a} can be decided by computation. Always true classically.`,
    DecidablePred: `the predicate ${a} can be decided by computation. Always true classically.`,
    DecidableRel: `the relation ${a} can be decided by computation. Always true classically.`,
    Inhabited: `${a} has a chosen element.`,
    Nonempty: `${a} has at least one element.`,
    NeZero: `${a} $\\neq 0$.`,
    Fact: `it assumes ${a}.`,
    Fintype: `${a} is finite (with its elements listed).`,
    Finite: `${a} is finite.`,
    Infinite: `${a} is infinite.`,
    Countable: `${a} is countable.`,
    CharZero: `${a} has characteristic zero.`,
    MeasurableSingletonClass: `single points of ${a} are measurable.`,
    BorelSpace: `the measurable sets of ${a} are its Borel sets.`,
    MeasureSpace: `${a} comes with a chosen measure, written $\\mathbb{P}$ or \`volume\`.`,
    IsProbabilityMeasure: `${a} is a probability measure: the whole space has measure 1.`,
    IsFiniteMeasure: `${a} is a finite measure.`,
  };
  if (TECH[cls]) return { math: text, note: TECH[cls] };
  // Two-argument structures: `[Module R M]` says M is an R-module, not that "R M" is a module.
  const two = topLevelArgs(arg);
  if (OVER[cls] && two.length === 2) {
    const [r, x] = two.map((t) => leanToLatex(t.replace(/^\((.*)\)$/, "$1")).latex);
    return { math: text, note: `${structureOver(cls, r, x)}.` };
  }
  const what = CLASSES[cls];
  if (what) return { math: text, note: `${a} is ${what}.` };
  return { math: text, note: `an instance of \`${cls}\`${a ? ` for ${a}` : ""}, filled in automatically by Lean.` };
}

/**
 * A definition in mathematical language, by rules: the value of a short `def`, the fields of a
 * `structure` or `class`, the cases of an `inductive`. Empty when nothing reliable can be said.
 */
export function definitionText(kind: string, name: string, binders: string, body: string): string {
  const short = name.replace(/^.*\./, "");
  const head = `\\mathrm{${short.replace(/_/g, "\\_")}}`;
  const args = splitBinders(binders)
    .filter((b) => b.open === "(" && !b.names.every((n) => /^h/.test(n)))
    .flatMap((b) => b.names)
    .map((n) => leanToLatex(n).latex);
  const b = body.replace(/^\s*:=\s*/, "").trim();
  if (kind === "def" || kind === "abbrev") {
    if (!b || /^by\b/.test(b) || b.length > 240 || /\bmatch\b|\n\s*\|/.test(b)) return "";
    const t = leanToLatex(b);
    if (t.confidence < 0.6) return "";
    return `$${head}${args.length ? `(${args.join(", ")})` : ""} := ${t.latex}$`;
  }
  if (kind === "structure" || kind === "class") {
    const fields = [...b.matchAll(/^\s*(\w[\w']*)\s*:\s*(.+)$/gm)].slice(0, 8);
    if (!fields.length) return "";
    return `Has ${fields.length === 1 ? "one field" : `${fields.length} fields`}: ${fields
      .map((f) => `$\\mathrm{${f[1].replace(/_/g, "\\_")}}$ ${/^h/.test(f[1]) || PROP_HINT.test(f[2]) ? "asserting" : "in"} $${leanToLatex(f[2]).latex}$`)
      .join("; ")}.`;
  }
  if (kind === "inductive") {
    const cases = [...b.matchAll(/^[ \t]*\|[ \t]*(\w[\w']*)[ \t]*(.*)$/gm)].slice(0, 8);
    // A plain list of names is already read in words ("a user is one of: alice, bob or eve").
    if (!cases.length || cases.every((c) => !c[2].trim())) return "";
    return `Built from ${cases.length === 1 ? "one rule" : `${cases.length} rules`}: ${cases
      .map((c) => {
        const ty = c[2].trim().startsWith(":") ? c[2].trim().replace(/^:\s*/, "") : "";
        return `\`${c[1]}\`${ty ? `, giving $${leanToLatex(ty).latex}$` : ""}`;
      })
      .join("; ")}.`;
  }
  return "";
}

/* ---------------- Shared with the plain-words reader (words.ts) ---------------- */

export type TermNode = Node;

/** A Lean term parsed into the tree the printer uses; `complete` is false when some of it was not read. */
export function parseTerm(src: string): { tree: Node; complete: boolean } | null {
  const toks = tokenize(letLines(vectors(stripComments(src))).replace(/\s+/g, " ").trim());
  if (!toks.length) return null;
  try {
    const parser = new Parser(toks);
    const tree = parser.expr(0);
    settleWhole(tree);
    return { tree, complete: parser.done() && parser.unknown === 0 };
  } catch {
    return null;
  }
}

/** The tree without the instance arguments of its binders (∀ [Field F], P is P), as Lean's printer shows it. */
export function stripInstances(n: Node): Node {
  if (n.k === "bin" && n.inst) return stripInstances(n.r);
  if (n.k === "bind") return { ...n, body: stripInstances(n.body) };
  if (n.k === "bin" && (n.op === "→" || n.op === "∧" || n.op === "↔")) return { ...n, l: stripInstances(n.l), r: stripInstances(n.r) };
  return n;
}

/** A tree printed as LaTeX (no dollar signs), and whether every piece of it had a rule. */
export function termLatex(n: Node, casts = false): { latex: string; clean: boolean } {
  const c: Ctx = { unknown: 0, misses: new Set(), casts };
  const latex = print(n, c);
  return { latex, clean: c.unknown === 0 };
}

export { familyType, PRED, TYPE_WORDS, CLASSES, SKIP_CLASSES, splitBinders, splitReceiver, article, isTypeLike, looksLikeProp, dropField, ident };
