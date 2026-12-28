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
import { table } from "./table";
import {
  CLASSES,
  article,
  SKIP_CLASSES,
  camelWords,
  isTypeLike,
  looksLikeProp,
  parseTerm,
  isDataType,
  proofBinders,
  learnWhole, listBinders, wholeBinders,
  setStatementNames,
  splitBinders,
  termLatex,
  type TermNode,
} from "./latex";
import { plainDefinition, plainStatement, type PlainReading } from "./words";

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

/** The claim under leading ∀ and →: for ∀ W, IsDOT W k, the IsDOT W k. */
function innerClaim(n: TermNode): TermNode {
  for (;;) {
    if (n.k === "bind" && n.q === "∀") n = n.body;
    else if (n.k === "bin" && n.op === "→") n = n.r;
    else if (n.k === "wrap" && n.l === "(") n = n.e;
    else return n;
  }
}

const BOUND_OPS = new Set(["∈", "∉", "⊆", "⊂", "<", "≤", ">", "≥", "≠"]);
/** A ∀ with a bound: written ∀ x ∈ s, P, or as Lean often has it, ∀ x, x ∈ s → P (untyped, one variable). */
function boundedForall(n: TermNode): { vars: string[]; op: string; e: TermNode; body: TermNode } | null {
  if (n.k !== "bind" || n.q !== "∀") return null;
  if (n.bound) return { vars: n.vars, op: n.bound.op, e: n.bound.e, body: n.body };
  if (n.ty || n.vars.length !== 1) return null;
  const b = n.body;
  if (b.k === "bin" && b.op === "→" && b.l.k === "bin" && BOUND_OPS.has(b.l.op) && b.l.l.k === "id" && b.l.l.v === n.vars[0] && !mentionsNode(b.l.r, n.vars[0])) {
    return { vars: n.vars, op: b.l.op, e: b.l.r, body: b.r };
  }
  // ∀ V, U ⊆ V → P, the variable on the right: "for every V ⊇ U".
  const FLIP: Record<string, string> = { "⊆": "⊇", "⊂": "⊃", "≤": "≥", "<": ">", "≥": "≤", ">": "<" };
  if (b.k === "bin" && b.op === "→" && b.l.k === "bin" && FLIP[b.l.op] && b.l.r.k === "id" && b.l.r.v === n.vars[0] && !mentionsNode(b.l.l, n.vars[0])) {
    return { vars: n.vars, op: FLIP[b.l.op], e: b.l.l, body: b.r };
  }
  return null;
}

/** Whether a tree mentions a name. */
function mentionsNode(n: TermNode, x: string): boolean {
  switch (n.k) {
    case "id":
      return n.v === x || n.v.startsWith(`${x}.`);
    case "app":
      return mentionsNode(n.f, x) || n.args.some((a) => mentionsNode(a, x));
    case "bin":
      return mentionsNode(n.l, x) || mentionsNode(n.r, x);
    case "un":
    case "post":
    case "wrap":
      return mentionsNode(n.e, x);
    case "cast":
      return mentionsNode(n.e, x);
    case "bind":
      return !n.vars.includes(x) && (mentionsNode(n.body, x) || (!!n.bound && mentionsNode(n.bound.e, x)) || (!!n.ty && mentionsNode(n.ty, x)));
    case "big":
      return n.v !== x && (mentionsNode(n.body, x) || (!!n.dom && mentionsNode(n.dom.e, x)));
    case "setb":
      return n.v !== x && mentionsNode(n.body, x);
    case "setl":
    case "tuple":
      return n.items.some((a) => mentionsNode(a, x));
    default:
      return false;
  }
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
/** The condition after "with" (IR's condition): bracketed when it is an implication, a quantified claim or a list. */
const condition = (p: P) => (["cond", "quant", "exist", "listed", "post"].includes(p.k) ? paren(p.s) : p.s);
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

const NUMBER_TYPES: Record<string, [string, string, string]> = table({
  ℕ: ["natural number", "natural numbers", "\\mathbb{N}"], Nat: ["natural number", "natural numbers", "\\mathbb{N}"],
  ℤ: ["integer", "integers", "\\mathbb{Z}"], Int: ["integer", "integers", "\\mathbb{Z}"],
  ℚ: ["rational number", "rational numbers", "\\mathbb{Q}"], Rat: ["rational number", "rational numbers", "\\mathbb{Q}"],
  ℝ: ["real number", "real numbers", "\\mathbb{R}"], Real: ["real number", "real numbers", "\\mathbb{R}"],
  ℂ: ["complex number", "complex numbers", "\\mathbb{C}"], Complex: ["complex number", "complex numbers", "\\mathbb{C}"],
  "ℕ+": ["positive natural number", "positive natural numbers", "\\mathbb{N}^{+}"], PNat: ["positive natural number", "positive natural numbers", "\\mathbb{N}^{+}"],
  "ℝ≥0": ["non-negative real number", "non-negative real numbers", "\\mathbb{R}_{\\ge 0}"], NNReal: ["non-negative real number", "non-negative real numbers", "\\mathbb{R}_{\\ge 0}"],
});

const symbolTy = (sg: string, pl: string, tex: string, art = "a"): Ty =>
  ({ sg, pl, compl: "", sym: `$${tex}$`, bind: `\\in ${tex}`, art, ref: `$${tex}$`, has: true });
/** A type in words; as a function's domain or codomain it is named by its symbol (IR's ref), "a function from I to Bool". */
const wordedTy = (sg: string, pl: string, compl: string, sym: string, art = "a"): Ty =>
  ({ sg, pl, compl, sym, bind: "", art, ref: sym, has: false });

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
  // Mˣ: the units of M.
  const units = n.k === "id" && /^(.+)ˣ$/u.exec(n.v);
  if (units || (n.k === "post" && n.op === "ˣ")) {
    const of = units ? math({ k: "id", v: units[1] }, cx) : n.k === "post" ? math(n.e, cx) : "";
    return wordedTy("unit", "units", `of ${of}`, math(n, cx));
  }
  if (n.k === "id") {
    const num = NUMBER_TYPES[n.v];
    if (num) return { ...symbolTy(num[0], num[1], num[2], /^integer/.test(num[0]) ? "an" : "a") };
    if (n.v === "Bool") return wordedTy("Boolean", "Booleans", "", "Bool");
    if (n.v === "Prop") return wordedTy("proposition", "propositions", "", "Prop");
    if (n.v === "Type" || n.v === "Sort") return wordedTy("type", "types", "", "Type");
    if (TYPE_VAR.test(n.v)) {
      const sym = math(n, cx);
      return { sg: "element", pl: "elements", compl: `of ${sym}`, sym, bind: `\\in ${sym.slice(1, -1)}`, art: "an", ref: sym, has: true, isVar: true };
    }
  }
  if (n.k === "app" && n.f.k === "id" && n.args.length === 1) {
    const head = n.f.v.replace(/^.*\./, "");
    const a = n.args[0];
    if (head === "Type" || head === "Sort") return wordedTy("type", "types", "", "Type");
    if (head === "Fin") {
      // Fin (d + 1) is {0, …, d}, Fin 4 is {0, …, 3}, Fin n is {0, …, n − 1}.
      const top = a.k === "num" && /^\d+$/.test(a.v) ? String(Number(a.v) - 1)
        : a.k === "bin" && a.op === "+" && a.r.k === "num" && a.r.v === "1" ? termLatex(a.l).latex
        : a.k === "wrap" && a.e.k === "bin" && a.e.op === "+" && a.e.r.k === "num" && a.e.r.v === "1" ? termLatex(a.e.l).latex
        : termLatex({ k: "bin", op: "-", l: a, r: { k: "num", v: "1" } }).latex;
      const tex = `\\{0, \\dots, ${top}\\}`;
      return symbolTy(`element of $${tex}$`, `elements of $${tex}$`, tex, "an");
    }
    const t = ty(a, cx);
    const sym = math(n, cx);
    const of = `of ${t.pl}${t.compl ? ` ${t.compl}` : ""}`;
    // Finset α: finite subsets of α; Finset (Finset α): finite families of finite subsets of α.
    if (head === "Finset" && t.isVar) return { ...wordedTy("finite subset", "finite subsets", `of ${t.sym}`, sym), ref: `finite subsets of ${t.sym}` };
    if (head === "Finset" && /subsets$/.test(t.pl)) return { ...wordedTy("finite family", "finite families", of, sym), ref: `finite families ${of}` };
    if (head === "Set" && /subsets$/.test(t.pl)) return { ...wordedTy("family", "families", of, sym), ref: `families ${of}` };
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
    const ds = doms.map((d) => ty(d, cx));
    const b = ty(cod, cx);
    // α → Prop is a property, α → β → Prop a relation.
    if (cod.k === "id" && cod.v === "Prop" && doms.length <= 2) {
      const sym = math(n, cx);
      if (ds.length === 1) return { ...wordedTy("property", "properties", `of ${ds[0].pl}${ds[0].compl ? ` ${ds[0].compl}` : ""}`, sym), fun: true };
      const same = ds[0].ref === ds[1].ref;
      return { ...wordedTy("relation", "relations", same ? `on ${ds[0].sym}` : `between ${ds[0].ref} and ${ds[1].ref}`, sym), fun: true };
    }
    // A : ι → Type is a family of sets.
    if (((cod.k === "id" && /^(Type|Sort)\*?$/.test(cod.v)) || (cod.k === "app" && cod.f.k === "id" && /^(Type|Sort)$/.test(cod.f.v))) && ds.length === 1) {
      return { ...wordedTy("family", "families", `of sets indexed by ${ds[0].sym}`, math(n, cx)), fun: true };
    }
    // As on paper, h : 𝒫(α) → ℝ, and f : A × B → C for a function of two arguments. A label has no symbol: words.
    if ([...ds, b].every((x) => /^\$[^$]*\$$/.test(x.sym))) {
      const part = (x: Ty) => (/\\to|\\times|\\implies/.test(x.sym.replace(/\{(?:[^{}]|\{[^{}]*\})*\}/g, "")) ? `(${x.sym.slice(1, -1)})` : x.sym.slice(1, -1));
      const tex = `${ds.map(part).join(" \\times ")} \\to ${b.sym.slice(1, -1)}`;
      return { sg: "function", pl: "functions", compl: `$${tex}$`, sym: `$${tex}$`, bind: `\\colon ${tex}`, art: "a", ref: `$(${tex})$`, has: true, fun: true };
    }
    const refs = ds.map((d) => d.ref);
    const from = refs.length === 1 ? refs[0] : `${refs.slice(0, -1).join(", ")} and ${refs[refs.length - 1]}`;
    const sym = math(n, cx);
    // As a domain or codomain itself, bracketed: "a function from (I → Bool) to Bool".
    return { ...wordedTy("function", "functions", `from ${from} to ${b.ref}`, sym), ref: `$(${sym.slice(1, -1)})$`, fun: true };
  }
  // ∀ B : Type, … as a type: a dependent function, named by its formula.
  if (n.k === "bind" && n.q === "∀") {
    const sym = math(n, cx);
    return { sg: "dependent function", pl: "dependent functions", compl: "", sym, bind: `: ${sym.slice(1, -1)}`, art: "a", ref: sym, has: true };
  }
  if (n.k === "bin" && n.op === "×") {
    const sym = math(n, cx);
    return { ...wordedTy("pair", "pairs", `in ${sym}`, sym), ref: sym };
  }
  if (n.k === "bin" && n.op === "≃") {
    const a = ty(n.l, cx);
    const b = ty(n.r, cx);
    // Both sides by their symbol, as for a function: "a bijection from M to N".
    return wordedTy("bijection", "bijections", `from ${a.ref} to ${b.ref}`, math(n, cx));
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
  return { sg: "element", pl: "elements", compl: `of ${sym}`, sym, bind: `\\in ${sym.slice(1, -1)}`, art: "an", ref: sym, has: true };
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
/** "Let x and y be natural numbers" (IR's LetMany): several names of one type, in words. */
const letMany = (xs: string[], t: Ty) => t.has ? `Let $${xs.join(", ")} ${t.bind}$` : `Let ${listed(xs.map(dollars))} be ${t.pl}${t.compl ? ` ${t.compl}` : ""}`;

/** A bound variable's name in LaTeX. */
const vname = (v: string) => termLatex({ k: "id", v }).latex;
const dollars = (x: string) => `$${x}$`;
const REL_TEX: Record<string, string> = table({ "∈": "\\in", "≥": "\\ge", ">": ">", "<": "<", "≤": "\\le", "⊆": "\\subseteq", "⊇": "\\supseteq", "⊂": "\\subset", "⊃": "\\supset", "∉": "\\notin", "≠": "\\ne" });
/** "x ∈ S", "ε > 0": a bounded variable, as one formula. */
function bounded(xs: string[], op: string, e: TermNode, cx: Ctx): string {
  const t = termLatex(e);
  if (!t.clean) cx.clean = false;
  return `$${xs.join(", ")} ${REL_TEX[op] ?? op} ${t.latex}$`;
}

/** "A \text{ and } B" as its parts, cut only where no bracket is open; one part if any part is unbalanced. */
function splitAnd(tex: string): string[] {
  const parts = tex.split(/\s*\\text\{ and \}\s*/);
  const balanced = (x: string) => {
    let depth = 0;
    for (const ch of x.replace(/\\[{}]/g, "")) {
      if (ch === "{") depth++;
      else if (ch === "}" && --depth < 0) return false;
    }
    return depth === 0 && (x.match(/\\left\b/g)?.length ?? 0) === (x.match(/\\right\b/g)?.length ?? 0);
  };
  return parts.length > 1 && parts.every(balanced) ? parts : [tex];
}

/** The relations whose negation has a symbol of its own. */
const NEGATED: Record<string, string> = table({ "=": "≠", "∈": "∉", "⊆": "⊈", "≤": ">", "<": "≥" });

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
      // p → q → r: "if p and q, then r", not "if p, then if q, then r".
      const hyps: TermNode[] = [n.l];
      let t: TermNode = n.r;
      while (t.k === "bin" && t.op === "→" && hyps.length < 4) {
        hyps.push(t.l);
        t = t.r;
      }
      const ps = hyps.map((h) => prop(h, cx));
      const q = prop(t, cx);
      if (ps.length > 1 && ps.every((p) => p.k === "atom")) return worded("if", `${listed(ps.map((p) => p.s))}, then ${q.s}`, "cond");
      const p = ps[0];
      const rest = ps.length > 1 ? prop(n.r, cx) : q;
      return worded("if", `${left(p)}, then ${rest.s}`, "cond");
    }
  }
  if (n.k === "un" && n.op === "¬") {
    const e = n.e.k === "wrap" && n.e.l === "(" ? n.e.e : n.e;
    if (e.k === "bin" && NEGATED[e.op]) return atom(math({ ...e, op: NEGATED[e.op] }, cx));
    const p = prop(e, cx);
    // A predicate: "$A$ and $B$ are not ⟦disjoint⟧", "$G$ does not have …".
    const pred = /^((?:\$[^$]+\$)(?: and \$[^$]+\$)?) (is|are|has|have) (?!not )/.exec(p.s);
    if (p.k === "atom" && pred && !/ (?:and|or|if) /.test(p.s.slice(pred[0].length))) {
      const verb = pred[2] === "has" ? "does not have" : pred[2] === "have" ? "do not have" : `${pred[2]} not`;
      return atom(`${pred[1]} ${verb} ${p.s.slice(pred[0].length)}`);
    }
    // "$Q$ ⟦has unit witness⟧" denied: "$Q$ does not ⟦have unit witness⟧".
    const verb = /^(\$[^$]+\$) ⟦(has|admits|contains|satisfies|covers|avoids|extends|accepts|computes|decides)\b([^|]*)\|([^⟧]*)⟧(.*)$/.exec(p.s);
    if (p.k === "atom" && verb) {
      const bareVerb = verb[2] === "has" ? "have" : verb[2] === "satisfies" ? "satisfy" : verb[2].replace(/s$/, "");
      return atom(`${verb[1]} does not ⟦${bareVerb}${verb[3]}|${verb[4]}⟧${verb[5]}`);
    }
    // "⟦Trivial for⟧ holds for …" denied: "… does not hold for …".
    const holds = /^(⟦[^⟧]*⟧) holds( for .*)?$/.exec(p.s);
    if (p.k === "atom" && holds && !/ if | such that /.test(p.s)) return atom(`${holds[1]} does not hold${holds[2] ?? ""}`);
    return worded("it is not the case that", denial(p), "quant");
  }
  if (n.k === "bind" && n.q === "∀") {
    // ∀ B, B ⊆ A → P is "for every B ⊆ A, P"; and ∀ in a row share one phrase:
    // "for every A ∈ D and every B ⊆ A, B ∈ D".
    const chain: { xs: string[]; op: string; e: TermNode }[] = [];
    let t: TermNode = n;
    for (let b = boundedForall(t); b; b = boundedForall(t)) {
      chain.push({ xs: b.vars.map(vname), op: b.op, e: b.e });
      t = b.body;
    }
    if (chain.length >= 2 || (chain.length === 1 && !n.bound)) {
      const ranges = chain.map((c) => bounded(c.xs, c.op, c.e, cx));
      // "for every V ⊇ U that is intersecting, V ⊆ U": a condition on the last variable alone joins its range.
      const last = chain[chain.length - 1];
      if (last.xs.length === 1 && t.k === "bin" && t.op === "→") {
        const h = prop(t.l, cx);
        const who = new RegExp(`^\\$${last.xs[0].replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")}\\$ (is|has|lies|belongs) `);
        if (h.k === "atom" && who.test(h.s) && !/ and | or /.test(h.s.replace(who, ""))) {
          ranges[ranges.length - 1] += ` that ${h.s.replace(who, "$1 ")}`;
          t = t.r;
        }
      }
      const p = prop(t, cx);
      if (chain.length === 1 && p.k === "atom" && (chain[0].op === "∈" || chain[0].op === "<")) return { s: `${p.s} for every ${ranges[0]}`, c: `${p.c} for every ${ranges[0]}`, k: "post" };
      return worded("for every", `${ranges.join(" and every ")}, ${p.s}`, "quant");
    }
  }
  // ∃ (h : P), Q: a proof does not exist the way a number does; it says P and Q.
  if (n.k === "bind" && n.q === "∃" && n.ty && n.vars.length === 1 && /^h/.test(n.vars[0]) && (isProp(n.ty) || labelProp(n.ty, { clean: true }))) {
    return prop({ k: "bin", op: "∧", l: n.ty, r: n.body }, cx);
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
        // IR's ForallMany: "for all real numbers x and y, P".
        if (xs.length > 1 && t.has) return worded("for all", `${group(xs, t)}, ${p.s}`, "quant");
        if (xs.length > 1) return worded("for all", `${t.pl} ${listed(xs.map(dollars))}${t.compl ? ` ${t.compl}` : ""}, ${p.s}`, "quant");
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
        if (t.ty && t.vars.length === 1 && /^h/.test(t.vars[0]) && (isProp(t.ty) || labelProp(t.ty, { clean: true }))) {
          t = { k: "bin", op: "∧", l: t.ty, r: t.body };
          break;
        }
        const ys = t.vars.map(vname);
        if (t.bound) items.push(bounded(ys, t.bound.op, t.bound.e, cx));
        else if (t.ty) {
          const ty1 = ty(t.ty, cx);
          items.push(ys.length > 1 ? group(ys, ty1) : some(ys[0], ty1));
        } else items.push(listed(ys.map(dollars)));
        t = t.body;
      }
      const body = prop(t, cx);
      return worded(items.length > 1 || /, /.test(items[0].split(" ")[0]) ? "there are" : "there is", `${listed(items)} such that ${body.s}`, existsKind(body.k));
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
  // "$A \text{ and } B \text{ are disjoint}$" is prose around two formulas: "$A$ and $B$ are disjoint".
  return atom(
    math(n, cx).replace(/^\$(.*?)\s*\\text\{\s*((?:is|are|has|does) [^{}$]*)\}\$$/, (_, a: string, w: string) =>
      `${splitAnd(a).map((x) => `$${x}$`).join(" and ")} ${w.trim()}`,
    ),
  );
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
  const receiver = dot > 0 && (locals.has(head.v.slice(0, dot)) || (n.k === "id" && /^\p{L}[₀-₉']*$/u.test(head.v.slice(0, dot))));
  if (receiver) args = [{ k: "id", v: head.v.slice(0, dot) }, ...args];
  const w = labelWords(head.v);
  const l = `⟦${w}|${head.v}⟧`;
  if (!args.length) return atom(`${l} holds`);
  if (args.length === 1 && /^(can|are) /.test(w)) return atom(`${math(args[0], cx)} ${l}`);
  return atom(predicatePhrase(head.v, args.map((a) => math(a, cx)), receiver));
}


/**
 * Types and the instances about them that follow, in one sentence (IR's LetFinType, LetFinTypeTwo, LetTypeThat,
 * LetFinTypeThat, LetFinTypeDecEq): "Let I and J be finite types.", "Let K be a finite type with decidable
 * equality.", "Let F be a type that is a field." The instances it says are marked consumed.
 */
function letTypes(bs: ReturnType<typeof splitBinders>, i: number, consumed: Set<number>, cx: Ctx): string {
  const names = bs[i].names;
  const fin = new Set<string>();
  const that = new Map<string, string[]>();
  // The instances right after the types (other types may sit between: {I J : Type*} [Fintype I] [Fintype J]).
  for (let j = i + 1; j < bs.length && (bs[j].open === "[" || isTypeLike(bs[j].type)); j++) {
    const m = /^([\w.]+)\s+([\p{L}_][\p{L}\p{N}_'₀-₉]*)$/u.exec(bs[j].type.trim());
    if (bs[j].open !== "[" || !m || !names.includes(m[2])) continue;
    const cls = m[1].replace(/^.*\./, "");
    if (cls === "Fintype" || cls === "Finite") fin.add(m[2]);
    else if (SKIP_CLASSES.test(cls)) {
      consumed.add(j);
      continue;
    } else {
      const said = assumeClassOf(m[1], [{ k: "id", v: m[2] }], cx);
      const what = said && /^Assume that \$[^$]*\$ is (.*)$/.exec(said)?.[1];
      if (!what) continue;
      that.set(m[2], [...(that.get(m[2]) ?? []), what]);
    }
    consumed.add(j);
  }
  const xs = names.map(vname).map(dollars);
  // "a finite nonempty set", "a field", "a finite field": Lean's types are the sets of ordinary mathematics,
  // and equality being decidable is about computation, never part of a theorem's content.
  const one = (n: string): { adj: string[]; noun: string; rest: string } => {
    const w = that.get(n) ?? [];
    const nouns = w.filter((x) => /^an? /.test(x));
    const after = w.filter((x) => /^(?:with|without|of|where|carrying|such)\b/.test(x) || /[$⟦]/.test(x));
    const adj = w.filter((x) => !nouns.includes(x) && !after.includes(x));
    const noun = nouns.length ? nouns[0].replace(/^an? /, "") : "set";
    const also = nouns.slice(1);
    const rest = [after.length ? listed(after) : "", also.length ? `that is also ${listed(also)}` : ""].filter(Boolean).join(" ");
    return { adj: [...(fin.has(n) ? ["finite"] : []), ...adj], noun, rest };
  };
  const single = (k: ReturnType<typeof one>) => {
    const phrase = [...k.adj, k.noun].join(" ");
    return `${articled(phrase)}${k.rest ? ` ${k.rest}` : ""}`;
  };
  const kinds = names.map(one);
  if (names.length === 1) return `Let ${xs[0]} be ${single(kinds[0])}`;
  // Several types: one sentence when they are alike, otherwise one each.
  if (kinds.every((k) => single(k) === single(kinds[0]))) {
    const k = kinds[0];
    return `Let ${listed(xs)} be ${[...k.adj, pluralWords(k.noun)].join(" ")}${k.rest ? ` ${k.rest}` : ""}`;
  }
  return names.map((_, k) => `Let ${xs[k]} be ${single(kinds[k])}`).join(". ");
}

/** A class instance written in a binder: "Assume that G is a group." */
function assumeClass(type: string, cx: Ctx): string | null {
  const m = /^([\w.]+)\s*(.*)$/.exec(type.trim());
  if (!m) return null;
  const args = m[2] ? parseTerm(`f ${m[2]}`) : null;
  if (args && !args.complete) cx.clean = false;
  return assumeClassOf(m[1], args?.tree.k === "app" ? args.tree.args : [], cx);
}

/** [∀ W : T, Fintype (P W)]: "Assume that P(W) is finite for every W ∈ T." */
function assumeForEvery(type: string, cx: Ctx): string | null {
  const t = parseTerm(type);
  if (!t?.complete || t.tree.k !== "bind" || t.tree.q !== "∀") return null;
  const n = t.tree;
  const body = n.body;
  const head = body.k === "app" && body.f.k === "id" ? body.f.v : body.k === "id" ? body.v : "";
  const a = head ? assumeClassOf(head, body.k === "app" ? body.args : [], cx) : null;
  if (!a) return null;
  const xs = n.vars.map(vname);
  const range = n.bound ? bounded(xs, n.bound.op, n.bound.e, cx) : n.ty ? bare(xs[0], ty(n.ty, cx)) : listed(xs.map(dollars));
  return `${a} for every ${range}`;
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
  // Module K V, Algebra R A, MulAction G X: the last is the structure, over (or acted on by) the first.
  const OVER: Record<string, string> = { Module: "module over", Algebra: "algebra over", NormedSpace: "normed space over", InnerProductSpace: "inner product space over",
    MulAction: "set acted on by", AddAction: "set acted on by", DistribMulAction: "module acted on by", VectorSpace: "vector space over", FiniteDimensional: "finite-dimensional over" };
  const over = OVER[cls];
  if (over && argNodes.length === 2) {
    const [k, v] = argNodes.map((a) => math(a, cx));
    const noun = !/^finite-dimensional/.test(over);
    const w = over.replace(/ (?:over|acted on by)$/, "");
    return `Assume that ${v} is ${noun ? `${article(w)} ` : ""}⟦${w}|${name}⟧ ${over.slice(w.length + 1)} ${k}`;
  }
  if (argNodes.length > 1) return `Assume that ⟦${labelWords(name)}|${name}⟧$(${argNodes.map((a) => termLatex(a).latex).join(", ")})$`;
  return `Assume that ⟦${labelWords(name)}|${name}⟧ holds`;
}

/** One comparison written as a formula, "a ≤ b" or "a < b", as its two sides and the relation between them. */
function comparison(p: P): { l: string; op: string; r: string } | null {
  const tex = /^\$([^$]*)\$$/.exec(p.s)?.[1];
  if (!tex || /[=>]|\\(?:ge|ne|neq|text|in|notin|subseteq|subset|lor|land|implies|mid|exists|forall)(?![a-z])/.test(tex)) return null;
  const parts = tex.split(/ (\\le|<) /);
  return parts.length === 3 ? { l: parts[0], op: parts[1], r: parts[2] } : null;
}

/** "0 ≤ p" and "p ≤ 1/2" as one chain; "0 < a", "0 < b" as "a, b > 0". The same facts, as a paper writes them. */
function joinRelations(ps: P[]): P[] {
  const out: P[] = [];
  const symbol = /^(?:[A-Za-z]|\\[a-zA-Z]+)(?:_\{[^{}]*\}|'+)?$/;
  for (let i = 0; i < ps.length; i++) {
    const a = comparison(ps[i]);
    const b = i + 1 < ps.length ? comparison(ps[i + 1]) : null;
    if (a && b && a.r === b.l && symbol.test(a.r)) {
      out.push(atom(`$${a.l} ${a.op} ${a.r} ${b.op} ${b.r}$`));
      i++;
      continue;
    }
    if (a && a.l === "0" && symbol.test(a.r)) {
      const xs = [a.r];
      while (i + 1 < ps.length) {
        const m = comparison(ps[i + 1]);
        const after = i + 2 < ps.length ? comparison(ps[i + 2]) : null;
        if (!m || m.l !== "0" || m.op !== a.op || !symbol.test(m.r) || after?.l === m.r) break;
        xs.push(m.r);
        i++;
      }
      if (xs.length > 1) {
        out.push(atom(`$${xs.join(", ")} ${a.op === "<" ? ">" : "\\ge"} 0$`));
        continue;
      }
    }
    out.push(ps[i]);
  }
  return out;
}

/** Assumptions in a row: simple ones share a sentence ("Suppose that A, B and C."); a compound one has its own. */
function supposed(ps: P[]): string {
  const sentences: string[] = [];
  let run: string[] = [];
  const flush = () => {
    if (run.length) sentences.push(`Suppose that ${listed(run)}.`);
    run = [];
  };
  for (const p of joinRelations(ps)) {
    const plain = p.k === "atom" && p.s.length < 160 && !/ (?:and|or|if) |, /.test(p.s.replace(/\$[^$]*\$/g, "x"));
    if (plain) run.push(p.s);
    else {
      flush();
      sentences.push(`Suppose that ${p.s}.`);
    }
    if (run.length === 4) flush();
  }
  flush();
  return sentences.join(" ");
}

/**
 * A theorem's IR statement: introductions, assumptions and the conclusion, each sentence built by one rule of the
 * IR grammar. Null when the statement cannot be parsed.
 */
/**
 * The sentences that introduce a declaration's binders, as IR writes them: "Let n ∈ ℕ.", "Let G be a group.",
 * "Suppose that 0 < n." Shared by statements and definitions.
 */
/** M.IsHermitian, Set.Nonempty, IsCompact: names that Lean gives to claims about an object. */
const CLAIM_HEAD = /(?:^|\.)(?:(?:Is|Has|Are)(?=[A-Z])\w*|Nonempty|Finite|Infinite|Countable|Injective|Surjective|Bijective|Disjoint|Pairwise|PairwiseDisjoint|Monotone|Antitone|StrictMono|StrictAnti|Continuous|Measurable|Coprime|Prime|Even|Odd|Nodup|Connected|Reachable|Adj|Dvd|Involutive|Independent|LinearIndependent|LinearIndepOn)$/;
/** hp : memSubspace F V p U. Types are UpperCamel in Lean 4, so a lower-case name applied to arguments is a claim. */
const lowerClaim = (n: TermNode) => n.k === "app" && n.args.length > 0 && /^\p{Ll}[\p{L}\p{N}_']+$/u.test(termSource(n).replace(/^.*\./, ""));
function introductions(bs: ReturnType<typeof splitBinders>, cx: Ctx, lenient = false) {
  const paragraphs: IRParagraph[] = [];
  const lets: string[] = [];
  const pending: P[] = [];
  const flushSupposed = () => {
    if (pending.length) paragraphs.push({ text: supposed(pending) });
    pending.length = 0;
  };
  const flushLets = () => {
    flushSupposed();
    if (lets.length) paragraphs.push({ text: lets.map((s) => `${s}.`).join(" ") });
    lets.length = 0;
  };
  const suppose = (p: P) => {
    if (lets.length) flushLets();
    if (/^the hypothes[ie]s /.test(p.s)) {
      flushSupposed();
      paragraphs.push({ text: `Assume ${p.s}.` });
      return;
    }
    pending.push(p);
  };
  // The last introduction, so that a hypothesis about it can join it (IR's LetTyWith): "Let n ∈ ℕ with n ≤ d."
  let lastLet: { at: number; names: string[]; t: Ty } | null = null;
  const letWith = (tree: TermNode): boolean => {
    // Only for a number (a type with a symbol) and one relation about it, as IR's selector chooses.
    if (!lastLet || lastLet.at !== lets.length - 1 || !lastLet.t.has) return false;
    const x = lastLet.names[lastLet.names.length - 1];
    if (!mentionsNode(tree, x) || !(tree.k === "bin" && RELATIONS.has(tree.op) && !["∧", "∨", "↔"].includes(tree.op))) return false;
    // A relation to another variable (n ≤ d) joins; a bound by a constant (0 ≤ ε) stays an assumption, as in IR.
    if (![...locals].some((y) => y !== x && mentionsNode(tree, y))) return false;
    const p = prop(tree, cx);
    const xs = lastLet.names.map(vname);
    const head = xs.length > 2 ? `${letMany(xs.slice(0, -1), lastLet.t)}. ` : xs.length === 2 ? `Let ${being(xs[0], lastLet.t)}. ` : "";
    lets[lastLet.at] = `${head}Let ${being(xs[xs.length - 1], lastLet.t)} with ${condition(p)}`;
    lastLet = null;
    return true;
  };

  // Introductions from the binders: names of one type share a sentence, as in IR's LetMany.
  const proofs = new Set<string>();
  const consumed = new Set<number>();
  for (let i = 0; i < bs.length; i++) {
    const b = bs[i];
    if (consumed.has(i)) continue;
    if (b.open === "[") {
      const a = /^\s*∀/.test(b.type) ? assumeForEvery(b.type, cx) : assumeClass(b.type, cx);
      if (a) lets.push(a);
      continue;
    }
    if (!b.type) {
      if (b.open === "(" && b.names.length) lets.push(`Let ${listed(b.names.map(vname).map(dollars))} be given`);
      continue;
    }
    if (isTypeLike(b.type)) {
      lets.push(letTypes(bs, i, consumed, cx));
      continue;
    }
    const tree = parseTerm(b.type);
    // A definition's argument whose type cannot be read is still named, with a pointer to the code.
    if (lenient && (!tree || !tree.complete || !termLatex(tree.tree).clean)) {
      const xs = listed(b.names.map(vname).map(dollars));
      if (/^h/.test(b.names[0] ?? "")) {
        suppose(atom(`the ${b.names.length > 1 ? "hypotheses" : "hypothesis"} ${xs} given in the Lean code`));
        for (const x of b.names) proofs.add(x);
      } else if (b.names.length) lets.push(`Let ${xs} be ${b.names.length > 1 ? "of the types" : "of the type"} given in the Lean code`);
      continue;
    }
    if (!tree) {
      cx.clean = false;
      continue;
    }
    if (!tree.complete) cx.clean = false;
    if (isProp(tree.tree) || (!isDataType(b.type) && /^h([A-Z_₀-₉'0-9]|[a-z]+)?/.test(b.names[0] ?? "") && (labelProp(innerClaim(tree.tree), { clean: true }) || CLAIM_HEAD.test(termSource(innerClaim(tree.tree))) || lowerClaim(innerClaim(tree.tree))))) {
      if (!letWith(tree.tree)) suppose(prop(tree.tree, cx));
      for (const x of b.names) proofs.add(x);
      continue;
    }
    // w : (e : E) → Fin (q e) → V: "Let w(e) : {0, …, q(e) − 1} → V for each e ∈ E."
    const each: { x: string; t: TermNode }[] = [];
    let member: TermNode = tree.tree;
    for (;;) {
      const l: TermNode | null = member.k === "bin" && member.op === "→" ? (member.l.k === "wrap" && member.l.l === "(" ? member.l.e : member.l) : null;
      if (!l || l.k !== "cast" || l.e.k !== "id" || member.k !== "bin") break;
      each.push({ x: l.e.v, t: l.ty });
      member = member.r;
    }
    if (each.length) {
      const at = each.map((e) => vname(e.x)).join(", ");
      const of = b.names.map((x) => `${vname(x)}(${at})`);
      const t = ty(member, cx);
      const said = of.length > 1 ? letMany(of, t) : `Let ${being(of[0], t)}`;
      lets.push(`${said} for each ${listed(each.map((e) => `$${vname(e.x)} ${ty(e.t, cx).bind || `\\in ${termLatex(e.t).latex}`}$`))}`);
      continue;
    }
    const t = ty(tree.tree, cx);
    const names = b.names.map(vname);
    if (names.length > 1) lets.push(letMany(names, t));
    else if (names.length) lets.push(`Let ${being(names[0], t)}`);
    if (names.length) lastLet = { at: lets.length - 1, names: b.names, t };
  }

  return { paragraphs, lets, suppose, flushLets, proofs };
}

export function irStatement(kind: string, binders: string, type: string, variables: string[] = []): IRReading | null {
  if (!["theorem", "lemma", "example"].includes(kind) || !type.trim()) return null;
  // The section's variables the statement uses come first, as Lean includes them in the theorem.
  const context = usedVariables(variables, binders, type);
  if (context) binders = `${context} ${binders}`;
  const bs = splitBinders(binders);
  locals = new Set(bs.flatMap((b) => b.names));
  // Before anything is parsed: a proof passed as an argument (positivePart ell hP) is not shown.
  const inner = [...type.matchAll(/∃\s+\(?(h[\p{L}\p{N}_'₀-₉]*)\s*:/gu)].map((m) => m[1]);
  setStatementNames(locals, new Set([...proofBinders(binders, type), ...inner]), listBinders(bs), wholeBinders(bs));
  const concl = parseTerm(type);
  if (!concl) return null;
  learnWhole(concl.tree);
  const cx: Ctx = { clean: concl.complete };

  const I = introductions(bs, cx);
  const { paragraphs, suppose, flushLets } = I;
  const lets = I.lets;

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
    // let x := e; P: "Let x = e. Then P."
    if (n.k === "app" && n.f.k === "id" && n.f.v === "let:" && n.args.length === 3 && n.args[0].k === "id") {
      lets.push(`Let $${vname(n.args[0].v)} = ${math(n.args[1], cx).slice(1, -1)}$`);
      n = n.args[2];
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
  // An equivalence as the conclusion: IR's "The following are equivalent:" and its two sides.
  if (n.k === "bin" && n.op === "↔") {
    const p = prop(n.l, cx);
    const q = prop(n.r, cx);
    if (p.k === "atom" && q.k === "atom" && p.s.length + q.s.length < 200) {
      paragraphs.push({ text: `${intro ? `Then ${p.s}` : p.c} if and only if ${q.s}.` });
      return { paragraphs, clean: cx.clean };
    }
    paragraphs.push({ text: `${then("the following are equivalent")}:`, items: [`${p.c}.`, `${q.c}.`] });
    return { paragraphs, clean: cx.clean };
  }
  const p = prop(n, cx);
  paragraphs.push({ text: `${intro ? `Then ${p.s}` : p.c}.` });
  return { paragraphs, clean: cx.clean };
}


/** Words that describe (no article): "$l$ is sorted", against nouns: "$D$ is a downset". */
const ADJECTIVES = new Set(("prime closed open sorted monotone antitone injective surjective bijective finite infinite empty nonempty " +
  "connected acyclic valid good bad balanced regular simple linear free trivial nontrivial independent consistent sound complete " +
  "satisfiable unsatisfiable true false symmetric antisymmetric transitive reflexive irreflexive total positive negative nonnegative " +
  "intersecting increasing decreasing nonincreasing nondecreasing separating dominating converging vanishing nonvanishing " +
  "terminating halting accepting rejecting spanning contracting expanding commuting alternating distinguishing shattering " +
  "minimal maximal perfect proper tight normal even odd square bounded dense compact stable unique legal feasible infeasible optimal " +
  "admissible invariant periodic equal distinct disjoint separable decidable computable sparse full monic irreducible reducible " +
  "unsat sat greedy nonconst const unsatisfiable preconnected squarefree coprime integral rational real exact faithful flat smooth convex concave measurable continuous differentiable " +
  "summable integrable nilpotent solvable cyclic abelian commutative noetherian artinian reduced local global uniform universal " +
  "canonical primitive principal admissible redundant critical generic special zero nonzero one constant uniformly boolean " +
  "trivializable orientable bipartite planar hamiltonian eulerian ergodic").split(" "));
const ADJ_ENDINGS = /(?:ic|ive|ed|able|ible|ous|ent|ant|al|ary|less|free|like|wise|ar|ory|ile|ate|ful|ish|en|ing)$/;
const adjective = (phrase: string) => {
  const last = phrase.split(" ").pop() ?? "";
  return ADJECTIVES.has(last) || (ADJ_ENDINGS.test(last) && !/(?:ing|ment|ant)$/.test(last) && !/^(?:set|element|map|graph|tree|path|cycle|clause|literal|formula|word|string|program|circuit|witness|certificate|cover|chain|matching|coloring|colouring|partition|code|tensor|polynomial|matrix|vector|function|relation|operation|family|sequence|system|interval|point|line|plane|block)$/.test(last));
};
const articled = (phrase: string) => `${/^[aeiou]/i.test(phrase) && !/^(?:uni|una|uti|ura|usu|one|eu|use)/i.test(phrase) ? "an" : "a"} ${phrase}`;

/**
 * What a predicate says about its arguments, from its name, as a mathematician writes a definition:
 * IsDownset D is "$D$ is a downset", IsDictator Φ f "$f$ is a dictator for $\Phi$" (Lean puts the subject
 * last, so that IsDictator Φ is a property of f), HasPeriod f r "$f$ has period $r$", Sorted l "$l$ is sorted".
 */
function predicatePhrase(name: string, xs: string[], receiverFirst = false): string {
  const words = labelWords(name);
  const link = (w: string) => `⟦${w}|${name}⟧`;
  // "in C minus", "under budget": a place, with no article.
  const noArticle = (w: string) => adjective(w) || /^(?:in|on|at|of|under|over|above|below|within|inside|outside|near|between|among) /.test(w);
  const is = /^is (.+)$/.exec(words);
  if (is && xs.length) {
    const rest = is[1];
    const what = noArticle(rest) ? link(rest) : `${articled(rest).replace(/ .*/, "")} ${link(rest)}`;
    // Whose property it is: the receiver of dot notation (D.IsExposedFaceOf C), the first in English order when
    // the name ends in a preposition (IsExposedFaceOf D C: D is a face of C), else the last, as Lean writes
    // properties (IsDictator Φ f: IsDictator Φ is a property of f).
    const prep = / (?:of|on|in|for|to|with|over|under|from|at|by)$/.test(rest);
    const first = receiverFirst || prep;
    const subject = first ? xs[0] : xs[xs.length - 1];
    // A literal number is a parameter, never the subject: IsDOT F W 2 is not "2 is a DOT".
    if (/^\$[\d.]+\$$/.test(subject)) return `${link(cap(words))} holds for ${listed(xs)}`;
    const others = first ? xs.slice(1) : xs.slice(0, -1);
    return `${subject} is ${what}${others.length ? `${prep ? " " : " for "}${listed(others)}` : ""}`;
  }
  // BorderRankAtMost A r: A has border rank at most r.
  const bound = /^(.+) (at most|at least)$/.exec(words);
  if (bound && xs.length === 2) return `${xs[0]} has ${link(words)} ${xs[1]}`;
  const has = /^(has|admits|contains|satisfies|covers|divides|separates|avoids|hits|dominates|refines|extends|realizes|witnesses|implies|precedes|accepts|computes|decides)\b(.*)$/.exec(words);
  // HasDegreeOne K V f (Lean 4): f has degree one, K and V its parameters. has_period f r (Lean 3): f has period r.
  const last = name.replace(/^.*\./, "");
  if (has && xs.length && /^Has[A-Z]/.test(last) && !receiverFirst && xs.length > 1) return `${xs[xs.length - 1]} ${link(words)} for ${listed(xs.slice(0, -1))}`;
  if (has && xs.length) return `${xs[0]} ${link(words)}${xs.length > 1 ? ` ${listed(xs.slice(1))}` : ""}`;
  if (xs.length === 1) return `${xs[0]} is ${noArticle(words) ? link(words) : `${articled(words).replace(/ .*/, "")} ${link(words)}`}`;
  if (!xs.length) return `${link(cap(words))} holds`;
  if (xs.length === 2 && adjective(words)) return `${xs[0]} and ${xs[1]} are ${link(words)}`;
  return `${link(cap(words))} holds for ${listed(xs)}`;
}

/** Whether a definition is written for dot notation: Ns.f whose first argument's type is Ns (FiniteCone.IsExposedFaceOf (D : FiniteCone K)). */
function receiverFirst(name: string, bs: ReturnType<typeof splitBinders>, proofs: Set<string>): boolean {
  const ns = name.split(".").slice(-2, -1)[0];
  const first = bs.find((b) => b.open === "(" && b.type && !isTypeLike(b.type) && !b.names.every((x) => proofs.has(x)));
  return !!ns && !!first && first.type.trim().split(/\s+/)[0].replace(/^.*\./, "") === ns;
}

/** The arguments a definition is applied to: its explicit binders that are data, not proofs, types or instances. */
function callArgs(bs: ReturnType<typeof splitBinders>, proofs: Set<string>, types = false): string[] {
  return bs.filter((b) => b.open === "(" && (types || !(b.type && isTypeLike(b.type)))).flatMap((b) => b.names).filter((x) => !proofs.has(x) && x !== "_");
}

/**
 * A definition read the IR way: its arguments introduced as a theorem's are ("Let $D$ be a finite set of …"),
 * then one defining sentence. A property: "$D$ is a downset if for every $A \in D$ …". A value: "Define
 * $\mathrm{totalWeight}(g, h) = g^{2} + h$." Null when the definition is not a def or abbrev.
 */
export function irDefinition(kind: string, name: string, binders: string, type: string, body: string, variables: string[] = []): IRReading | null {
  if (kind !== "def" && kind !== "abbrev") return null;
  const value = body.replace(/^\s*:=\s*/, "").trim();
  const context = usedVariables(variables, binders, `${type} ${value}`);
  if (context) binders = `${context} ${binders}`;
  const cx: Ctx = { clean: true };
  const bs = splitBinders(binders);
  locals = new Set(bs.flatMap((b) => b.names));
  setStatementNames(locals, proofBinders(binders, type), listBinders(bs), wholeBinders(bs));
  const I = introductions(bs, cx, true);
  const short = name.replace(/^.*\./, "");
  // In a formula the call is written as statements write it, formalOmega(F), with the types it names.
  const args = callArgs(bs, I.proofs).map(vname);
  const written = callArgs(bs, I.proofs, true).map(vname);
  const shape = !value ? "none" : /^by\b/.test(value) ? "tactics" : /\bmatch\b|^\|/m.test(value) || /\n\s*\|/.test(value) ? "cases" : /^(?:where\b|\{|⟨|__\s*:=)|^[a-zA-Z_][\w']*(?:\s+[\w'_]+)*\s*:=/.test(value) ? "fields" : "term";
  const typeTree = type.trim() ? parseTerm(type) : null;
  const isPropType = /^\s*Prop\s*$/.test(type);
  const tree = shape === "term" ? parseTerm(value) : null;
  // fun x y => …: the function's own arguments, written in the call.
  const lam: string[] = [];
  let t = tree?.tree;
  while (t && t.k === "bind" && t.q === "λ") {
    lam.push(...t.vars.map((v) => (v === "_" ? "\\cdot" : vname(v))));
    t = t.body;
  }
  const call = (() => {
    const head = vname(short);
    const all = [...written, ...lam];
    return all.length ? `${head}(${all.join(", ")})` : head;
  })();
  const propBody = !!t && (isPropType || (!type.trim() && isProp(t)) || (lam.length > 0 && /→\s*Prop\s*$/.test(type)));
  I.flushLets();
  const { paragraphs } = I;
  if (tree && t && tree.complete) {
    if (propBody) {
      const subject = predicatePhrase(name, [...args, ...lam].map(dollars), receiverFirst(name, bs, I.proofs));
      const conjuncts = (x: TermNode): TermNode[] => (x.k === "bin" && x.op === "∧" ? [...conjuncts(x.l), ...conjuncts(x.r)] : x.k === "wrap" && x.l === "(" ? conjuncts(x.e) : [x]);
      const parts = conjuncts(t);
      if (parts.length >= 3 || (parts.length === 2 && parts.some((q) => prop(q, { clean: true }).k !== "atom"))) {
        paragraphs.push({ text: `${cap(subject)} if all of the following hold:`, items: parts.map((q) => `${prop(q, cx).c}.`) });
      } else {
        paragraphs.push({ text: `${cap(subject)} if ${prop(t, cx).s}.` });
      }
      return { paragraphs, clean: cx.clean };
    }
    paragraphs.push({ text: `Define $${call} = ${math(t, cx).slice(1, -1)}$.` });
    return { paragraphs, clean: cx.clean };
  }
  // No formula to show (cases, a record, tactics, or a value not read): what it is, from its type, and that
  // the formula itself is in the Lean code.
  const how = shape === "cases" ? ", defined by cases" : shape === "fields" ? ", given field by field" : shape === "tactics" ? ", constructed by tactics"
    : shape === "term" ? "; its formula is in the Lean code" : "";
  if (isPropType || (typeTree?.complete && /→\s*Prop\s*$/.test(type))) {
    paragraphs.push({ text: `This defines when ${predicatePhrase(name, args.map(dollars), receiverFirst(name, bs, I.proofs))}${how}.` });
    return { paragraphs, clean: cx.clean };
  }
  if (!type.trim() && shape !== "none") {
    paragraphs.push({ text: `This defines $${call}$${how}.` });
    return { paragraphs, clean: cx.clean };
  }
  if (!typeTree?.complete) {
    paragraphs.push({ text: `This defines $${call}$; its type and value are in the Lean code.` });
    return { paragraphs, clean: cx.clean };
  }
  const ty1 = ty(typeTree.tree, cx);
  paragraphs.push({ text: `This defines ${some(call, ty1)}${how}.` });
  return { paragraphs, clean: cx.clean };
}

/** The definition's reading for pages and cards: the IR reading when it is clean, else the word reader's. */
export function readDefinition(kind: string, name: string, binders: string, type: string, body: string, variables: string[] = []): (PlainReading & { ir?: boolean }) | null {
  const r = irDefinition(kind, name, binders, type, body, variables);
  if (r?.clean) {
    const text = irText(r);
    return { text, uses: linkedNames(text), ir: true };
  }
  return plainDefinition(kind, name, binders, type, body);
}

const RELATIONS = new Set(["=", "≠", "<", "≤", ">", "≥", "∈", "∉", "⊆", "⊂", "⊈", "∣", "≡", "∧", "∨", "↔", "≅", "≃ᵢ"]);
const CLOSE: Record<string, string> = table({ "(": ")", "{": "}", "[": "]", "⦃": "⦄" });
const mentions = (text: string, name: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}_.'₀-₉])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_'₀-₉])`, "u").test(text);

/**
 * The binders of `variable` commands that a statement uses, as Lean adds them to the theorem: each variable the
 * statement or an included variable's type mentions, and each instance about an included variable.
 */
export function usedVariables(variables: string[], binders: string, type: string): string {
  const groups = splitBinders(variables.map((v) => v.replace(/^\s*variable\b/, "")).join(" "));
  const own = new Set(splitBinders(binders).flatMap((b) => b.names));
  const used = new Set<string>();
  let corpus = `${binders} ${type}`;
  for (let changed = true; changed; ) {
    changed = false;
    for (const g of groups) {
      if (g.open === "[") continue;
      for (const n of g.names) {
        if (!used.has(n) && !own.has(n) && mentions(corpus, n)) {
          used.add(n);
          corpus += ` ${g.type}`;
          changed = true;
        }
      }
    }
  }
  if (!used.size) return "";
  const out: string[] = [];
  for (const g of groups) {
    if (g.open === "[") {
      if ([...used].some((n) => mentions(g.type, n))) out.push(g.text);
      continue;
    }
    const names = g.names.filter((n) => used.has(n));
    if (names.length) out.push(`${g.open}${names.join(" ")}${g.type ? ` : ${g.type}` : ""}${CLOSE[g.open] ?? ")"}`);
  }
  return out.join(" ");
}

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
  if (n.k === "app" || n.k === "id") {
    if (looksLikeProp(termSource(n))) return true;
    // The printer words it as a predicate ("v is linearly independent over ℝ"): a claim, not a type.
    const tex = termLatex(n).latex;
    return !tex.startsWith("\\{") && /\\text\{ (?:is|are|has|have) /.test(tex);
  }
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
export function irWords(kind: string, binders: string, type: string, variables: string[] = []): { text: string; uses: string[] } | null {
  const r = irStatement(kind, binders, type, variables);
  if (!r?.clean) return null;
  const text = irText(r);
  return { text, uses: linkedNames(text) };
}
