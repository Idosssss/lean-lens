/**
 * IR statements: a theorem read in controlled English, after the IR Tool of Guanyang Wang and Peng Zhang
 * (github.com/pengzhang91/lean-ir-tool, Apache 2.0). This is a TypeScript port of the English side of its grammar
 * (Grammar/IREng.gf): the same sentence forms ("Let n ∈ ℕ.", "Suppose that P.", "Then Q.", "There is x ∈ T with the
 * following property."), the same words for types ("a finite set of natural numbers", "a function from A to B"),
 * and the same bracketing rules, which make "and", "or", "if" and the quantifiers show their scope.
 *
 * What is not ported: the IR Tool parses its English back and asks the Lean kernel to compare the result with the
 * theorem. That needs Lean and GF, which a web page does not have, so these readings are not checked: they are built
 * from the same rules, from Lean's source text instead of its elaborated type. Formulas stay formulas ($…$), as in
 * IR, where words would only spell out a relation.
 */
import {
  CLASSES,
  article,
  SKIP_CLASSES,
  camelWords,
  isTypeLike,
  looksLikeProp,
  parseTerm,
  proofBinders,
  setStatementNames,
  splitBinders,
  termLatex,
  type TermNode,
} from "./latex";
import { plainStatement, type PlainReading } from "./words";

/** How a proposition joins others (IREng's PKind): it decides where brackets go. */
type PKind = "atom" | "denied" | "conj" | "disj" | "cond" | "quant" | "post" | "exist" | "listed";
/** A proposition in English: s inside a sentence, c at the start of one (capitalized when it begins with a word). */
interface P {
  s: string;
  c: string;
  k: PKind;
}
/** A type in English (IREng's Ty): "natural number(s)" with the symbol ℕ, bound as "x ∈ ℕ"; or words alone. */
interface Ty {
  sg: string;
  pl: string;
  compl: string;
  /** The type in symbols, as text ($…$ or a label). */
  sym: string;
  /** For a type with a symbol: the LaTeX that binds a name to it, "\\in \\mathbb{N}". */
  bind: string;
  art: string;
  /** The type as the domain or codomain of a function: "ℕ", "lists of natural numbers". */
  ref: string;
  has: boolean;
  fun?: boolean;
  isVar?: boolean;
}

export interface IRParagraph {
  text: string;
  /** Bullets after the text ("All of the following hold:"). */
  items?: string[];
}

export interface IRReading {
  paragraphs: IRParagraph[];
  /** Every formula in it was understood. */
  clean: boolean;
}

interface Ctx {
  clean: boolean;
}

/** The names the statement declares, for telling a variable's field (G.IsAcyclic) from a library name. */
let locals = new Set<string>();

const paren = (s: string) => `(${s})`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const worded = (lower: string, rest: string, k: PKind): P => ({ s: `${lower} ${rest}`, c: `${cap(lower)} ${rest}`, k });
const atom = (s: string): P => ({ s, c: s, k: "atom" });

// The bracketing rules of IREng, one for one.
/** A compound left operand is bracketed. */
const left = (p: P) => (p.k === "atom" || p.k === "denied" ? p.s : paren(p.s));
const leftC = (p: P) => (p.k === "atom" || p.k === "denied" ? p.c : paren(p.s));
/** A later item of a list: anything but an atom is bracketed, or "A and B does not hold" would deny both. */
const later = (p: P) => (p.k === "atom" ? p.s : paren(p.s));
/** What "it is not the case that" denies: bracketed when it is a list or a connective. */
const denial = (p: P) => (["conj", "disj", "listed", "cond"].includes(p.k) ? paren(p.s) : p.s);
/** A right operand: bracketed when it is another connective, or has a quantifier after it. */
function rightOf(op: "conj" | "disj" | "cond", q: P): string {
  if (op === "cond") return q.k === "atom" ? q.s : paren(q.s);
  if (op === "conj" && ["disj", "cond", "denied", "post"].includes(q.k)) return paren(q.s);
  if (op === "disj" && ["denied", "post", "conj", "cond", "listed"].includes(q.k)) return paren(q.s);
  return q.s;
}
/** An existential keeps the kind quant when its body brings commas or an "if" into the sentence. */
const existsKind = (k: PKind): PKind => (k === "cond" || k === "quant" || k === "listed" ? "quant" : "exist");

/** Lean source that reached the formula unread: \mathrm{} holding brackets, ⁻¹' or a space that does not end a command. */
const LEAKED = /\\mathrm\{(?:[^{}]|\{[^{}]*\})*?(\[|⁻|(?<!\\[a-zA-Z]+)\s)/;

/** Whether braces and \\left … \\right pairs nest properly, as KaTeX needs them to. */
function nested(tex: string): boolean {
  const stack: string[] = [];
  for (let i = 0; i < tex.length; i++) {
    const c = tex[i];
    if (c === "\\") {
      if (tex.startsWith("\\left", i) && !/[a-zA-Z]/.test(tex[i + 5] ?? "")) stack.push("left");
      else if (tex.startsWith("\\right", i) && !/[a-zA-Z]/.test(tex[i + 6] ?? "")) {
        if (stack.pop() !== "left") return false;
      }
      i++;
      continue;
    }
    if (c === "{") stack.push("{");
    else if (c === "}" && stack.pop() !== "{") return false;
  }
  return stack.length === 0;
}

function math(n: TermNode, cx: Ctx): string {
  const t = termLatex(n);
  if (!t.clean || LEAKED.test(t.latex) || !nested(t.latex)) cx.clean = false;
  return `$${t.latex}$`;
}

const NUMBER_TYPES: Record<string, [string, string, string]> = {
  ℕ: ["natural number", "natural numbers", "\\mathbb{N}"], Nat: ["natural number", "natural numbers", "\\mathbb{N}"],
  ℤ: ["integer", "integers", "\\mathbb{Z}"], Int: ["integer", "integers", "\\mathbb{Z}"],
  ℚ: ["rational number", "rational numbers", "\\mathbb{Q}"], Rat: ["rational number", "rational numbers", "\\mathbb{Q}"],
  ℝ: ["real number", "real numbers", "\\mathbb{R}"], Real: ["real number", "real numbers", "\\mathbb{R}"],
  ℂ: ["complex number", "complex numbers", "\\mathbb{C}"], Complex: ["complex number", "complex numbers", "\\mathbb{C}"],
  "ℕ+": ["positive natural number", "positive natural numbers", "\\mathbb{N}^{+}"], PNat: ["positive natural number", "positive natural numbers", "\\mathbb{N}^{+}"],
  "ℝ≥0": ["non-negative real number", "non-negative real numbers", "\\mathbb{R}_{\\ge 0}"], NNReal: ["non-negative real number", "non-negative real numbers", "\\mathbb{R}_{\\ge 0}"],
};

const symbolTy = (sg: string, pl: string, tex: string, art = "a"): Ty =>
  ({ sg, pl, compl: "", sym: `$${tex}$`, bind: `\\in ${tex}`, art, ref: `$${tex}$`, has: true });
const wordedTy = (sg: string, pl: string, compl: string, sym: string, art = "a"): Ty =>
  ({ sg, pl, compl, sym, bind: "", art, ref: `${pl}${compl ? ` ${compl}` : ""}`, has: false });

/** A type variable: a capital or Greek letter, possibly with subscripts or primes. */
const TYPE_VAR = /^(\p{Lu}|[α-ωΑ-Ω])[₀-₉']*$/u;

/** The words of a Lean constant's label (IR's label_words): its last component, split into lower-case words. */
export function labelWords(name: string): string {
  const last = name.split(".").pop() ?? name;
  const words: string[] = [];
  for (const piece of last.split("_")) {
    for (const m of piece.matchAll(/([A-Z]+(?=[A-Z][a-z]))|[A-Z]?[a-z]+|[A-Z]+|[0-9]+|[^\W_]+/g)) {
      const w = m[0];
      const keep = m[1] !== undefined || (w === w.toUpperCase() && /[A-Z]/.test(w) && (w.length > 1 || w === piece));
      words.push(keep ? w : w.toLowerCase());
    }
  }
  return words.join(" ");
}

function ty(n: TermNode, cx: Ctx): Ty {
  const t = tyInner(n, cx);
  const fix = (x: string) => x.replace(/\\implies/g, "\\to");
  return { ...t, sg: fix(t.sg), pl: fix(t.pl), compl: fix(t.compl), sym: fix(t.sym), ref: fix(t.ref), bind: fix(t.bind) };
}

function tyInner(n: TermNode, cx: Ctx): Ty {
  if (n.k === "id") {
    const num = NUMBER_TYPES[n.v];
    if (num) return { ...symbolTy(num[0], num[1], num[2], /^integer/.test(num[0]) ? "an" : "a") };
    if (n.v === "Bool") return wordedTy("Boolean", "Booleans", "", "Bool");
    if (n.v === "Prop") return wordedTy("proposition", "propositions", "", "Prop");
    if (n.v === "Type" || n.v === "Sort") return wordedTy("type", "types", "", "Type");
    if (TYPE_VAR.test(n.v)) {
      const sym = math(n, cx);
      return { sg: "element", pl: "elements", compl: `of ${sym}`, sym, bind: "", art: "an", ref: sym, has: false, isVar: true };
    }
  }
  if (n.k === "app" && n.f.k === "id" && n.args.length === 1) {
    const head = n.f.v.replace(/^.*\./, "");
    const a = n.args[0];
    if (head === "Type" || head === "Sort") return wordedTy("type", "types", "", "Type");
    if (head === "Fin") {
      const tex = `\\{0, \\dots, ${termLatex({ k: "bin", op: "-", l: a, r: { k: "num", v: "1" } }).latex}\\}`;
      return symbolTy(`element of $${tex}$`, `elements of $${tex}$`, tex, "an");
    }
    const t = ty(a, cx);
    const sym = math(n, cx);
    const of = `of ${t.pl}${t.compl ? ` ${t.compl}` : ""}`;
    if (head === "Finset") return { ...wordedTy("finite set", "finite sets", of, sym), ref: t.fun ? sym : `finite sets ${of}` };
    if (head === "Set") {
      if (t.isVar || a.k === "id" && NUMBER_TYPES[a.v]) {
        return { sg: "subset", pl: "subsets", compl: `of ${t.sym}`, sym, bind: `\\subseteq ${t.sym.slice(1, -1)}`, art: "a", ref: `subsets of ${t.sym}`, has: true };
      }
      return { ...wordedTy("set", "sets", of, sym), ref: t.fun ? sym : `sets ${of}` };
    }
    if (head === "List") return t.isVar ? { ...wordedTy("word", "words", `over ${t.sym}`, sym), ref: `words over ${t.sym}` } : { ...wordedTy("list", "lists", of, sym), ref: t.fun ? sym : `lists ${of}` };
    if (head === "Option") return wordedTy("optional element", "optional elements", `of ${t.sym}`, sym, "an");
  }
  if (n.k === "bin" && n.op === "→") {
    // A curried function type A → B → C: "a function from A and B to C".
    const doms: TermNode[] = [n.l];
    let cod = n.r;
    while (cod.k === "bin" && cod.op === "→") {
      doms.push(cod.l);
      cod = cod.r;
    }
    const ds = doms.map((d) => ty(d, cx).ref);
    const b = ty(cod, cx);
    const from = ds.length === 1 ? ds[0] : `${ds.slice(0, -1).join(", ")} and ${ds[ds.length - 1]}`;
    const sym = math(n, cx);
    return { ...wordedTy("function", "functions", `from ${from} to ${b.ref}`, sym), ref: sym, fun: true };
  }
  if (n.k === "bin" && n.op === "×") {
    const sym = math(n, cx);
    return { ...wordedTy("pair", "pairs", `in ${sym}`, sym), ref: sym };
  }
  if (n.k === "bin" && n.op === "≃") {
    const a = ty(n.l, cx);
    const b = ty(n.r, cx);
    return wordedTy("bijection", "bijections", `from ${a.pl}${a.compl ? ` ${a.compl}` : ""} to ${b.has ? b.sym : b.pl}`, math(n, cx));
  }
  // A project's type: IR's label of the constant, *label*, or an element of the type written as a formula.
  if (n.k === "id" && /^\p{Lu}/u.test(n.v.replace(/^.*\./, ""))) {
    const w = labelWords(n.v);
    const l = `⟦${w}|${n.v}⟧`;
    return { sg: l, pl: `⟦${pluralWords(w)}|${n.v}⟧`, compl: "", sym: l, bind: "", art: article(w), ref: `⟦${pluralWords(w)}|${n.v}⟧`, has: false };
  }
  const sym = math(n, cx);
  const said = /^\$\\text\{([a-z][a-z -]*?)\s*\}\s*(.*)\$$/.exec(sym);
  if (said) {
    // The printer already has words for this type, in the plural: "measures on α", "simple graphs on V".
    const pl = said[1].trim();
    const sg = pl.replace(/\b(\w+?)(ies|es|s)\b(?=(\s+(on|over|of|in|from|to|with)\b|$))/, (_, w, end) => (end === "ies" ? `${w}y` : end === "es" && /(s|x|z|ch|sh)$/.test(w) ? w : end === "es" ? `${w}e` : w));
    const rest = said[2].trim() ? ` $${said[2].trim()}$` : "";
    if (sg !== pl) return { sg: `${sg}${rest}`, pl: `${pl}${rest}`, compl: "", sym, bind: "", art: article(sg), ref: `${pl}${rest}`, has: false };
  }
  return { sg: "element", pl: "elements", compl: `of ${sym}`, sym, bind: "", art: "an", ref: sym, has: false };
}

function pluralWords(w: string): string {
  return w.replace(/(\w+)$/, (x) => (/(s|x|z|ch|sh)$/.test(x) ? `${x}es` : /[^aeiou]y$/.test(x) ? `${x.slice(0, -1)}ies` : `${x}s`));
}

/** "x ∈ ℕ" or "a word c over A" (IR's some). */
const some = (x: string, t: Ty) => (t.has ? `$${x} ${t.bind}$` : `${t.art} ${t.sg} $${x}$${t.compl ? ` ${t.compl}` : ""}`);
/** "x ∈ ℕ" or "word x over A", after "every" or "no" (IR's bare). */
const bare = (x: string, t: Ty) => (t.has ? `$${x} ${t.bind}$` : `${t.sg} $${x}$${t.compl ? ` ${t.compl}` : ""}`);
/** "Let z ∈ ℕ" or "Let x be a sequence of natural numbers" (IR's being). */
const being = (x: string, t: Ty) => (t.has ? `$${x} ${t.bind}$` : `$${x}$ be ${t.art} ${t.sg}${t.compl ? ` ${t.compl}` : ""}`);
const listed = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
/** Several names of one type: "x, y ∈ ℕ" or "words x and y over A" (IR's group). */
const group = (xs: string[], t: Ty) => (t.has ? `$${xs.join(", ")} ${t.bind}$` : `${t.pl} ${listed(xs.map(dollars))}${t.compl ? ` ${t.compl}` : ""}`);
/** "Let x and y be natural numbers" (IR's LetMany), "Let x, y \\in ℕ" for a type with a symbol. */
const letMany = (xs: string[], t: Ty) => (t.has ? `Let $${xs.join(", ")} ${t.bind}$` : `Let ${listed(xs.map(dollars))} be ${t.pl}${t.compl ? ` ${t.compl}` : ""}`);

/** A bound variable's name in LaTeX. */
const vname = (v: string) => termLatex({ k: "id", v }).latex;
const dollars = (x: string) => `$${x}$`;
const REL_TEX: Record<string, string> = { "∈": "\\in", "≥": "\\ge", ">": ">", "<": "<", "≤": "\\le", "⊆": "\\subseteq", "∉": "\\notin", "≠": "\\ne" };
/** "x ∈ S", "ε > 0": a bounded variable, as one formula. */
function bounded(xs: string[], op: string, e: TermNode, cx: Ctx): string {
  const t = termLatex(e);
  if (!t.clean) cx.clean = false;
  return `$${xs.join(", ")} ${REL_TEX[op] ?? op} ${t.latex}$`;
}

/** The relations whose negation has a symbol of its own. */
const NEGATED: Record<string, string> = { "=": "≠", "∈": "∉", "⊆": "⊈", "≤": ">", "<": "≥" };

function prop(n: TermNode, cx: Ctx): P {
  if (n.k === "wrap" && n.l === "(") return prop(n.e, cx);
  if (n.k === "bin") {
    if (n.op === "∧") {
      const items: TermNode[] = [];
      let t: TermNode = n;
      while (t.k === "bin" && t.op === "∧") {
        items.push(t.l);
        t = t.r;
      }
      items.push(t);
      const ps = items.map((i) => prop(i, cx));
      if (ps.length === 2) {
        const [p, q] = ps;
        return { s: `${left(p)} and ${rightOf("conj", q)}`, c: `${leftC(p)} and ${rightOf("conj", q)}`, k: "conj" };
      }
      // "P, Q and R" (IR's AndThree to AndFive; here any length).
      const rest = ps.slice(1).map(later);
      const body = `${rest.slice(0, -1).map((r) => `, ${r}`).join("")} and ${rest[rest.length - 1]}`;
      return { s: `${left(ps[0])}${body}`, c: `${leftC(ps[0])}${body}`, k: "listed" };
    }
    if (n.op === "∨") {
      const p = prop(n.l, cx);
      const q = prop(n.r, cx);
      return { s: `${left(p)} or ${rightOf("disj", q)}`, c: `${leftC(p)} or ${rightOf("disj", q)}`, k: "disj" };
    }
    if (n.op === "↔") {
      const p = prop(n.l, cx);
      const q = prop(n.r, cx);
      return { s: `${left(p)} if and only if ${rightOf("cond", q)}`, c: `${leftC(p)} if and only if ${rightOf("cond", q)}`, k: "cond" };
    }
    if (n.op === "→") {
      const p = prop(n.l, cx);
      const q = prop(n.r, cx);
      return worded("if", `${left(p)}, then ${q.s}`, "cond");
    }
  }
  if (n.k === "un" && n.op === "¬") {
    const e = n.e.k === "wrap" && n.e.l === "(" ? n.e.e : n.e;
    if (e.k === "bin" && NEGATED[e.op]) return atom(math({ ...e, op: NEGATED[e.op] }, cx));
    const p = prop(e, cx);
    return worded("it is not the case that", denial(p), "quant");
  }
  if (n.k === "bind" && (n.q === "∀" || n.q === "∃" || n.q === "∃!")) {
    const p = prop(n.body, cx);
    const xs = n.vars.map(vname);
    if (n.q === "∀") {
      // "P for every x ∈ X" when P is one relation; "for every x ∈ X, P" otherwise.
      let range: string;
      if (n.bound) range = bounded(xs, n.bound.op, n.bound.e, cx);
      else if (n.ty) {
        const t = ty(n.ty, cx);
        if (xs.length > 1) return worded("for all", `${group(xs, t)}, ${p.s}`, "quant");
        range = bare(xs[0], t);
      } else range = listed(xs.map(dollars));
      // Only membership, an upper bound and a type allow the trailing form (IR's ForallIn, ForallBelow, ForallOne).
      const trailing = !n.bound || n.bound.op === "∈" || n.bound.op === "<";
      if (p.k === "atom" && trailing) return { s: `${p.s} for every ${range}`, c: `${p.c} for every ${range}`, k: "post" };
      return worded(xs.length > 1 && !n.bound ? "for all" : "for every", `${range}, ${p.s}`, "quant");
    }
    // Several choices at once (IR's ExistsMany): "there are x ∈ ℕ and a set S of … such that P".
    if (n.q === "∃" && n.body.k === "bind" && n.body.q === "∃") {
      const items: string[] = [];
      let t: TermNode = n;
      while (t.k === "bind" && t.q === "∃") {
        const ys = t.vars.map(vname);
        if (t.bound) items.push(bounded(ys, t.bound.op, t.bound.e, cx));
        else if (t.ty) {
          const ty1 = ty(t.ty, cx);
          items.push(ys.length > 1 ? group(ys, ty1) : some(ys[0], ty1));
        } else items.push(listed(ys.map(dollars)));
        t = t.body;
      }
      const body = prop(t, cx);
      return worded("there are", `${listed(items)} such that ${body.s}`, existsKind(body.k));
    }
    const one = n.q === "∃!";
    let what: string;
    if (n.bound) what = bounded(xs, n.bound.op, n.bound.e, cx);
    else if (n.ty) {
      const t = ty(n.ty, cx);
      what = xs.length > 1 ? group(xs, t) : one ? bare(xs[0], t) : some(xs[0], t);
    } else what = listed(xs.map(dollars));
    if (one) return worded("there is exactly one", `${what} such that ${p.s}`, existsKind(p.k));
    return worded(xs.length > 1 ? "there are" : "there is", `${what} such that ${p.s}`, existsKind(p.k));
  }
  if (n.k === "bind" && ["∀ᵐ", "∀ᶠ", "∃ᶠ"].includes(n.q) && n.vars.length === 1) {
    const p = prop(n.body, cx);
    const x = dollars(vname(n.vars[0]));
    const along = n.bound?.op === "in" ? n.bound.e : null;
    const atTop = along?.k === "id" && /(^|\.)atTop$/.test(along.v);
    // IR's AlmostEvery: "for almost every x under μ, P".
    if (n.q === "∀ᵐ") {
      const under = n.bound?.op === "∂" ? ` with respect to ${math(n.bound.e, cx)}` : "";
      return worded("for almost every", `${x}${under}, ${p.s}`, "quant");
    }
    // IR's Eventually and Frequently, along Filter.atTop: "for all sufficiently large x", "for infinitely many x".
    if (n.q === "∀ᶠ" && atTop) return worded("for all sufficiently large", `${x}, ${p.s}`, "quant");
    if (n.q === "∃ᶠ" && atTop) {
      if (p.k === "atom") return { s: `${p.s} for infinitely many ${x}`, c: `${p.c} for infinitely many ${x}`, k: "post" };
      return worded("for infinitely many", `${x}, ${p.s}`, "quant");
    }
    // ∀ᶠ x in 𝓝 a: the neighbourhoods of a point.
    if (n.q === "∀ᶠ" && along?.k === "app" && along.f.k === "id" && /^(𝓝|nhds)$/.test(along.f.v) && along.args.length === 1) {
      return worded("for all", `${x} sufficiently close to ${math(along.args[0], cx)}, ${p.s}`, "quant");
    }
    if (along) {
      const l = math(along, cx);
      return worded("for", `${x} ${n.q === "∀ᶠ" ? "eventually" : "frequently"} along ${l}, ${p.s}`, "quant");
    }
  }
  if (n.k === "id" && (n.v === "True" || n.v === "False")) return atom(n.v === "True" ? "true" : "false");
  const lbl = labelProp(n, cx);
  if (lbl) return lbl;
  return atom(math(n, cx).replace(/^\$(.*?)\s*\\text\{\s*((?:is|are|has|does) [^{}$]*)\}\$$/, (_, a, w) => `$${a}$ ${w.trim()}`));
}

/**
 * A proposition of the project, which the translator has no words for: IR's label of the constant, in italics
 * and linked to it. "*sharp quotient asymptotic* holds" (LblProp), "$M$ *is deterministic*" (IsLbl, for a label
 * that begins with a verb), "*decides*$(M, A)$" (LblHolds).
 */
function labelProp(n: TermNode, cx: Ctx): P | null {
  const head = n.k === "id" ? n : n.k === "app" && n.f.k === "id" ? n.f : null;
  if (!head) return null;
  const last = head.v.replace(/^.*\./, "");
  // A project's name in Lean 4 (UpperCamel) or in Lean 3 (snake_case, as is_even or discrete_valuation_ring).
  if (!(/^\p{Lu}/u.test(last) || /^[a-z]+(_[a-z0-9]+)+$/.test(last)) || NUMBER_TYPES[last]) return null;
  const tex = termLatex(n).latex;
  if (!tex.startsWith(`\\mathrm{${last.replace(/_/g, "\\_")}}`)) return null;
  let args = n.k === "app" ? n.args : [];
  // χ.is_even, G.IsAcyclic: a field of a variable, whose subject is that variable.
  const dot = head.v.lastIndexOf(".");
  if (dot > 0 && locals.has(head.v.slice(0, dot))) args = [{ k: "id", v: head.v.slice(0, dot) }, ...args];
  const w = labelWords(head.v);
  const l = `⟦${w}|${head.v}⟧`;
  if (!args.length) return atom(`${l} holds`);
  if (args.length === 1 && /^(is|has|can|are|admits) /.test(w)) return atom(`${math(args[0], cx)} ${l}`);
  return atom(`${l}$(${args.map((a) => math(a, cx).slice(1, -1)).join(", ")})$`);
}


/** A class instance written in a binder: "Assume that G is a group." */
function assumeClass(type: string, cx: Ctx): string | null {
  const m = /^([\w.]+)\s*(.*)$/.exec(type.trim());
  if (!m) return null;
  const args = m[2] ? parseTerm(`f ${m[2]}`) : null;
  if (args && !args.complete) cx.clean = false;
  return assumeClassOf(m[1], args?.tree.k === "app" ? args.tree.args : [], cx);
}

/** A Lean 3 name in Lean 4's spelling, to find its words: no_zero_divisors → NoZeroDivisors. */
const lean4 = (name: string) => (/_|^[a-z]/.test(name) ? name.split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join("") : name);

/** A class applied to its arguments, as an assumption (IR's AssumeClass, AssumeClassNoun, AssumeClassOver). */
function assumeClassOf(name: string, argNodes: TermNode[], cx: Ctx): string | null {
  const cls = lean4(name.replace(/^.*\./, ""));
  if (SKIP_CLASSES.test(cls) || SKIP_CLASSES.test(name)) return null;
  if (cls === "Fact" && argNodes.length === 1) return `Assume the fact that ${prop(argNodes[0], cx).s}`;
  if (argNodes.length === 1) {
    const x = math(argNodes[0], cx);
    if (cls === "Fintype" || cls === "Finite") return `Assume that ${x} is finite`;
    if (cls === "Nonempty") return `Assume that ${x} is nonempty`;
    if (cls === "Infinite") return `Assume that ${x} is infinite`;
    const words = CLASSES[cls] ?? camelWords(cls);
    if (words) return `Assume that ${x} is ${words}`;
    const w = labelWords(name);
    const noun = !/(ed|able|ible|ive|ous|al|ic)$/.test(w);
    return `Assume that ${x} is ${noun ? `${article(w)} ` : ""}⟦${w}|${name}⟧`;
  }
  if (argNodes.length > 1) return `Assume that ⟦${labelWords(name)}|${name}⟧$(${argNodes.map((a) => termLatex(a).latex).join(", ")})$`;
  return `Assume that ⟦${labelWords(name)}|${name}⟧ holds`;
}

/**
 * A theorem's IR statement: introductions, assumptions and the conclusion, each sentence built by one rule of the
 * IR grammar. Null when the statement cannot be parsed.
 */
export function irStatement(kind: string, binders: string, type: string): IRReading | null {
  if (!["theorem", "lemma", "example"].includes(kind) || !type.trim()) return null;
  const concl = parseTerm(type);
  if (!concl) return null;
  const cx: Ctx = { clean: concl.complete };
  const bs = splitBinders(binders);
  locals = new Set(bs.flatMap((b) => b.names));
  setStatementNames(locals, proofBinders(binders, type));

  const paragraphs: IRParagraph[] = [];
  let lets: string[] = [];
  let lastSuppose: P | null = null;
  const flushLets = () => {
    if (lets.length) {
      paragraphs.push({ text: lets.map((s) => `${s}.`).join(" ") });
      lastSuppose = null;
    }
    lets = [];
  };
  const suppose = (p: P) => {
    // Two simple assumptions in a row share a sentence: "Suppose that −1 < σ and σ < 1."
    if (!lets.length && lastSuppose && lastSuppose.k === "atom" && p.k === "atom" && paragraphs.length) {
      paragraphs[paragraphs.length - 1] = { text: `Suppose that ${lastSuppose.s} and ${p.s}.` };
      lastSuppose = { s: `${lastSuppose.s} and ${p.s}`, c: "", k: "conj" };
      return;
    }
    flushLets();
    paragraphs.push({ text: `Suppose that ${p.s}.` });
    lastSuppose = p;
  };

  // Introductions from the binders: names of one type share a sentence, as in IR's LetMany.
  for (let i = 0; i < bs.length; i++) {
    const b = bs[i];
    if (b.open === "[") {
      const a = assumeClass(b.type, cx);
      if (a) lets.push(a);
      continue;
    }
    if (!b.type) {
      if (b.open === "(" && b.names.length) lets.push(`Let ${listed(b.names.map(vname).map(dollars))} be given`);
      continue;
    }
    if (isTypeLike(b.type)) {
      const names = b.names.map(vname).map(dollars);
      lets.push(names.length > 1 ? `Let ${listed(names)} be types` : `Let ${names[0]} be a type`);
      continue;
    }
    const tree = parseTerm(b.type);
    if (!tree) {
      cx.clean = false;
      continue;
    }
    if (!tree.complete) cx.clean = false;
    if (isProp(tree.tree) || (/^h([A-Z_₀-₉'0-9]|[a-z]+)?/.test(b.names[0] ?? "") && labelProp(tree.tree, { clean: true }))) {
      suppose(prop(tree.tree, cx));
      continue;
    }
    const t = ty(tree.tree, cx);
    const names = b.names.map(vname);
    if (names.length > 1) lets.push(letMany(names, t));
    else if (names.length) lets.push(`Let ${being(names[0], t)}`);
  }

  // The conclusion: leading ∀ become introductions and leading implications assumptions, as IR's selector does.
  let n = concl.tree;
  for (;;) {
    if (n.k === "wrap" && n.l === "(") {
      n = n.e;
      continue;
    }
    if (n.k === "bin" && n.inst) {
      const head = n.l.k === "app" && n.l.f.k === "id" ? n.l.f.v : n.l.k === "id" ? n.l.v : "";
      const a = head ? assumeClassOf(head, n.l.k === "app" ? n.l.args : [], cx) : null;
      if (a) lets.push(a);
      n = n.r;
      continue;
    }
    if (n.k === "bind" && n.q === "∀") {
      const xs = n.vars.map(vname);
      if (n.bound) lets.push(`Let ${bounded(xs, n.bound.op, n.bound.e, cx)}`);
      else if (n.ty && isProp(n.ty)) {
        suppose(prop(n.ty, cx));
      } else if (n.ty) {
        const t = ty(n.ty, cx);
        lets.push(xs.length > 1 ? letMany(xs, t) : `Let ${being(xs[0], t)}`);
      } else lets.push(`Let ${listed(xs.map(dollars))} be given`);
      n = n.body;
      continue;
    }
    if (n.k === "bin" && n.op === "→") {
      suppose(prop(n.l, cx));
      n = n.r;
      continue;
    }
    break;
  }
  flushLets();

  const intro = paragraphs.length > 0;
  const then = (s: string) => (intro ? `Then ${s}` : cap(s));
  const conjuncts = (t: TermNode): TermNode[] => (t.k === "bin" && t.op === "∧" ? [t.l, ...conjuncts(t.r)] : [t]);

  // A choice with a compound property: "There is x ∈ T with the following properties:" and a list.
  if (n.k === "bind" && n.q === "∃" && (n.ty || n.bound) && n.vars.length === 1) {
    const parts = conjuncts(n.body);
    if (parts.length >= 2 && (parts.length >= 3 || parts.some((p) => prop(p, { clean: true }).k !== "atom"))) {
      const x = vname(n.vars[0]);
      const what = n.bound ? bounded([x], n.bound.op, n.bound.e, cx) : some(x, ty(n.ty!, cx));
      paragraphs.push({ text: `${then(`there is ${what}`)} with the following properties:`, items: parts.map((p) => `${prop(p, cx).c}.`) });
      return { paragraphs, clean: cx.clean };
    }
  }
  const parts = conjuncts(n);
  if (parts.length >= 3 || (parts.length === 2 && parts.some((p) => prop(p, { clean: true }).k !== "atom"))) {
    paragraphs.push({ text: `${then("all of the following hold")}:`, items: parts.map((p) => `${prop(p, cx).c}.`) });
    return { paragraphs, clean: cx.clean };
  }
  if (n.k === "bin" && n.op === "↔") {
    const p = prop(n.l, cx);
    const q = prop(n.r, cx);
    if (p.k !== "atom" && q.k !== "atom") {
      paragraphs.push({ text: `${then("the following are equivalent")}:`, items: [`${p.c}.`, `${q.c}.`] });
      return { paragraphs, clean: cx.clean };
    }
  }
  const p = prop(n, cx);
  paragraphs.push({ text: `${intro ? `Then ${p.s}` : p.c}.` });
  return { paragraphs, clean: cx.clean };
}

const RELATIONS = new Set(["=", "≠", "<", "≤", ">", "≥", "∈", "∉", "⊆", "⊂", "⊈", "∣", "≡", "∧", "∨", "↔", "≅", "≃ᵢ"]);
/** Whether a binder's type is a proposition (a hypothesis) rather than a type (data). */
function isProp(n: TermNode): boolean {
  if (n.k === "wrap" && n.l === "(") return isProp(n.e);
  if (n.k === "bin") {
    if (n.op === "→") return isProp(n.r);
    return RELATIONS.has(n.op);
  }
  if (n.k === "un") return n.op === "¬";
  // ∀ᵐ, ∀ᶠ, ∃ᶠ: "for almost every", "eventually", "frequently" are claims too.
  if (n.k === "bind") return n.q !== "∀" || isProp(n.body);
  if (n.k === "id" && (n.v === "True" || n.v === "False")) return true;
  if (n.k === "app" || n.k === "id") return looksLikeProp(termSource(n));
  return false;
}
/** Enough of a node's source for looksLikeProp: its head name. */
function termSource(n: TermNode): string {
  if (n.k === "id") return n.v;
  if (n.k === "app") return termSource(n.f);
  return "";
}

/** The reading as one string for Words: one line per paragraph, bullets as "• " lines. */
export function irText(r: IRReading): string {
  return r.paragraphs.map((p) => [p.text, ...(p.items ?? []).map((i) => `• ${i}`)].join("\n")).join("\n");
}

/**
 * A theorem in words: the word reader's sentence, or, where it has none, the IR statement. `ir` says which.
 * The IR form reads more statements, since it keeps every relation a formula and only the structure in words.
 */
export function readStatement(kind: string, binders: string, type: string): (PlainReading & { ir?: boolean }) | null {
  const plain = plainStatement(kind, binders, type);
  if (plain) return plain;
  const ir = irWords(kind, binders, type);
  return ir ? { ...ir, ir: true } : null;
}

/** The names a text links, ⟦label|Name⟧. */
function linkedNames(text: string): string[] {
  return [...new Set([...text.matchAll(/⟦[^|⟧]*\|([^⟧]*)⟧/g)].map((m) => m[1]))];
}

/**
 * A theorem's IR statement as text for Words, with the names it links, when every formula in it was understood;
 * null otherwise. The same shape as plainStatement's reading, so the two can stand in for each other.
 */
export function irWords(kind: string, binders: string, type: string): { text: string; uses: string[] } | null {
  const r = irStatement(kind, binders, type);
  if (!r?.clean) return null;
  const text = irText(r);
  return { text, uses: linkedNames(text) };
}
