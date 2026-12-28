/**
 * Statements in plain English, by rules, with no AI.
 *
 * The rule translator (latex.ts) turns a statement into a formula, which a reader still has to
 * decode: what is C(a)? what is natDegree? This file says the same thing as a sentence — "the
 * derivative of any constant polynomial is zero" — and keeps formulas only for the small pieces a
 * sentence would make worse ($n + 1$, $X^n$). Library names it mentions are marked as links,
 * ⟦label|Name⟧, which the reader turns into a link with the name's meaning on hover.
 *
 * When too much would have to stay a formula, it gives up (returns null) rather than print a
 * sentence that is half code: the card then shows the formula alone, as before.
 */

import { table } from "./table";
import {
  CLASSES,
  PRED,
  SKIP_CLASSES,
  TYPE_WORDS,
  article,
  familyType,
  ident,
  isTypeLike,
  looksLikeProp,
  bracketName,
  parseTerm,
  stripInstances,
  splitBinders,
  splitReceiver,
  learnWhole, setStatementNames, wholeBinders,
  termLatex,
  usedAsData,
  type TermNode as Node,
} from "./latex";
import { VOCAB, vocabEntry, type Entry } from "./vocab";

export interface PlainReading {
  /** English with $…$ for small formulas and ⟦label|Name⟧ for library names. */
  text: string;
  /** Library and repository names the statement uses, as written in the source. */
  uses: string[];
  /**
   * The conclusion is set as a displayed formula after the words ("For any …, we have" then
   * $$…$$), as a paper sets an identity: the statement is too much formula for one sentence, but
   * every piece of the formula was understood.
   */
  display?: boolean;
}

interface W {
  /** Variables bound by the statement (binders, ∀, ∃, fun, big operators). */
  vars: Set<string>;
  /** Variables used once whose only use reads better as "any …": "any constant polynomial". */
  once: Set<string>;
  /** Variables said as "any …" inside the sentence, so the opening need not introduce them. */
  absorbed: Set<string>;
  uses: Set<string>;
  /** Formula characters printed because no words fit: too many and the sentence is not plain. */
  mathDebt: number;
  /** Pieces with no rule at all. */
  unknown: number;
}

const link = (label: string, name: string) => `⟦${label}|${name}⟧`;
const m = (latex: string) => `$${latex}$`;
const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/* ---------------- Small formulas stay formulas ---------------- */

/** n + 1, X^n, 2a, f(x): pieces whose formula is shorter and clearer than words for them. */
/** An argument that reads well inside a call: tiny, or a repository function of tiny arguments (enqueue(s)). */
function callArg(n: Node, w: W, depth = 0): boolean {
  if (tiny(n, w)) return true;
  if (depth > 1) return false;
  if (n.k !== "app" || n.f.k !== "id" || n.args.length > 3) return false;
  const name = n.f.v;
  return !isVar(name, w) && !vocabEntry(name) && /^[\p{Ll}][\p{L}\p{N}']*$/u.test(name.replace(/^.*\./, "")) && n.args.every((a) => callArg(a, w, depth + 1));
}

function tiny(n: Node, w: W, depth = 0): boolean {
  if (depth > 3) return false;
  const inner = see(n);
  if (inner !== n) return !(inner.k === "id" && w.once.has(inner.v)) && tiny(inner, w, depth);
  switch (n.k) {
    case "num":
      return n.v.length <= 4;
    case "id":
      return isVar(n.v, w) || n.v === "X" || n.v === "π" || n.v === "Real.pi";
    case "bin":
      return ["+", "-", "*", "^", "/"].includes(n.op) && tiny(n.l, w, depth + 1) && tiny(n.r, w, depth + 1);
    case "un":
      return (n.op === "-" || n.op === "↑") && tiny(n.e, w, depth + 1);
    case "cast":
      return tiny(n.e, w, depth + 1);
    case "app":
      // f(x), a(n): a variable applied to small arguments.
      return n.f.k === "id" && isVar(n.f.v, w) && n.args.length <= 2 && n.args.every((a) => tiny(a, w, depth + 2));
    case "post":
      return n.op === "!" && tiny(n.e, w, depth + 1);
  }
  return false;
}

/** A tree of only arithmetic on variables and numbers: always clearer as a formula than as words. */
function arithOnly(n: Node, w: W): boolean {
  const inner = see(n);
  if (inner !== n) return !(inner.k === "id" && w.once.has(inner.v)) && arithOnly(inner, w);
  switch (n.k) {
    case "num":
      return true;
    case "id":
      return isVar(n.v, w) || n.v === "X";
    case "bin":
      return ["+", "-", "*", "^", "/", "%", "•"].includes(n.op) && arithOnly(n.l, w) && arithOnly(n.r, w);
    case "un":
      return n.op === "-" && arithOnly(n.e, w);
    case "wrap":
      return n.l === "\\left(" && arithOnly(n.e, w);
    case "app":
      return n.f.k === "id" && isVar(n.f.v, w) && n.args.every((a) => arithOnly(a, w));
    case "post":
      return n.op === "!" && arithOnly(n.e, w);
  }
  return false;
}

/**
 * The library meaning of a name, unless the theorem declares a variable of that name: in
 * (C : Set α → Prop), C U is "C holds for U", not the constant polynomial U.
 */
function entryFor(name: string, w: W): Entry | undefined {
  return w.vars.has(name) ? undefined : vocabEntry(name);
}

function isVar(v: string, w: W): boolean {
  if (w.vars.has(v)) return true;
  if (vocabEntry(v) || v === "X" || v === "C" || v === "π") return false;
  // One letter (x, x₁, x'), or a short lowercase name like xy or hx: a variable of the section.
  // n1, xs2: a short lowercase name with a number is numbered like a variable, not named like a definition.
  return /^[\p{L}][₀-₉'ᵢ-ᵪ]*$/u.test(v) || /^[a-z]{2,3}[₀-₉']*$/.test(v) || /^[a-z]{1,3}\d+'*$/.test(v);
}

/**
 * What a reader sees in a small formula: the constant polynomial C a is just a, and a cast ↑n is n.
 * A paper writes aX^n; Lean has to write C a * X ^ n.
 */
/**
 * The variables of the statement being read. A reading runs start to finish without interruption, so
 * the formula printer can consult them: C a is a constant polynomial only when the theorem has no C of its own.
 */
let statementVars: Set<string> = new Set();

function see(n: Node): Node {
  if (n.k === "app" && n.f.k === "id" && (n.f.v === "Polynomial.C" || (n.f.v === "C" && !statementVars.has("C"))) && n.args.length === 1) return n.args[0];
  if (n.k === "app" && n.f.k === "id" && CASTS.test(n.f.v) && n.args.length === 1) return n.args[0];
  if (n.k === "cast" || (n.k === "un" && n.op === "↑")) return n.e;
  return n;
}

function strip(n: Node): Node {
  const s = see(n);
  if (s !== n) return strip(s);
  switch (n.k) {
    case "bin": {
      const l = strip(n.l);
      // (-1)^n keeps its brackets once the cast around -1 is gone.
      const base = n.op === "^" && (l.k === "un" || l.k === "bin") ? ({ k: "wrap", l: "\\left(", r: "\\right)", e: l } as Node) : l;
      return { ...n, l: base, r: strip(n.r) };
    }
    case "un":
    case "post":
    case "wrap":
      return { ...n, e: strip(n.e) };
    case "app":
      return { ...n, args: n.args.map(strip) };
  }
  return n;
}

function latexOf(n: Node): string {
  return termLatex(strip(n)).latex;
}

/** A formula for a piece no words fit: counted, so a sentence that is mostly formula is dropped. */
function fallback(n: Node, w: W): string {
  const { latex, clean } = termLatex(n);
  if (!clean) w.unknown++;
  w.mathDebt += latex.replace(/\\[a-zA-Z]+|[{}\s]/g, "").length;
  return m(latex);
}

/* ---------------- Terms as noun phrases ---------------- */

/** The head name and arguments of an application, with dot notation undone: p.natDegree → natDegree(p). */
function headOf(n: Node): { name: string; args: Node[]; dot: boolean } | null {
  if (n.k === "id") {
    const r = splitReceiver(n.v);
    if (r && !vocabEntry(n.v)) return { name: r.field, args: [{ k: "id", v: r.recv }], dot: true };
    return null;
  }
  if (n.k !== "app" || n.f.k !== "id") return null;
  let name = n.f.v;
  let args = n.args;
  let dot = false;
  if (name.startsWith(".")) {
    name = name.slice(1);
    dot = true;
  } else if (!vocabEntry(name) && !PRED[name]) {
    const r = splitReceiver(name);
    if (r) {
      name = r.field;
      args = [{ k: "id", v: r.recv }, ...args];
      dot = true;
    }
  }
  return { name, args, dot };
}

/** With dot notation the receiver comes first; put it back where the function takes it. */
function ordered(e: Entry, args: Node[], dot: boolean): Node[] {
  let shown = e.drop ? args.slice(e.drop) : args;
  if (dot && e.recv && shown.length > e.recv) {
    const [r0, ...rest] = shown;
    shown = [...rest.slice(0, e.recv), r0, ...rest.slice(e.recv)];
  }
  return shown;
}

const CASTS = /^(Nat\.cast|Int\.cast|Rat\.cast|NNReal\.toReal|ENNReal\.ofReal|Real\.toNNReal|ofNat|OfNat\.ofNat|Nat\.cast_ofNat|toReal|coe|Subtype\.val|val|↑)$/;

function noun(n: Node, w: W): string {
  // H[X ; μ]: a project's bracket notation is a formula.
  if (n.k === "app" && n.f.k === "id" && bracketName(n.f.v)) return m(latexOf(n));
  // poly.fs beside a variable fs: the formula says which fs is meant.
  if (n.k === "id" && /^\p{Ll}[^.]*\./u.test(n.v) && w.vars.has(n.v.slice(n.v.lastIndexOf(".") + 1))) return m(latexOf(n));
  if (n.k === "app" && n.f.k === "id" && n.f.v === "let:" && n.args.length === 3 && n.args[0].k === "id") {
    const [x, v, body] = n.args as [Extract<Node, { k: "id" }>, Node, Node];
    w.vars.add(x.v);
    if (/^h/.test(x.v)) return noun(body, w);
    return `${noun(body, w)} (where ${m(`${ident(x.v)} = ${latexOf(v)}`)})`;
  }
  // "any constant polynomial" wins over the small formula $a$.
  const hd = headOf(n);
  const anyOf = hd && entryFor(hd.name, w)?.any && hd.args.length === 1 && hd.args[0].k === "id" && w.once.has(hd.args[0].v);
  if (!anyOf && tiny(n, w)) return m(latexOf(n));
  if (!anyOf && n.k === "bin" && arithOnly(n, w)) {
    const tex = latexOf(n);
    w.mathDebt += Math.max(0, tex.replace(/\\[a-zA-Z]+|[{}\s]/g, "").length - 10);
    return m(tex);
  }
  switch (n.k) {
    case "num":
      // Whole numbers up to ten in words; 1.772 stays a numeral.
      return /^\d+$/.test(n.v) && Number(n.v) <= 10 ? NUMBER_WORDS[Number(n.v)] : m(n.v);
    case "id": {
      if (isVar(n.v, w)) return m(ident(n.v));
      const field = headOf(n);
      if (field) return applied(field.name, field.args, w, n, true);
      const e = entryFor(n.v, w);
      // exp, Real.log as functions in their own right: "the exponential function".
      if (e?.fn) {
        w.uses.add(n.v);
        return e.fn((label) => link(label, n.v));
      }
      if (e && e.say && e.arity === 0) {
        w.uses.add(n.v);
        return e.say([], [], (label) => link(label, n.v));
      }
      // Proof syntax and lemma names inside a statement (by simp, Nat.succ_injective.injOn) are not plain.
      if (/^(by|fun|simp|rfl|decide|show|from|this)$/.test(n.v) || /_/.test(n.v) || /^\p{Ll}[^.]*\.(\d+|not|mp|mpr|symm|trans|le|lt|ne)$/u.test(n.v)) {
        w.unknown++;
        return fallback(n, w);
      }
      if (n.v === "∅") return "the empty set";
      if (n.v === "univ" || n.v === "Set.univ" || n.v === "Finset.univ") return "the whole space";
      if (TYPE_WORDS[n.v]) return `the ${TYPE_WORDS[n.v][1]}`;
      // A name defined elsewhere (often in this repository): a link, with its meaning on hover.
      if (/^[\p{L}_][\p{L}\p{N}_'.]*$/u.test(n.v)) {
        w.uses.add(n.v);
        return link(n.v.replace(/^.*\./, ""), n.v);
      }
      return fallback(n, w);
    }
    case "app": {
      const h = headOf(n);
      if (h) return applied(h.name, h.args, w, n, h.dot);
      return fallback(n, w);
    }
    case "bin":
      return arith(n, w);
    case "un":
      if (n.op === "↑") return noun(n.e, w);
      if (n.op === "-") return `minus ${noun(n.e, w)}`;
      return fallback(n, w);
    case "cast":
      return noun(n.e, w);
    case "post":
      if (n.op === "!") return `${noun(n.e, w)} factorial`;
      if (n.op === "⁻¹") return `the inverse of ${noun(n.e, w)}`;
      if (n.op === "ᶜ") return `the complement of ${noun(n.e, w)}`;
      return fallback(n, w);
    case "wrap": {
      if (n.l === "\\left|") return `the absolute value of ${noun(n.e, w)}`;
      if (n.l === "\\lVert") return `the norm of ${noun(n.e, w)}`;
      if (n.l === "\\lfloor") return `${noun(n.e, w)} rounded down`;
      if (n.l === "\\lceil") return `${noun(n.e, w)} rounded up`;
      return fallback(n, w);
    }
    case "big":
      return big(n, w);
    case "setb": {
      w.vars.add(n.v);
      return `the set of all ${m(n.mem && n.ty ? `${ident(n.v)} \\in ${latexOf(n.ty)}` : ident(n.v))} such that ${claim(n.body, w)}`;
    }
    case "setl":
      // [arrive, transmit]: a list is read in its order.
      if (n.list) return n.items.length ? `the list ${n.items.map((x) => noun(x, w)).join(", then ")}` : "the empty list";
      if (!n.items.length) return "the empty set";
      // {d ∈ s | P d} read as a list by the parser: not something to put in words.
      if (n.items.some((x) => x.k === "bin" && x.op === "∈")) {
        w.unknown++;
        return fallback(n, w);
      }
      return n.items.length === 1 ? `the set containing only ${noun(n.items[0], w)}` : `the set of ${list(n.items.map((x) => noun(x, w)))}`;
    case "bind":
      if (n.q === "λ") {
        for (const v of n.vars) w.vars.add(v);
        return `the function sending ${m(n.vars.map(ident).join(", "))} to ${noun(n.body, w)}`;
      }
      return fallback(n, w);
  }
  return fallback(n, w);
}

/** requiredAction → "required action", RequestBatch → "request batch": a name as words. */
function nameWords(name: string): string {
  const base = name.replace(/^.*\./, "");
  const parts = base.match(/[A-Z]{2,}(?![a-z])|[A-Z]?[a-z]+|\d+/g);
  if (!parts || parts.join("") !== base.replace(/[_']/g, "")) return base;
  return parts.map((x) => (/^[A-Z]{2,}$/.test(x) ? x : x.toLowerCase())).join(" ");
}

/** An application of a named function: the vocabulary's words, or the name as a link. */
function applied(name: string, args: Node[], w: W, whole: Node, dot = false): string {
  // Forms the parser builds (cases, list entries, field adjunction) read best as their formula.
  if (name === "match:" || name === "index:" || name === "adjoin:") return fallback(whole, w);
  if (name === "iterate:" && args.length >= 2) {
    const [f, times, ...rest] = args;
    const fh = f.k === "id" ? f.v : "";
    const k = ordinal(times, w);
    if (/(^|\.)derivative$|(^|\.)deriv$/.test(fh)) {
      w.uses.add(fh);
      return rest.length ? `the ${k} ${link("derivative", fh)} of ${noun(rest[0], w)}` : `the ${k} ${link("derivative", fh)}`;
    }
    return `${noun(f, w)} applied ${times.k === "num" ? `${NUMBER_WORDS[Number(times.v)] ?? times.v} times` : `${m(latexOf(times))} times`}${rest.length ? ` to ${noun(rest[0], w)}` : ""}`;
  }
  // x.1, x.2, p.fst: components of a pair.
  if (/^(1|2|fst|snd|Prod\.fst|Prod\.snd)$/.test(name) && args.length === 1) {
    const first = /^(1|fst|Prod\.fst)$/.test(name);
    return `the ${first ? "first" : "second"} component of ${noun(args[0], w)}`;
  }
  // (mixedEmbedding K x).1 w: a component that is itself a function, applied. The formula says it.
  if (/^(1|2|fst|snd)$/.test(name) && args.length > 1) return fallback(whole, w);
  if (/^\d+$/.test(name)) {
    w.unknown++;
    return fallback(whole, w);
  }
  if (CASTS.test(name) || CASTS.test(name.replace(/^.*\./, ""))) return args.length ? noun(args[args.length - 1], w) : fallback(whole, w);
  if (name === "ite" && args.length === 3) return `(${noun(args[1], w)} if ${claim(args[0], w)}, otherwise ${noun(args[2], w)})`;

  // s.sum f, ∑ written as a function: read as the big operator it is.
  const bigName = /^(Finset\.)?(sum|prod)$/.exec(name);
  if (bigName && args.length === 2 && args[1].k === "bind" && args[1].q === "λ" && args[1].vars.length === 1) {
    const f = args[1];
    return big({ k: "big", op: bigName[2] === "sum" ? "∑" : "∏", v: f.vars[0], dom: { op: "∈", e: args[0] }, body: f.body }, w);
  }
  // p.sum fun n a => …: a sum over the support of a polynomial (a the coefficient of Xⁿ) or of a
  // finitely supported function (a its value at n). Both are "over the support, with a the value at n".
  if (name === "sum" && args.length === 2 && args[1].k === "bind" && args[1].q === "λ" && args[1].vars.length === 2) {
    const [nv, av] = args[1].vars;
    w.vars.add(nv);
    w.vars.add(av);
    w.uses.add("Finsupp.sum");
    return `the ${link("sum", "Finsupp.sum")} of ${noun(args[1].body, w)} over all ${m(ident(nv))} in the support of ${noun(args[0], w)}, where ${m(ident(av))} is its value at ${m(ident(nv))}`;
  }
  const e0 = entryFor(name, w);
  const e = e0 && e0.arity === 0 && args.length ? undefined : e0;
  if (e?.say) {
    const shown = ordered(e, args, dot);
    const need = e.arity ?? 1;
    const max = e.max ?? need;
    if (shown.length >= need) {
      w.uses.add(name);
      // "any constant polynomial": the only use of a variable, as the argument of a noun with an "any" form.
      if (e.any && shown.length === 1 && shown[0].k === "id" && w.once.has(shown[0].v)) {
        w.absorbed.add(shown[0].v);
        return e.any((label) => link(label, name));
      }
      const extra = shown.slice(max);
      const said = e.say(shown.slice(0, max).map((a) => noun(a, w)), shown, (label) => link(label, name));
      return extra.length ? `${said} applied to ${list(extra.map((a) => noun(a, w)))}` : said;
    }
  }
  // f x with f a variable: f(x) when small, words otherwise.
  if (isVar(name, w)) {
    if (args.every((a) => tiny(a, w))) return m(`${ident(name)}(${args.map(latexOf).join(", ")})`);
    return `${m(ident(name))} applied to ${list(args.map((a) => noun(a, w)))}`;
  }
  // r.owner, (runBatch xs r).owner: a field of something, "the owner of r".
  if (dot && !e && args.length === 1 && /^\p{Ll}/u.test(name)) {
    w.uses.add(name);
    const words = nameWords(name);
    // "the queued value of s": a participle alone is not a noun.
    return `the ${link(words, name)}${/^\p{L}+ed$/u.test(words) ? " value" : ""} of ${noun(args[0], w)}`;
  }
  // A definition the vocabulary does not know: its name, linked, applied to the arguments.
  w.uses.add(name);
  if (!e) w.mathDebt += 2;
  const label = link(name.replace(/^.*\./, ""), name);
  if (!args.length) return label;
  if (args.every((a) => callArg(a, w))) return `${label}${m(`(${args.map(latexOf).join(", ")})`)}`;
  // "F applied to G applied to x and n" hides where G's arguments end; brackets do not.
  const said = args.map((a) => noun(a, w));
  if (said.some((x) => / applied to /.test(x))) return `${label}${m(`(${args.map(latexOf).join(", ")})`)}`;
  return `${label} applied to ${list(said)}`;
}

function ordinal(n: Node, w: W): string {
  if (n.k === "num") {
    const k = Number(n.v);
    return k === 1 ? "first" : k === 2 ? "second" : k === 3 ? "third" : `${k}th`;
  }
  if (!tiny(n, w)) w.mathDebt += 4;
  return m(n.k === "id" ? latexOf(n) : `(${latexOf(n)})`) + "-th";
}

/** Long operands read as "the sum of A and B"; short ones as "A plus B". */
function arith(n: Extract<Node, { k: "bin" }>, w: W): string {
  const l = () => noun(n.l, w);
  const r = () => noun(n.r, w);
  const long = (s: string) => s.replace(/\$[^$]*\$/g, "x").split(" ").length > 3;
  const pair = (op: string, sum: string) => {
    const a = l();
    const b = r();
    return long(a) || long(b) ? `the ${sum} of ${a} and ${b}` : `${a} ${op} ${b}`;
  };
  switch (n.op) {
    case "+":
      return pair("plus", "sum");
    case "-":
      return pair("minus", "difference");
    case "*":
      return pair("times", "product");
    case "/":
      return `${l()} divided by ${r()}`;
    case "%":
      return `the remainder of ${l()} divided by ${r()}`;
    case "^":
      if (n.r.k === "num" && n.r.v === "2") return `the square of ${l()}`;
      if (n.r.k === "num" && n.r.v === "3") return `the cube of ${l()}`;
      return `${l()} to the power ${r()}`;
    case "•":
      return `${l()} times ${r()}`;
    case "∪":
      return `the union of ${l()} and ${r()}`;
    case "∩":
      return `the intersection of ${l()} and ${r()}`;
    case "\\":
      return `${l()} without the elements of ${r()}`;
    case "∘":
      return `${l()} after ${r()}`;
    case "×ˢ":
      return `the pairs with first part in ${l()} and second part in ${r()}`;
    case "''":
      return `the image of ${r()} under ${l()}`;
    case "⁻¹'":
      return `the preimage of ${r()} under ${l()}`;
    case "++":
      return `${l()} followed by ${r()}`;
    case "⊔":
      return `the join of ${l()} and ${r()}`;
    case "⊓":
      return `the meet of ${l()} and ${r()}`;
  }
  return fallback(n, w);
}

function big(n: Extract<Node, { k: "big" }>, w: W): string {
  if (n.v) w.vars.add(n.v);
  const what: Record<string, string> = { "∑": "sum", "∏": "product", "⋃": "union", "⋂": "intersection", "∑'": "sum", "∏'": "product", "⨆": "supremum", "⨅": "infimum", "∫": "integral", "⨍": "average" };
  const word = what[n.op];
  if (!word) return fallback(n, w);
  const body = noun(n.body, w);
  const v = n.v && n.v !== "_" ? m(ident(n.v)) : "";
  let over = "";
  if ((n.op === "∫" || n.op === "⨍") && n.dom && n.hi) over = ` from ${noun(n.dom.e, w)} to ${noun(n.hi, w)}`;
  else if (n.dom?.op === "∈") over = ` over all ${v} in ${noun(n.dom.e, w)}`;
  else if (n.dom?.op === "<") over = ` over all ${v} below ${noun(n.dom.e, w)}`;
  else if (n.dom?.op === "≤") over = ` over all ${v} up to ${noun(n.dom.e, w)}`;
  else if (v) over = ` over all ${v}`;
  else if (n.ty) over = ` over ${noun(n.ty, w)}`;
  if (n.op === "∑'" || n.op === "∏'") over += " (an infinite series)";
  // ∫ x, f x ∂μ: the measure is part of what is integrated against.
  if (n.meas && latexOf(n.meas) !== "\\mathrm{volume}") over += ` with respect to ${noun(n.meas, w)}`;
  return `the ${word} of ${body}${over}`;
}

function list(xs: string[], last = "and"): string {
  if (xs.length <= 1) return xs.join("");
  // Items that contain their own "and"/"or" are kept apart with a comma before the last one.
  const busy = xs.some((x) => / (and|or|implies) /.test(x.replace(/\$[^$]*\$/g, "x")));
  return `${xs.slice(0, -1).join(", ")}${busy ? "," : ""} ${last} ${xs[xs.length - 1]}`;
}

/* ---------------- Propositions as sentences ---------------- */

const REL_WORDS: Record<string, string> = table({
  "≠": "is not equal to", "<": "is less than", ">": "is greater than", "≤": "is at most", "≥": "is at least",
  "∣": "divides", "∈": "is in", "∉": "is not in", "⊆": "is contained in", "⊂": "is strictly contained in", "≃": "is equivalent to",
});

/** Is this a short noun: zero, one, $p$ (so "X is zero" reads better than "X equals zero")? */
function shortNoun(s: string): boolean {
  return /^(zero|one|two|three|\$[^$]{1,12}\$)$/.test(s);
}

function claim(n: Node, w: W): string {
  // let v := e; P reads "P, where v = e". A named proof (let h : P := …) is not part of what is said.
  if (n.k === "app" && n.f.k === "id" && n.f.v === "let:" && n.args.length === 3 && n.args[0].k === "id") {
    // let G := …; let c := …; P: one "where", with the definitions in the order they are made.
    const defs: string[] = [];
    let cur: Node = n;
    while (cur.k === "app" && cur.f.k === "id" && cur.f.v === "let:" && cur.args.length === 3 && cur.args[0].k === "id") {
      const [x, v, body] = cur.args as [Extract<Node, { k: "id" }>, Node, Node];
      w.vars.add(x.v);
      if (!/^h/.test(x.v)) defs.push(m(`${ident(x.v)} = ${latexOf(v)}`));
      cur = body;
    }
    const said = claim(cur, w);
    return defs.length ? `${said}, where ${list(defs)}` : said;
  }
  switch (n.k) {
    case "id": {
      if (n.v === "True") return "this always holds";
      if (n.v === "False") return "a contradiction follows";
      const p = predicate(n, w);
      if (p) return p;
      // A variable in the place of a claim is a proposition: "p holds".
      if (isVar(n.v, w)) return `${m(ident(n.v))} holds`;
      break;
    }
    case "un":
      if (n.op === "¬") {
        const e = n.e;
        if (e.k === "bin" && e.op === "=") return relation({ ...e, op: "≠" }, w);
        if (e.k === "bin" && e.op === "∣") return `${noun(e.l, w)} does not divide ${noun(e.r, w)}`;
        if (e.k === "bin" && e.op === "∈") return `${noun(e.l, w)} is not in ${noun(e.r, w)}`;
        if (e.k === "bin" && ["<", "≤", ">", "≥"].includes(e.op)) return relation({ ...e, op: { "<": "≥", "≤": ">", ">": "≤", "≥": "<" }[e.op]! }, w);
        const p = predicate(e, w, true);
        if (p) return p;
        const eh = headOf(e);
        if (eh && e.k === "app" && isVar(eh.name, w)) return `${m(latexOf(e))} does not hold`;
        if (eh && e.k === "app" && !isVar(eh.name, w) && /^\p{Lu}[\p{L}\p{N}']*$/u.test(eh.name.replace(/^.*\./, ""))) {
          w.uses.add(eh.name);
          return `${link(eh.name.replace(/^.*\./, ""), eh.name)} does not hold for ${list(eh.args.map((a) => noun(a, w)))}`;
        }
        if (e.k === "bind" && e.q === "∃") return `there is no ${claim(e, w).replace(/^there (is|are) (an? )?/, "")}`;
        if (e.k === "bin" && e.op === "∨") return `neither ${claim(e.l, w)} nor ${claim(e.r, w)}`;
        if (e.k === "bin" && e.op === "∧") return `${claim(e.l, w)} and ${claim(e.r, w)} do not both hold`;
        return `it is not true that ${claim(e, w)}`;
      }
      break;
    case "bin": {
      if (n.op === "∧") return list(conj(n).map((x) => claim(x, w)));
      if (n.op === "∨") {
        const [a, b] = [n.l, n.r].map((x) => claim(x, w));
        return / and /.test(`${a} ${b}`.replace(/\$[^$]*\$/g, "x")) ? `either ${a}, or ${b}` : `${a} or ${b}`;
      }
      if (n.op === "↔" && n.r.k === "id" && n.r.v === "True") return `${claim(n.l, w)}, always`;
      if (n.op === "↔") return `${claim(n.l, w)} exactly when ${claim(n.r, w)}`;
      if (n.op === "→") return `if ${claim(n.l, w)}, then ${claim(n.r, w)}`;
      if (n.op === "MOD") {
        const eq = n.l;
        if (eq.k === "bin" && eq.op === "≡") return `${noun(eq.l, w)} and ${noun(eq.r, w)} leave the same remainder when divided by ${noun(n.r, w)}`;
      }
      return relation(n, w);
    }
    case "bind": {
      if (n.q === "λ") break;
      for (const v of n.vars) w.vars.add(v);
      const vs = n.vars.filter((v) => v !== "_");
      const who = n.bound
        ? m(`${vs.map(ident).join(", ")} ${n.bound.op === "∈" ? "\\in" : n.bound.op === ">" ? ">" : n.bound.op === "<" ? "<" : n.bound.op === "≤" ? "\\le" : n.bound.op === "≥" ? "\\ge" : n.bound.op} ${latexOf(n.bound.e)}`)
        : typedNames(vs, n.ty, w);
      if (n.q === "∀") return `for every ${who}, ${claim(n.body, w)}`;
      if (n.q === "∀ᵐ" || n.q === "∃ᵐ") {
        const wrt = n.bound?.op === "∂" ? ` (for the measure ${m(latexOf(n.bound.e))})` : "";
        const lead = n.q === "∀ᵐ" ? "for almost every" : "for a set of positive measure of";
        return `${lead} ${m(vs.map(ident).join(", "))}${wrt}, ${claim(n.body, w)}`;
      }
      if (n.q === "∃") {
        const art = n.bound ? "some" : vs.length > 1 ? "" : article(who.replace(/\$/g, ""));
        return `there ${vs.length > 1 ? "are" : "is"} ${art} ${who} such that ${claim(n.body, w)}`.replace(/ {2,}/g, " ");
      }
      if (n.q === "∃!") return `there is exactly one ${who} such that ${claim(n.body, w)}`;
      break;
    }
    case "app": {
      const p = predicate(n, w);
      if (p) return p;
      // A property that is itself a variable (Checked flow): the formula, then "holds".
      const hv = headOf(n);
      if (hv && isVar(hv.name, w) && hv.args.length) return `${m(latexOf(n))} holds`;
      // A property defined elsewhere (Allowed u a r): its name, linked, and what it is about.
      const h = headOf(n);
      if (h && !isVar(h.name, w) && /^[\p{L}_][\p{L}\p{N}_'.]*$/u.test(h.name) && !/_/.test(h.name)) {
        w.uses.add(h.name);
        w.mathDebt += 1;
        const label = link(h.name.replace(/^.*\./, ""), h.name);
        // Safe(capacity, s) holds: short arguments read best as the call itself.
        if (h.args.every((a) => callArg(a, w))) return `${label}${m(`(${h.args.map(latexOf).join(", ")})`)} holds`;
        return `${label} holds for ${list(h.args.map((a) => noun(a, w)))}`;
      }
      break;
    }
  }
  return fallback(n, w);
}

function conj(n: Node): Node[] {
  return n.k === "bin" && n.op === "∧" ? [...conj(n.l), ...conj(n.r)] : [n];
}

const RELATION_OPS = new Set(["=", "≠", "<", "≤", ">", "≥", "∈", "∉", "⊆", "⊂", "⊇", "⊃", "∣", "≡"]);

function relation(n: Extract<Node, { k: "bin" }>, w: W): string {
  // x ∈ p.roots: "x is a root of p", when the library gives the set a meaning of its own.
  const owner = n.op === "∈" || n.op === "∉" ? headOf(n.r) : null;
  const named = !!owner && !!entryFor(owner.name, w)?.member;
  // a + b = b + a, x ∈ s, s ⊆ t, d ∣ n: a relation between small terms is written as itself, every
  // time, so one relation never reads as a formula in one place and as words in another.
  if (!named && RELATION_OPS.has(n.op) && tiny(n.l, w) && tiny(n.r, w)) return m(latexOf(n));
  const isZero = (x: Node) => x.k === "num" && x.v === "0";
  if (n.op === "=" && isZero(n.r)) return `${noun(n.l, w)} is zero`;
  if (n.op === "≠" && isZero(n.r)) return `${noun(n.l, w)} is not zero`;
  if (n.op === "<" && isZero(n.l)) return `${noun(n.r, w)} is positive`;
  if (n.op === "≤" && isZero(n.l)) return `${noun(n.r, w)} is not negative`;
  if (n.op === ">" && isZero(n.r)) return `${noun(n.l, w)} is positive`;
  if (n.op === "<" && isZero(n.r)) return `${noun(n.l, w)} is negative`;
  if (n.op === "=") {
    const l = noun(n.l, w);
    const r = noun(n.r, w);
    return `${l} ${shortNoun(r) ? "is" : "equals"} ${r}`;
  }
  if (n.op === "∈") {
    const set = n.r;
    const h = headOf(set);
    // n ∈ p.support: "n is in the support of p"; x ∈ p.roots: "x is a root of p".
    const me = h ? entryFor(h.name, w) : undefined;
    if (h && me?.member) {
      w.uses.add(h.name);
      const raw = ordered(me, h.args, h.dot);
      return me.member(noun(n.l, w), raw.map((a) => noun(a, w)), (label) => link(label, h.name), raw);
    }
  }
  const words = REL_WORDS[n.op];
  if (words) return `${noun(n.l, w)} ${words} ${noun(n.r, w)}`;
  return fallback(n, w);
}

/** 𝓝 a → "a", atTop → "infinity": where a limit goes. */
function filterTo(n: Node, w: W): string {
  const h = headOf(n);
  if (n.k === "id" && /^(Filter\.)?atTop$/.test(n.v)) return "infinity";
  if (n.k === "id" && /^(Filter\.)?atBot$/.test(n.v)) return "minus infinity";
  if (h && /^(𝓝|nhds)$/.test(h.name) && h.args.length === 1) return noun(h.args[0], w);
  if (h && /^(𝓝\[[^\]]*\]|nhdsWithin)$/.test(h.name) && h.args.length >= 1) return `${noun(h.args[0], w)} (within a set)`;
  w.mathDebt += 3;
  return `the filter ${noun(n, w)}`;
}

/** Tendsto f l₁ l₂: "f(x) tends to a as x approaches b". */
function limit(args: Node[], w: W): string {
  const [f, from, to] = args;
  const where = (() => {
    if (from.k === "id" && /^(Filter\.)?atTop$/.test(from.v)) return "as its argument goes to infinity";
    if (from.k === "id" && /^(Filter\.)?atBot$/.test(from.v)) return "as its argument goes to minus infinity";
    const h = headOf(from);
    if (h && /^(𝓝|nhds)$/.test(h.name) && h.args.length === 1) return `as its argument approaches ${noun(h.args[0], w)}`;
    return `along ${filterTo(from, w)}`;
  })();
  w.uses.add("Filter.Tendsto");
  return `${noun(f, w)} ${link("tends to", "Filter.Tendsto")} ${filterTo(to, w)} ${where}`;
}

/** "r can take a step" → "r cannot take a step": the first verb outside formulas and links gets the "not". */
function negate(said: string): string {
  let depth = 0;
  let inMath = false;
  for (let i = 0; i < said.length; i++) {
    const c = said[i];
    if (c === "$") inMath = !inMath;
    else if (c === "⟦") depth++;
    else if (c === "⟧") depth--;
    else if (!inMath && depth === 0 && c === " ") {
      const rest = said.slice(i);
      const verb = /^ (is|are|can) /.exec(rest);
      if (verb) return said.slice(0, i) + (verb[1] === "can" ? " cannot " : ` ${verb[1]} not `) + rest.slice(verb[0].length);
    }
  }
  return `it is not true that ${said}`;
}

/** p.Prime, Continuous f, Coprime a b, IsRoot p x: a property in words. */
function predicate(n: Node, w: W, negated = false): string | null {
  const h = headOf(n);
  if (!h) return null;
  if (/^(Filter\.)?Tendsto$/.test(h.name) && h.args.length === 3) {
    const said = limit(h.args, w);
    return negated ? `it is not true that ${said}` : said;
  }
  // Pairwise (Disjoint on f): the sets f(i) are pairwise disjoint; with fun n ↦ [n, n + 1): those intervals.
  const on = h.args[0];
  if (/^Pairwise$/.test(h.name) && h.args.length === 1 && on.k === "bin" && on.op === "on" && on.l.k === "id") {
    const rel = on.l.v === "Disjoint" ? "disjoint" : null;
    if (rel) {
      w.uses.add("Pairwise");
      const f = on.r;
      const members =
        f.k === "bind" && f.q === "λ" && f.vars.length === 1
          ? `${m(latexOf(f.body))}, for all ${m(ident(f.vars[0]))},`
          : f.k === "id"
            ? `${m(`${ident(f.v)}(i)`)}`
            : null;
      if (members) return `${negated ? "not all of " : ""}the sets ${members} are ${link("pairwise disjoint", "Pairwise")}`;
    }
  }
  const e = entryFor(h.name, w);
  if (e?.claim) {
    const args = ordered(e, h.args, h.dot);
    if (args.length >= (e.arity ?? 1)) {
      w.uses.add(h.name);
      const said = e.claim(args.map((a) => noun(a, w)), args, (label) => link(label, h.name));
      return negated ? negate(said) : said;
    }
  }
  const words = w.vars.has(h.name) ? undefined : PRED[h.name] ?? PRED[h.name.replace(/^.*\./, "")];
  const subject = h.args.filter((a) => !(a.k === "id" && /^(ℝ|ℂ|ℚ|𝕜|𝕂)$/.test(a.v)));
  if (words && subject.length >= 1) {
    w.uses.add(h.name);
    const who = list(subject.map((a) => noun(a, w)));
    const many = subject.length > 1;
    return `${who} ${many ? "are" : "is"}${negated ? " not" : ""} ${link(words, h.name)}`;
  }
  return null;
}

/** "natural number $n$", "polynomials $f$ and $g$", "element $s$ of $S$". */
function typedNames(vs: string[], ty: Node | undefined, w: W): string {
  // G, G' : (Fin 39 → E) → ℝ: a function whose input is a function is clearer as its formula than as
  // "functions taking a function taking a number below 39 to an element of E to a real number".
  const arrow = (t: Node): t is Extract<Node, { k: "bin" }> => t.k === "bin" && t.op === "→";
  const inputs: Node[] = [];
  for (let t: Node | undefined = ty; t && arrow(t); t = t.r) inputs.push(t.l);
  if (ty && (inputs.some(arrow) || inputs.length >= 3)) {
    const { latex, clean } = termLatex(ty);
    if (clean) return `${vs.length > 1 ? "functions" : "function"} ${m(`${vs.map(ident).join(", ")} : ${latex.replace(/\\implies/g, "\\to")}`)}`;
  }
  const names = list(vs.map((v) => m(ident(v))));
  const kind = ty ? typeNoun(ty, vs.length > 1, w) : null;
  if (!kind) return ty ? `${names} in ${noun(ty, w)}` : names;
  // The names go before the first "of"/"on"… that is in the words, never inside a formula.
  for (const mm of kind.matchAll(/ (?:of|over|from|taking|between|to|below|modulo|on) /g)) {
    const head = kind.slice(0, mm.index);
    if ((head.match(/\$/g)?.length ?? 0) % 2 === 0) return `${head} ${names} ${kind.slice(mm.index + 1)}`;
  }
  return `${kind} ${names}`;
}

/**
 * Proofs given as arguments (`clift f hM hN`, `foo h.le`) are not part of what a statement says,
 * just as implicit arguments are not: they are left out of the tree the words are made from.
 */
function dropProofs(n: Node, proofs: Set<string>): Node {
  if (!proofs.size) return n;
  // A lemma name (snake_case, as Mathlib names theorems) left with no arguments is a proof as well.
  const isProof = (a: Node): boolean =>
    (a.k === "id" && (proofs.has(a.v.split(".")[0]) || /^(?:[A-Z][\w']*\.)*[a-z][\w']*_[\w'.]*$/.test(a.v))) ||
    (a.k === "app" && a.f.k === "id" && a.f.v.startsWith(".") && a.args.length === 1 && isProof(a.args[0]));
  const isNode = (v: unknown): v is Node => !!v && typeof v === "object" && "k" in v;
  const walk = (x: Node): Node => {
    const out: Record<string, unknown> = {};
    // The proofs inside are dropped first, so `(lemma_name.2 h)` shrinks to `lemma_name.2`, a proof itself.
    for (const [key, val] of Object.entries(x)) {
      if (Array.isArray(val)) out[key] = val.map((v) => (isNode(v) ? walk(v) : v));
      else if (isNode(val)) out[key] = walk(val);
      else if (val && typeof val === "object") out[key] = Object.fromEntries(Object.entries(val).map(([k2, v2]) => [k2, isNode(v2) ? walk(v2) : v2]));
      else out[key] = val;
    }
    const y = out as Node;
    if (y.k === "app" && !(y.f.k === "id" && y.f.v.startsWith("."))) {
      const args = y.args.filter((a) => !isProof(a));
      if (args.length !== y.args.length) return args.length ? { ...y, args } : y.f;
    }
    return y;
  };
  return walk(n);
}

function typeNoun(ty: Node, many: boolean, w: W): string | null {
  const s = (one: string, more: string) => (many ? more : one);
  if (ty.k === "id") {
    if (TYPE_WORDS[ty.v]) return TYPE_WORDS[ty.v][many ? 1 : 0];
    if (isVar(ty.v, w) || /^[A-Zα-ωΑ-Ω][₀-₉']*$/.test(ty.v)) return s(`element`, `elements`) + ` of ${m(ident(ty.v))}`;
    // A type defined in the repository (Resource, RequestBatch): its name as a noun, linked.
    if (/^[A-Z][a-z]+[A-Za-z0-9]*$/.test(ty.v.replace(/^.*\./, "")) && !TYPE_WORDS[ty.v]) {
      w.uses.add(ty.v);
      const words = nameWords(ty.v);
      return link(many && !/(ices|ies|ses)$/.test(words) ? words.replace(/(s|x|ch|sh)$/, "$1e").replace(/y$/, "ie") + "s" : words, ty.v);
    }
    return null;
  }
  if (ty.k === "app" && ty.f.k === "id") {
    const head = ty.f.v.replace(/^.*\./, "");
    if (head === "Polynomial") return s("polynomial", "polynomials");
    if (head === "Finset") return s("finite set", "finite sets");
    if (head === "Set") return s("set", "sets");
    if (head === "List") return s("list", "lists");
    if (head === "Multiset") return s("multiset", "multisets");
    if (head === "Matrix") return s("matrix", "matrices");
    if (head === "Fin" && ty.args[0]) return `${s("number", "numbers")} below ${noun(ty.args[0], w)}`;
    if (head === "ZMod" && ty.args[0]) return `${s("integer", "integers")} modulo ${noun(ty.args[0], w)}`;
    if (head === "Subgroup") return s("subgroup", "subgroups");
    if (head === "Ideal") return s("ideal", "ideals");
    if (head === "Submodule") return s("submodule", "submodules");
    if (head === "Filter") return s("filter", "filters");
    if (head === "Measure") return s("measure", "measures");
    if (head === "SimpleGraph") return `${s("graph", "graphs")} on ${noun(ty.args[0], w)}`;
    if (head === "LTS" && ty.args.length === 2) {
      w.uses.add("Cslib.LTS");
      const states = typeNoun(ty.args[0], true, w) ?? noun(ty.args[0], w);
      const labels = typeNoun(ty.args[1], true, w) ?? noun(ty.args[1], w);
      return `${link(s("labelled transition system", "labelled transition systems"), "Cslib.LTS")} whose states are ${states} and whose labels are ${labels}`;
    }
    if (head === "Walk" && ty.args.length === 3) return `${s("walk", "walks")} from ${noun(ty.args[1], w)} to ${noun(ty.args[2], w)} in ${noun(ty.args[0], w)}`;
  }
  // ∀ i, π i: a family with one member for each i, "an i-indexed family of …".
  if (ty.k === "bind" && ty.q === "∀" && !ty.bound && !(ty.body.k === "bin" && ty.body.op !== "→") && ty.body.k !== "bind") {
    const each = list(ty.vars.filter((v) => v !== "_").map((v) => m(ident(v))));
    const inner = typeNoun(ty.body, true, w);
    if (!inner && !(ty.body.k === "app" || ty.body.k === "id")) return null;
    return `${each}-indexed ${s("family", "families")} of ${inner ?? `elements of ${m(latexOf(ty.body))}`}`;
  }
  if (ty.k === "bin" && ty.op === "→") {
    if (ty.r.k === "id" && ty.r.v === "Prop") return s("property", "properties");
    // A → A → Prop: a relation on A.
    if (ty.r.k === "bin" && ty.r.op === "→" && ty.r.r.k === "id" && ty.r.r.v === "Prop" && latexOf(ty.l) === latexOf(ty.r.l))
      return `${s("relation", "relations")} on ${typeNoun(ty.l, true, w) ?? m(latexOf(ty.l))}`;
    const word = (t: Node) => {
      const k = typeNoun(t, true, w);
      if (!k || /^elements of /.test(k)) return t.k === "id" ? m(ident(t.v)) : null;
      return k;
    };
    // A → B: always "a function from A to B", whatever A and B look like, so one shape reads one way.
    if (!(ty.r.k === "bin" && ty.r.op === "→")) {
      const from = word(ty.l);
      const to = word(ty.r);
      if (from && to) return `${s("function", "functions")} from ${from} to ${to}`;
    }
    // A → B → R: every argument named, "a function taking a state and a label to a state".
    const chain: Node[] = [];
    let cur: Node = ty;
    while (cur.k === "bin" && cur.op === "→") {
      chain.push(cur.l);
      cur = cur.r;
    }
    const one = (t: Node) => {
      const k = typeNoun(t, false, w);
      return k ? `${article(k.replace(/\$/g, ""))} ${k}` : m(latexOf(t));
    };
    if (cur.k === "id" && cur.v === "Prop") return `${s("relation", "relations")} between ${list(chain.map(one))}`;
    return `${s("function", "functions")} taking ${list(chain.map(one))} to ${one(cur)}`;
  }
  return null;
}

/* ---------------- Whole statements ---------------- */

/** How many times each name occurs in a tree. */
function countNames(n: Node, into: Map<string, number>) {
  const add = (v: string) => into.set(v, (into.get(v) ?? 0) + 1);
  const walk = (x: Node | undefined) => {
    if (!x) return;
    switch (x.k) {
      case "id": {
        add(x.v);
        const r = splitReceiver(x.v);
        if (r) add(r.recv);
        return;
      }
      case "app":
        walk(x.f);
        x.args.forEach(walk);
        return;
      case "bin":
        walk(x.l);
        walk(x.r);
        return;
      case "un":
      case "post":
      case "cast":
      case "wrap":
        walk(x.e);
        return;
      case "bind":
        walk(x.ty);
        walk(x.bound?.e);
        walk(x.body);
        return;
      case "big":
        walk(x.dom?.e);
        walk(x.ty);
        walk(x.body);
        walk(x.hi);
        return;
      case "setb":
        walk(x.ty);
        walk(x.body);
        return;
      case "setl":
      case "tuple":
        x.items.forEach(walk);
        return;
    }
  };
  walk(n);
}

/** The most formula one sentence may carry before it stops being plain. */
const MAX_DEBT = 14;

/**
 * A theorem's statement as one plain sentence: "For any polynomials $f$ and $g$, the derivative of
 * $f + g$ equals the derivative of $f$ plus the derivative of $g$." Null when it would not be plain.
 */
export function plainStatement(kind: string, binders: string, type: string): PlainReading | null {
  if (!["theorem", "lemma", "example"].includes(kind) || !type.trim()) return null;
  const parsed = parseTerm(type);
  if (!parsed || !parsed.complete) return null;
  const concl = { ...parsed, tree: stripInstances(parsed.tree) };
  // `example : Resource` builds a value; it states nothing.
  // `I.IsPrime` and `Mᵀ.PosDef` are claims about a variable, not types.
  const declared = new Set(splitBinders(binders).flatMap((b) => b.names));
  // A one-letter name (C.Pointed, G.IsAcyclic) is a variable too, even when the section declared it.
  const fieldOfVar = (v: string) => {
    if (!v.includes(".")) return false;
    const owner = v.slice(0, v.indexOf(".")).replace(/[ᵀᴴ]$/u, "");
    return declared.has(owner) || /^\p{L}[₀-₉']*$/u.test(owner);
  };
  // `Q` alone, for a proposition Q the theorem takes, is a claim: "Q holds".
  const named = concl.tree.k === "id" && (declared.has(concl.tree.v) || fieldOfVar(concl.tree.v));
  if (concl.tree.k === "id" && /^\p{Lu}/u.test(concl.tree.v) && !["True", "False"].includes(concl.tree.v) && !named) return null;
  const w: W = { vars: new Set(), once: new Set(), absorbed: new Set(), uses: new Set(), mathDebt: 0, unknown: 0 };
  statementVars = w.vars;
  setStatementNames(w.vars, undefined, undefined, wholeBinders(splitBinders(binders)));
  learnWhole(concl.tree);

  const groups: { names: string[]; ty: Node | undefined }[] = [];
  const hyps: Node[] = [];
  /** Names of the hypotheses' proofs: arguments to leave out of what is said. */
  const proofs = new Set<string>();
  const conditions: string[] = [];
  for (const b of splitBinders(binders)) {
    if (b.open === "[") {
      // [Fact p.Prime]: an assumption written as an instance.
      const fact = /^(?:\w+\s*:\s*)?Fact\s+(.+)$/.exec(b.type);
      if (fact) {
        const h = parseTerm(fact[1].replace(/^\((.*)\)$/, "$1"));
        if (!h || !h.complete) return null;
        hyps.push(h.tree);
        continue;
      }
      // Structure on a type: only properties a reader must check ("of characteristic zero") are said.
      const mm = /^([\w.]+)\s+([^\s]+)$/.exec(b.type);
      const cls = mm?.[1].replace(/^.*\./, "") ?? "";
      const words = CLASSES[cls];
      if (mm && words && !SKIP_CLASSES.test(cls) && !/^(a|an) /.test(words)) conditions.push(`${m(ident(mm[2]))} is ${words}`);
      continue;
    }
    if (!b.names.length || isTypeLike(b.type)) continue;
    // (h : ℚ), (H : Finset α): a name like a proof's, with a type that is no claim.
    const named = b.names.every((x) => /^h|^H|^_/.test(x)) && !(b.type.trim() in TYPE_WORDS) && !/^(Set|Finset|List|Multiset|Fin|Matrix|Polynomial|SimpleGraph)\b/.test(b.type.trim()) && !b.names.some((x) => usedAsData(x, type, b.type));
    // {hs} or (hμ): a proof Lean finds itself, or an object whose type it infers. Nothing to say about a proof.
    if (!b.type.trim()) {
      if (!named) for (const x of b.names) w.vars.add(x);
      else for (const x of b.names) proofs.add(x);
      continue;
    }
    const arrowsOnly = /→/.test(b.type) && !/[=≠<>≤≥∣∈∉⊆↔∧∨¬∀∃]/.test(b.type);
    // (fs : AnalyticOn ℂ f s): a property, whatever the name of its proof.
    const headName = /^([\w.]+)/.exec(b.type)?.[1] ?? "";
    const isClaim = !!vocabEntry(headName)?.claim || /^(Filter\.)?Tendsto$/.test(headName);
    // (x : ∀ i, π i): a family of objects, one for each i, not a claim about every i.
    const family = !named && !!familyType(b.type);
    if (!family && (named || isClaim || (!arrowsOnly && looksLikeProp(b.type)))) {
      const h = parseTerm(b.type);
      if (!h || !h.complete) return null;
      hyps.push(h.tree);
      // Only names that surely stand for proofs are dropped from arguments: `H₁ : SimpleGraph V` is a graph.
      if (isClaim || looksLikeProp(b.type) || b.names.every((x) => /^h/.test(x))) for (const x of b.names) proofs.add(x);
      continue;
    }
    for (const x of b.names) w.vars.add(x);
    const t = b.type ? parseTerm(b.type) : null;
    groups.push({ names: b.names, ty: t?.complete ? t.tree : undefined });
  }

  concl.tree = dropProofs(concl.tree, proofs);
  for (let k = 0; k < hyps.length; k++) hyps[k] = dropProofs(hyps[k], proofs);
  // A variable used once, with no condition on it, can read as "any …".
  const counts = new Map<string, number>();
  countNames(concl.tree, counts);
  for (const h of hyps) countNames(h, counts);
  for (const g of groups) for (const x of g.names) if ((counts.get(x) ?? 0) === 1) w.once.add(x);

  // ↑(m * n) = ↑m * ↑n: about the conversion between number types, which the words do not show.
  // Shown with the conversions marked, the two sides differ: that difference is the whole statement.
  const eq = concl.tree.k === "bin" && concl.tree.op === "=" ? concl.tree : null;
  const castsOnly = !!eq && latexOf(eq.l) === latexOf(eq.r);
  if (eq && castsOnly && termLatex(eq.l, true).latex === termLatex(eq.r, true).latex) return null;
  // Three or more conclusions are listed one per line rather than run together with "and".
  const parts = conj(concl.tree);
  const saidParts = parts.length >= 3 ? parts.map((x) => claim(x, w)) : null;
  const said = saidParts ? "" : claim(concl.tree, w);
  // A hypothesis that is itself an implication reads "A implies B", so the sentence keeps one "if … then".
  // A rule (∀ id, Checked id → Permit id) reads "for every id, B whenever A" for the same reason.
  // A → B → C has two premises: they are named together, in their order.
  const premises = (n: Node): { ps: Node[]; last: Node } => {
    const ps: Node[] = [];
    let cur = n;
    while (cur.k === "bin" && cur.op === "→") {
      ps.push(cur.l);
      cur = cur.r;
    }
    return { ps, last: cur };
  };
  const hyp = (h: Node): string => {
    if (h.k === "bin" && h.op === "→") {
      const { ps, last } = premises(h);
      // "p implies q", not "p holds implies q holds": the verb already says the claims are claims.
      const bare = (x: Node) => claim(x, w).replace(/ holds$/, "");
      return ps.length === 1 ? `${bare(ps[0])} implies ${bare(last)}` : `${list(ps.map(bare))} together imply ${bare(last)}`;
    }
    if (h.k === "bind" && h.q === "∀" && !h.bound && h.body.k === "bin" && h.body.op === "→") {
      for (const v of h.vars) w.vars.add(v);
      const who = typedNames(h.vars.filter((v) => v !== "_"), h.ty, w);
      const { ps, last } = premises(h.body);
      return `for every ${who}, ${claim(last, w)} whenever ${list(ps.map((x) => claim(x, w)))}`;
    }
    return claim(h, w);
  };
  const ifs = [...conditions, ...hyps.map(hyp)];
  // A long statement is set as lists, so it may carry more formulas than one sentence could.
  const rules = hyps.filter((h) => h.k === "bind" || (h.k === "bin" && h.op === "→")).length;
  const listed = !!saidParts || ifs.length >= 4 || rules > 0 || (ifs.length >= 2 && ifs.join(" ").replace(/\$[^$]*\$/g, "xx").length > (ifs.length === 2 ? 130 : 90));
  const room = listed ? MAX_DEBT + 3 * Math.max(0, ifs.length + (saidParts?.length ?? 1) - 3) : MAX_DEBT;
  if (w.unknown > 0) return null;
  // The objects' own formulas ("$f$ in $W \longrightarrow X$") are not counted against the sentence.
  const debt = w.mathDebt;

  // (n : ℕ) (m : ℕ) reads as "natural numbers n and m", not "natural number n and natural number m".
  const merged: { names: string[]; ty: Node | undefined; key: string }[] = [];
  for (const g of groups) {
    const names = g.names.filter((x) => !w.absorbed.has(x));
    if (!names.length) continue;
    const key = g.ty ? latexOf(g.ty) : "";
    const last = merged[merged.length - 1];
    if (last && last.key === key && key) last.names.push(...names);
    else merged.push({ names, ty: g.ty, key });
  }
  const intro = merged.map((g) => typedNames(g.names, g.ty, w));
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  if (castsOnly) return displayed(concl.tree, intro, ifs, w, true);
  if (debt > room) return displayed(concl.tree, intro, ifs, w);
  if (listed) {
    // "For any …, suppose" / bullets / "Then" / bullets: one fact per line.
    const items = (xs: string[]) => xs.map((x) => `\n• ${cap(x)}`).join("");
    let text = intro.length ? `For any ${list(intro)}` : "";
    if (ifs.length) text += `${text ? ", suppose" : "Suppose"}${ifs.length >= 2 ? ":" : ""}${ifs.length >= 2 ? items(ifs) : ` ${ifs[0]}.`}`;
    text += saidParts ? `\nThen all of these hold:${items(saidParts)}` : `\nThen ${said}.`;
    return { text: tidy(text.replace(/^\n/, "")), uses: [...w.uses] };
  }
  let text = "";
  if (intro.length) text += `For any ${list(intro)}, `;
  if (ifs.length) text += `if ${list(ifs)}, then `;
  text += said;
  text = cap(text);
  if (!/[.?!]$/.test(text)) text += ".";
  return { text: tidy(text), uses: [...w.uses] };
}

/**
 * A statement that is mostly formula, set the way a paper sets an identity: the objects and the
 * hypotheses in words, then the conclusion as a displayed formula. Only when the formula was read
 * completely (no piece left as code); otherwise there is no plain reading.
 */
function displayed(concl: Node, intro: string[], ifs: string[], w: W, casts = false): PlainReading | null {
  const f = casts ? termLatex(concl, true) : termLatex(strip(concl));
  if (!f.clean || !f.latex.trim() || w.unknown > 0) return null;
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  let lead = intro.length ? `For any ${list(intro)}` : "";
  if (ifs.length >= 2) lead += `${lead ? ", suppose:" : "Suppose:"}${ifs.map((x) => `\n• ${cap(x)}`).join("")}\nThen`;
  else if (ifs.length === 1) lead += `${lead ? ", if" : "If"} ${ifs[0]}, then`;
  else lead += lead ? ", we have" : "We have";
  const note = casts ? "\nHere $\\uparrow$ marks Lean's conversion of a value to another type (a bundled map to a function, a number to a larger number system)." : "";
  return { text: tidy(`${lead}\n$$${f.latex}$$${note}`), uses: [...w.uses], display: true };
}

/**
 * A definition in plain words: what it takes and gives, and its value when that is short.
 * "Takes a polynomial $p$ and gives a polynomial." Null when nothing plain can be said.
 */
export function plainDefinition(kind: string, name: string, binders: string, type: string, body: string): PlainReading | null {
  if (kind === "structure" || kind === "class") return plainStructure(kind, name, body);
  if (kind === "inductive") return plainInductive(name, binders, type, body);
  if (kind !== "def" && kind !== "abbrev") return null;
  const w: W = { vars: new Set(), once: new Set(), absorbed: new Set(), uses: new Set(), mathDebt: 0, unknown: 0 };
  statementVars = w.vars;
  setStatementNames(w.vars, undefined, undefined, wholeBinders(splitBinders(binders)));
  const inputs: string[] = [];
  const leads: string[] = [];
  const argNames: string[] = [];
  for (const b of splitBinders(binders)) {
    if (b.open !== "(" || !b.names.length || isTypeLike(b.type)) continue;
    const t = b.type ? parseTerm(b.type) : null;
    for (const x of b.names) w.vars.add(x);
    argNames.push(...b.names);
    const said = typedNames(b.names, t?.complete ? t.tree : undefined, w);
    inputs.push(said);
    // "For a buffer $s$" but "For natural numbers $n$ and $a$".
    leads.push(b.names.length === 1 ? `${article(said.replace(/\$/g, ""))} ${said}` : said);
  }
  const short = name.replace(/^.*\./, "");
  const value = body.replace(/^\s*:=\s*/, "").trim();
  if (value && !/^by\b|\bmatch\b|\n\s*\||^fun\b.*\bmatch\b/.test(value) && value.length <= 200) {
    const v = parseTerm(value);
    if (v?.complete) {
      const before = w.mathDebt;
      const said = /[=<>≤≥∣∧∨¬∀∃↔]/.test(value) && looksLikeProp(value) ? claim(v.tree, w) : noun(v.tree, w);
      if (w.unknown === 0 && w.mathDebt - before <= MAX_DEBT) {
        const call = argNames.length ? m(`\\mathrm{${short.replace(/_/g, "\\_")}}(${argNames.map(ident).join(", ")})`) : `${m(`\\mathrm{${short.replace(/_/g, "\\_")}}`)}`;
        const prop = looksLikeProp(value) && /[=<>≤≥∣∧∨¬∀∃↔]/.test(value);
        const lead = leads.length ? `For ${list(leads)}, ` : "";
        return { text: tidy(`${lead}${call} ${prop ? "holds when" : "is"} ${said}.`.replace(/^./, (c) => c.toUpperCase())), uses: [...w.uses] };
      }
    }
  }
  const t = type ? parseTerm(type) : null;
  const lead = leads.length ? `For ${list(leads)}, ` : "";
  const call = argNames.length ? m(`\\mathrm{${short.replace(/_/g, "\\_")}}(${argNames.map(ident).join(", ")})`) : m(`\\mathrm{${short.replace(/_/g, "\\_")}}`);
  // A record built field by field: `{ s with queued := s.queued + 1 }`, or a `where` body.
  const rec = recordParts(value);
  if (rec) {
    const before = w.unknown;
    const changes = rec.fields.map(([f, e]) => fieldPhrase(f, e, rec.base, w));
    if (changes.every(Boolean) && w.unknown === before) {
      const kind = (t?.complete ? typeNoun(t.tree, false, w) : null) ?? "structure";
      // "the labelled transition system whose states are …, whose labels are …, and whose steps are …"
      const tr = rec.fields.length === 1 && rec.fields[0][0] === "Tr";
      const what = rec.base
        ? `${m(ident(rec.base))} with ${list(changes as string[])}`
        : tr
          ? `the ${kind.replace(/ and whose labels/, ", whose labels")}, and ${changes[0]}`
          : `the ${kind} where ${list(changes as string[])}`;
      return { text: tidy(`${lead}${call} is ${what}.`.replace(/^./, (c) => c.toUpperCase())), uses: [...w.uses] };
    }
  }
  const out = t?.complete ? typeNoun(t.tree, false, w) : null;
  if (!inputs.length && !out) return null;
  const gives = out ? `gives ${article(out)} ${out}` : "gives a value";
  return { text: tidy(inputs.length ? `Takes ${list(inputs.map((x) => `${article(x.replace(/\$/g, ""))} ${x}`))} and ${gives}.` : `${gives.charAt(0).toUpperCase()}${gives.slice(1)}.`), uses: [...w.uses] };
}

const COUNT_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight"];

/** A structure in words: "A buffer has three fields: `queued`, `forwarded` and `received`, each a natural number." */
/** `Head args` with a head that may be a property or a type (not a variable, not a known kind of type). */
function unsureFamily(n: Node): boolean {
  while (n.k === "bind" && n.q === "∀") n = n.body;
  while (n.k === "wrap" && n.l === "(") n = n.e;
  let head: Node = n;
  while (head.k === "app") head = head.f;
  if (head.k !== "id") return false;
  const last = head.v.replace(/^.*\./, "");
  return !/^(List|Set|Finset|Multiset|Option|Array|Fin|Matrix|Polynomial|Submodule|Subgroup|Ideal|Filter|Measure|Type|Prop|ℝ|ℕ|ℤ|ℚ|ℂ|Bool|String)$/.test(last) && !/^[\p{L}][₀-₉'\d]*$/u.test(last);
}

/** Whether a type, after its `∀ x,` and `P →` steps, ends in a relation (`=`, `≤`, `↔`, `∈`, …), `¬` or `∃`: a fact. */
function endsInRelation(n: Node): boolean {
  if (n.k === "wrap" && n.l === "(") return endsInRelation(n.e);
  if (n.k === "bind") return n.q === "∀" ? endsInRelation(n.body) : n.q === "∃" || n.q === "∃!";
  if (n.k === "bin") return n.op === "→" ? endsInRelation(n.r) : ["=", "≠", "<", "≤", ">", "≥", "∈", "∉", "⊆", "⊂", "∣", "↔", "∧", "∨"].includes(n.op);
  return n.k === "un" && n.op === "¬";
}

/**
 * The fields of a structure's body, one string each: comments and `deriving`/`extends` lines dropped, a field
 * whose type goes on over more lines joined into one, and the constructor's name (`mk ::`) skipped.
 */
function structureFields(body: string): string[] {
  const out: string[] = [];
  let indent = -1;
  for (const raw of body.replace(/^\s*where\b/, "").replace(/\/-[\s\S]*?-\//g, "").split("\n")) {
    const line = raw.replace(/--.*$/, "");
    const t = line.trim();
    if (!t) continue;
    if (/^(deriving|extends)\b/.test(t) || /^[\w']+\s*::$/.test(t)) {
      indent = -1;
      continue;
    }
    const ind = line.length - line.trimStart().length;
    if (out.length && indent >= 0 && ind > indent) out[out.length - 1] += ` ${t}`;
    else {
      out.push(t);
      indent = ind;
    }
  }
  return out;
}

/** `a b : T`, `(a : T)`, `f {x} (h : P x) : Q x`, `n : ℕ := 0`: names, arguments and type of one field. */
function splitField(t: string): { names: string[]; args: string; type: string } | null {
  let s = t.trim();
  if (s.startsWith("(") && s.endsWith(")")) s = s.slice(1, -1).trim();
  let depth = 0;
  let colon = -1;
  let assign = s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if ("([{⦃⟨".includes(c)) depth++;
    else if (")]}⦄⟩".includes(c)) depth = Math.max(0, depth - 1);
    else if (depth === 0 && c === ":" && s[i + 1] === "=") {
      assign = i;
      break;
    } else if (depth === 0 && c === ":" && colon < 0 && s[i + 1] !== ":" && s[i - 1] !== ":") colon = i;
  }
  if (colon < 0 || colon > assign) return null;
  const head = s.slice(0, colon).trim().replace(/^(protected|private)\s+/, "");
  const m = /^([\p{L}_][\p{L}\p{N}_'₀-₉]*(?:\s+[\p{L}_][\p{L}\p{N}_'₀-₉]*)*)\s*([({[⦃][\s\S]*)?$/u.exec(head);
  const type = s.slice(colon + 1, assign).trim();
  if (!m || !type) return null;
  const names = m[1].split(/\s+/);
  if (m[2] && names.length > 1) return null;
  return { names, args: m[2]?.trim() ?? "", type };
}

function plainStructure(kind: string, name: string, body: string): PlainReading | null {
  const w: W = { vars: new Set(), once: new Set(), absorbed: new Set(), uses: new Set(), mathDebt: 0, unknown: 0 };
  statementVars = w.vars;
  setStatementNames(w.vars);
  const fields: { names: string[]; what: string }[] = [];
  for (const t of structureFields(body)) {
    const f = splitField(t);
    if (!f) return null;
    let type = f.type;
    // A field with its own arguments (`ha (i : range m) : a i ≥ 2`) is a fact about every such argument: Lean
    // reads it as `ha : ∀ (i : range m), a i ≥ 2`. A function field with arguments is too much for a line.
    if (f.args) {
      if (!looksLikeProp(type)) return null;
      type = `∀ ${f.args}, ${type}`;
    }
    const ty = parseTerm(type);
    if (!ty?.complete) return null;
    // A type first (Vertices → Vertices → Prop is a relation, not a fact); a proposition is a proof of it.
    // `∀ p, p ≠ b → (b.shaves p ↔ …)` is a fact for every p, not a family of functions.
    const fact = ty.tree.k === "bind" && endsInRelation(ty.tree);
    // `∀ s, lts.DeterministicState s` is a fact if DeterministicState is a property, a family of objects if it is a
    // structure: the text alone cannot tell, so the structure gets no reading rather than a guess.
    if (!fact && ty.tree.k === "bind" && ty.tree.q === "∀" && unsureFamily(ty.tree.body)) return null;
    const what = (fact ? null : typeNoun(ty.tree, false, w)) ?? (looksLikeProp(type) ? `a proof that ${claim(ty.tree, w)}` : null);
    if (!what) return null;
    const names = f.names;
    // `total s μ : ∃ s', lts.Tr s μ s'`: the later names are arguments of one field, not fields.
    if (names.slice(1).some((x) => new RegExp(`(?<![\\p{L}\\p{N}_'])${x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_'])`, "u").test(type))) return null;
    const last = fields[fields.length - 1];
    if (last && last.what === what) last.names.push(...names);
    else fields.push({ names, what });
  }
  const total = fields.reduce((k, f) => k + f.names.length, 0);
  if (!total || total > 8 || w.unknown > 0) return null;
  const code = (xs: string[]) => list(xs.map((x) => `\`${x}\``));
  const a = (what: string) => (/^a proof\b/.test(what) ? what : `${article(what.replace(/\$/g, ""))} ${what}`);
  const parts = fields.map((f) => (f.names.length > 1 ? `${code(f.names)}, each ${a(f.what)}` : `${code(f.names)}, ${a(f.what)}`));
  const noun = link(nameWords(name), name);
  w.uses.add(name);
  const what = kind === "class" ? `${article(nameWords(name))} ${noun} structure on a type` : `${article(nameWords(name))} ${noun}`;
  const said = fields.length === 1 ? parts[0] : parts.join("; ");
  return { text: tidy(`${what.replace(/^./, (c) => c.toUpperCase())} has ${total === 1 ? "one field" : `${COUNT_WORDS[total]} fields`}: ${said}.`), uses: [...w.uses] };
}

/**
 * The constructors of an inductive type, one string each: split at every `|` outside brackets, so
 * `| leaf | node (l r : T)` on one line gives two; an absolute value (`|x| < 1`, no space inside its bars)
 * stays whole.
 */
function constructorCases(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if ("([{⦃⟨".includes(c)) depth++;
    else if (")]}⦄⟩".includes(c)) depth = Math.max(0, depth - 1);
    else if (c === "|" && depth === 0 && (i === 0 || /\s/.test(body[i - 1])) && (i + 1 === body.length || /\s/.test(body[i + 1]))) {
      out.push(body.slice(start, i));
      start = i + 1;
    }
  }
  out.push(body.slice(start));
  return out;
}

/**
 * An inductive type in words. A list of plain values reads "An event is one of: `arrive` or `transmit`";
 * a relation reads by its rules: "`RouterStep` holds by one of two rules: `receive`, when …; or `send`, when …".
 */
function plainInductive(name: string, binders: string, type: string, body: string): PlainReading | null {
  const w: W = { vars: new Set(), once: new Set(), absorbed: new Set(), uses: new Set(), mathDebt: 0, unknown: 0 };
  statementVars = w.vars;
  setStatementNames(w.vars);
  // Parameters that are properties (Permit : ℕ → Prop): `Permit flow` in a rule is a condition.
  const props = new Set<string>();
  for (const b of splitBinders(binders)) for (const x of b.names) {
    w.vars.add(x);
    if (/(^|→)\s*Prop\s*$/.test(b.type ?? "")) props.add(x);
  }
  const short0 = name.replace(/^.*\./, "");
  // A hypothesis: a proposition, a property parameter applied, a step of a system, a recursive use, or a name like h or ih.
  const isCondition = (t: string, names: string[]) => {
    const head = t.trim().split(/\s+/)[0].replace(/^\(/, "");
    return looksLikeProp(t) || props.has(head) || head === short0 || head.endsWith(`.${short0}`) || /\.(Tr|MTr)\b/.test(t) || names.every((x) => /^(h|ih|hyp)/.test(x));
  };
  // Rules often use variables Lean binds automatically (s1, μ, s'): short lowercase names are variables.
  for (const t of body.matchAll(/(?<![\p{L}\p{N}_'.])([a-zα-ω][a-zα-ω]?[\p{N}₀-₉']*)(?![\p{L}\p{N}_'.])/gu)) w.vars.add(t[1]);
  const cases = constructorCases(body.replace(/^\s*where\b/, "").replace(/\n\s*deriving[\s\S]*$/, ""))
    .map((c) => c.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  // A list of plain values can be long (twelve candidates); rules and constructors with arguments, at most eight.
  if (!cases.length || cases.length > 16) return null;
  const short = name.replace(/^.*\./, "");
  const heads = cases.map((c) => /^([\p{L}_][\p{L}\p{N}_']*)/u.exec(c)?.[1] ?? "");
  if (heads.some((h) => !h)) return null;
  // Plain values, no arguments: an enumeration.
  if (cases.every((c, i) => c === heads[i])) {
    w.uses.add(name);
    const noun = link(nameWords(name), name);
    return { text: tidy(`${article(nameWords(name)).replace(/^./, (c) => c.toUpperCase())} ${noun} is one of: ${list(heads.map((h) => `\`${h}\``), "or")}.`), uses: [...w.uses] };
  }
  if (cases.length > 8) return null;
  // A data type whose constructors take arguments: each constructor with what it is built from.
  // `| node (l r : Tree) (v : ℕ)` reads "`node`, from `l` and `r`, each a tree, and `v`, a natural number".
  if (!/Prop\s*$/.test(type.trim())) {
    const ways: string[] = [];
    for (let i = 0; i < cases.length; i++) {
      const rest = cases[i].slice(heads[i].length).trim();
      const groups = /^((?:[({⦃][^(){}]*(?:\([^()]*\)[^(){}]*)*[)}⦄]\s*)*)/.exec(rest)?.[1] ?? "";
      const after = rest.slice(groups.length).trim();
      const parts: string[] = [];
      let read = !after || after.startsWith(":");
      // Arguments given as arrows after the colon (`| step : Program r → Gate r → Program (r + 1)`) are not named.
      if (after.startsWith(":") && parseTerm(after.slice(1))?.tree.k === "bin" && /→/.test(after)) read = false;
      for (const b of read ? splitBinders(groups) : []) {
        if (b.open !== "(") continue;
        const t = b.type ? parseTerm(b.type) : null;
        const what = t?.complete ? typeNoun(t.tree, false, w) ?? (looksLikeProp(b.type ?? "") ? `a proof that ${claim(t.tree, w)}` : null) : null;
        if (!what) {
          read = false;
          break;
        }
        const named = list(b.names.map((x) => `\`${x}\``));
        const a = /^a proof\b/.test(what) ? what : `${article(what.replace(/\$/g, ""))} ${what}`;
        parts.push(b.names.length > 1 ? `${named}, each ${a}` : `${named}, ${a}`);
      }
      ways.push(read && parts.length ? `\`${heads[i]}\`, from ${parts.length > 1 ? `${parts.slice(0, -1).join("; ")}; and ${parts[parts.length - 1]}` : parts[0]}` : `\`${heads[i]}\``);
    }
    if (w.unknown > 0 || w.mathDebt > 3 * MAX_DEBT) return null;
    w.uses.add(name);
    const noun = link(nameWords(name), name);
    const how = ways.length === 1 ? `is built one way: ${ways[0]}` : `is built in one of ${COUNT_WORDS[ways.length] ?? ways.length} ways: ${ways.slice(0, -1).join("; ")}; or ${ways[ways.length - 1]}`;
    return { text: tidy(`${article(nameWords(name)).replace(/^./, (c) => c.toUpperCase())} ${noun} ${how}.`), uses: [...w.uses] };
  }
  // A relation (its type ends in Prop): when each rule applies.
  if (/Prop\s*$/.test(type.trim())) {
    const rules: string[] = [];
    for (let i = 0; i < cases.length; i++) {
      const rest = cases[i].slice(heads[i].length);
      const groups = /^\s*((?:[({⦃][^(){}]*(?:\([^()]*\)[^(){}]*)*[)}⦄]\s*)*)/.exec(rest)?.[1] ?? "";
      const conds: string[] = [];
      let unread = false;
      for (const b of splitBinders(groups)) {
        if (b.type && isCondition(b.type, b.names)) {
          const t = parseTerm(b.type);
          if (t?.complete) conds.push(claim(t.tree, w));
          else unread = true;
        } else for (const x of b.names) w.vars.add(x);
      }
      // Conditions written as arrows after the colon: `| here : s ∈ Q → MustReach lts Q s`.
      const after = rest.slice(groups.length).trim();
      if (after.startsWith(":")) {
        const t = parseTerm(after.slice(1));
        // Conditions too involved to read: name the rule and say no more about it.
        if (!t?.complete) {
          rules.push(`\`${heads[i]}\``);
          continue;
        }
        let cur = t.tree;
        while (cur.k === "bin" && cur.op === "→") {
          conds.push(claim(cur.l, w));
          cur = cur.r;
        }
      }
      if (unread) {
        rules.push(`\`${heads[i]}\``);
        continue;
      }
      rules.push(conds.length ? `\`${heads[i]}\`, when ${list(conds)}` : `\`${heads[i]}\`, with no condition`);
    }
    if (w.unknown > 0 || w.mathDebt > 3 * MAX_DEBT) return null;
    const many = rules.length > 1;
    return {
      text: tidy(`\`${short}\` holds by ${many ? `one of ${COUNT_WORDS[rules.length] ?? rules.length} rules` : "one rule"}: ${many ? `${rules.slice(0, -1).join("; ")}; or ${rules[rules.length - 1]}` : rules[0]}.`),
      uses: [...w.uses],
    };
  }
  return null;
}

/** `{ s with f := e, … }`, or a `where` body (`f := e` per line): the base and the fields set. */
function recordParts(value: string): { base: string | null; fields: [string, string][] } | null {
  const upd = /^\{\s*([\w.']+)\s+with\s+([\s\S]*)\}$/.exec(value);
  const inner = upd ? upd[2] : /^[\w']+\s*:=/.test(value) ? value : null;
  if (inner === null) return null;
  let pieces: string[];
  if (upd) {
    pieces = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < inner.length; i++) {
      const c = inner[i];
      if ("([{⟨".includes(c)) depth++;
      else if (")]}⟩".includes(c)) depth--;
      else if (c === "," && depth === 0) {
        pieces.push(inner.slice(start, i));
        start = i + 1;
      }
    }
    pieces.push(inner.slice(start));
  } else pieces = inner.split(/\n(?=\s*[\w']+\s*:=)/);
  const fields: [string, string][] = [];
  for (const piece of pieces.map((x) => x.trim()).filter(Boolean)) {
    const f = /^([\w']+)\s*:=\s*([\s\S]+)$/.exec(piece);
    if (!f) return null;
    fields.push([f[1], f[2].replace(/\s+/g, " ").trim()]);
  }
  return fields.length && fields.length <= 6 ? { base: upd ? upd[1] : null, fields } : null;
}

/** One field of a record in words: "queued increased by 1", "the steps those allowed by RouterStep(…)". */
function fieldPhrase(f: string, e: string, base: string | null, w: W): string | null {
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (base) {
    const step = new RegExp(`^${esc(base)}\\.${esc(f)}\\s*([+-])\\s*(.+)$`).exec(e);
    const k = step ? parseTerm(step[2]) : null;
    if (step && k?.complete) return `${link(f, f)} ${step[1] === "+" ? "increased" : "decreased"} by ${noun(k.tree, w)}`;
  }
  const t = parseTerm(e);
  if (!t?.complete) return null;
  // The step relation of a transition system: which steps it allows.
  if (f === "Tr") return `whose steps are those given by ${noun(t.tree, w)}`;
  return `${link(f, f)} is ${noun(t.tree, w)}`;
}

function tidy(s: string): string {
  return s.replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/ ,/g, ",").replace(/\ba an\b/g, "an").trim();
}

/**
 * One proposition in plain words, for a step of a proof: "$p$ is prime", "r can take one step from s to t".
 * Null when it would carry too much math to be worth it, so the caller keeps its own reading.
 */
export function plainClaim(src: string, vars: Iterable<string> = []): PlainReading | null {
  const t = parseTerm(src);
  if (!t || !t.complete) return null;
  const w: W = { vars: new Set(vars), once: new Set(), absorbed: new Set(), uses: new Set(), mathDebt: 0, unknown: 0 };
  statementVars = w.vars;
  setStatementNames(w.vars);
  const said = claim(t.tree, w);
  if (w.unknown > 0 || w.mathDebt > 8 || !said || said.includes("\n")) return null;
  return { text: tidy(said), uses: [...w.uses] };
}

/** Mathlib's documentation page for a name (the site's search redirects to the entry). */
export function mathlibDocsUrl(fullName: string): string {
  return `https://leanprover-community.github.io/mathlib4_docs/find/?pattern=${encodeURIComponent(fullName)}#doc`;
}

/** Where a library name is explained, and the hover text for it: CSLib names open CSLib's source, the rest Mathlib's documentation. */
export function libraryLink(full: string, gloss: string): { href: string; tip: string } {
  if (full.startsWith("Cslib.LTS")) {
    return {
      href: "https://github.com/leanprover/cslib/blob/main/Cslib/Foundations/Semantics/LTS/Basic.lean",
      tip: `\`${full}\` (CSLib, labelled transition systems). ${gloss} Click to read its definition.`,
    };
  }
  return { href: mathlibDocsUrl(full), tip: `\`${full}\` (Mathlib). ${gloss} Click for its documentation.` };
}

/** The meaning of a library name for a hover card, and where its documentation is. */
export function nameInfo(name: string): { full: string; gloss: string } | null {
  const e = vocabEntry(name);
  if (e?.gloss) return { full: e.full ?? name, gloss: e.gloss };
  // A property from the older table of adjectives (Prime, Injective, …): its meaning in a line.
  const short = name.replace(/^.*\./, "");
  const words = PRED[name] ?? PRED[short];
  if (!words) return null;
  const known = PRED_GLOSS[short];
  return { full: PRED_FULL[short] ?? name, gloss: known ?? `The property of being ${words}.` };
}

/** Where the short names of common properties live in Mathlib. */
const PRED_FULL: Record<string, string> = table({
  Injective: "Function.Injective", Surjective: "Function.Surjective", Bijective: "Function.Bijective", Involutive: "Function.Involutive",
  Coprime: "Nat.Coprime", Monic: "Polynomial.Monic", Splits: "Polynomial.Splits", Nodup: "List.Nodup",
});

/** What the most common properties mean, said once for a hover card. */
const PRED_GLOSS: Record<string, string> = table({
  Prime: "$p$ is prime when $p \\ge 2$ and its only divisors are $1$ and $p$.",
  Even: "$n$ is even when $n = r + r$ for some $r$ (in ℕ or ℤ: divisible by $2$).",
  Odd: "$n$ is odd when $n = 2k + 1$ for some $k$.",
  Squarefree: "No square other than $1$ divides it.",
  Irreducible: "Not a unit, and not a product of two non-units.",
  Injective: "Different inputs give different outputs: $f(a) = f(b)$ implies $a = b$.",
  Surjective: "Every value is reached: for each $b$ there is an $a$ with $f(a) = b$.",
  Bijective: "Both injective and surjective: every value is reached exactly once.",
  Monotone: "Order-preserving: $a \\le b$ implies $f(a) \\le f(b)$.",
  Antitone: "Order-reversing: $a \\le b$ implies $f(b) \\le f(a)$.",
  StrictMono: "$a < b$ implies $f(a) < f(b)$.",
  Continuous: "Continuous everywhere: nearby inputs give nearby outputs.",
  Coprime: "Two numbers are coprime when their greatest common divisor is $1$.",
  IsCoprime: "$a$ and $b$ are coprime when $u a + v b = 1$ for some $u$, $v$.",
  Summable: "The series has a finite sum (it converges unconditionally).",
  IsUnit: "It has a multiplicative inverse.",
  Irrational: "Not equal to any fraction $p/q$.",
  Differentiable: "Differentiable at every point.",
  Monic: "Its leading coefficient is $1$.",
  BddAbove: "Some number is at least every element.",
  BddBelow: "Some number is at most every element.",
  Countable: "Its elements can be listed as a sequence (finitely or infinitely many).",
  Finite: "It has finitely many elements.",
  Infinite: "It has infinitely many elements.",
  Nonempty: "It has at least one element.",
  IsEmpty: "It has no elements.",
  Convex: "With any two points it contains the segment between them.",
  IsOpen: "Open: around each of its points it contains a small ball.",
  IsClosed: "Closed: it contains all its limit points.",
  IsCompact: "Compact: every open cover has a finite subcover (in ℝⁿ: closed and bounded).",
  Disjoint: "They have no element in common.",
  Nodup: "No element appears twice.",
});

export type { Entry };
export { VOCAB };
