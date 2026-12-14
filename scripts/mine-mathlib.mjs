#!/usr/bin/env node
/**
 * Learn Mathlib's notation and vocabulary from Mathlib itself, with no AI.
 *
 *   node scripts/mine-mathlib.mjs <path to a mathlib4 checkout> [commit]
 *
 * Writes two tables the translator reads:
 *
 * - src/data/mathlib-notation.json: every operator Mathlib declares with `infix`, `infixl`, `infixr`,
 *   `prefix`, `postfix` or a two-argument `notation` (`a " ↓∩ " b`), with its precedence, its
 *   associativity and the constant it stands for. The parser uses it to read operators it has no
 *   hand-written rule for, with the strength Lean gives them.
 * - src/data/mathlib-docs.json: the first sentence of the docstring of every definition, structure,
 *   class and inductive type, by full name. Hover cards use it to say what any library name means.
 *
 * Both are facts copied from the source, so they are only as good as Mathlib's own docstrings, and
 * they are refreshed by running this again on a newer checkout.
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.argv[2];
const commit = process.argv[3] ?? "";
if (!root) {
  console.error("usage: node scripts/mine-mathlib.mjs <mathlib4 checkout> [commit]");
  process.exit(1);
}
const out = new URL("../src/data/", import.meta.url);

function* leanFiles(dir) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) yield* leanFiles(p);
    else if (e.endsWith(".lean")) yield p;
  }
}

/** Lean's named precedences, as numbers. */
const PREC = { max: 1024, arg: 1023, lead: 1022, min: 10, "min1": 11 };
const prec = (s) => (s == null ? 0 : PREC[s] ?? (/^\d+$/.test(s) ? Number(s) : 0));

// A symbol, possibly decorated (`⊗ₜ`, `+ᵥ`), possibly with a ring in brackets left open (`⊗[`).
const SYMBOL = /^[^\p{L}\p{N}\s"`(),]+[ₐ-ₜᵢ-ᵪ₀-₉ᵒᵖˢᵐ]*$/u;

/** Every declaration of each symbol; the one most of Mathlib uses is kept (see `choose`). */
const seen = {};
function addOp(sym, entry, local) {
  const s = sym.trim();
  if (!s || !SYMBOL.test(s) || s.length > 6) return;
  // A `local` notation changes a symbol inside one file only (`local infixr:0 " ≫ "`): not the meaning a reader meets.
  if (local) return;
  // `=> r • m`: the right side is a term, not a constant to name.
  if (entry.name && !/\.|^\p{Lu}/u.test(entry.name)) delete entry.name;
  (seen[s] ??= []).push(entry);
}
/**
 * One entry per symbol. A symbol can be an infix operator in one part of Mathlib and a prefix or
 * postfix one in another (`M ∗ N`, the coproduct; `a∗`, the Kleene star): the infix reading is
 * kept when there is one, at the precedence most declarations give it, and the others are noted.
 */
function choose(entries) {
  const infix = entries.filter((e) => e.kind === "infix");
  const pool = infix.length ? infix : entries;
  const byPrec = new Map();
  for (const e of pool) byPrec.set(`${e.kind}:${e.prec}`, [...(byPrec.get(`${e.kind}:${e.prec}`) ?? []), e]);
  const best = { ...[...byPrec.values()].sort((a, b) => b.length - a.length)[0][0] };
  if (entries.some((e) => e.kind === "prefix") && best.kind !== "prefix") best.prefix = true;
  if (entries.some((e) => e.kind === "postfix") && best.kind !== "postfix") best.postfix = true;
  return best;
}
/** Operators from Lean's core library and Batteries, which Mathlib uses but does not declare. */
const CORE = {
  "<+:": { prec: 50, assoc: "l", kind: "infix", name: "List.IsPrefix" },
  "<:+": { prec: 50, assoc: "l", kind: "infix", name: "List.IsSuffix" },
  "<:+:": { prec: 50, assoc: "l", kind: "infix", name: "List.IsInfix" },
  "<+": { prec: 50, assoc: "l", kind: "infix", name: "List.Sublist" },
  "::": { prec: 67, assoc: "r", kind: "infix", name: "List.cons" },
  "<$>": { prec: 100, assoc: "r", kind: "infix", name: "Functor.map" },
  ">>=": { prec: 55, assoc: "l", kind: "infix", name: "Bind.bind" },
  "&&&": { prec: 65, assoc: "l", kind: "infix", name: "Prod.mk" },
  "<*>": { prec: 60, assoc: "l", kind: "infix", name: "Seq.seq" },
  "*>": { prec: 60, assoc: "l", kind: "infix", name: "SeqRight.seqRight" },
  "<*": { prec: 60, assoc: "l", kind: "infix", name: "SeqLeft.seqLeft" },
  "<|>": { prec: 20, assoc: "l", kind: "infix", name: "OrElse.orElse" },
  ">>": { prec: 60, assoc: "l", kind: "infix", name: "AndThen.andThen" },
};

const docs = {};
const DECL = /^(?:@\[[^\]]*\]\s*)*(?:(?:noncomputable|protected|private|partial|unsafe|nonrec)\s+)*(def|abbrev|structure|class|inductive|irreducible_def|class\s+inductive)\s+([^\s:({[]+)/;

let files = 0;
for (const file of leanFiles(join(root, "Mathlib"))) {
  files++;
  const src = readFileSync(file, "utf8");

  // Operators. One command per line is the Mathlib style; attributes and `scoped[NS]` may precede it.
  const opRe = /^(?:@\[[^\]]*\]\s*)?(?:(scoped(?:\[[\w.]+\])?|local)\s+)?(infixl|infixr|infix|prefix|postfix):(\w+)\s+"([^"]+)"\s*=>\s*([\w.'₀-₉]+)/gmu;
  for (const m of src.matchAll(opRe)) {
    const [, mod, kind, p, sym, name] = m;
    addOp(sym, { prec: prec(p), assoc: kind === "infixr" ? "r" : "l", kind: kind === "prefix" || kind === "postfix" ? kind : "infix", name }, mod === "local");
  }
  // notation:50 a " ⊆ " b => f a b   (two arguments around one symbol)
  // notation3:74 r:75 " •> " m:74 => …   and   notation3 A:67 " ↓∩ " B:67 => …
  const notRe = /^(?:@\[[^\]]*\]\s*)?(?:(scoped(?:\[[\w.]+\])?|local)\s+)?notation3?(?::(\w+))?\s+(\w+)(?::(\w+))?\s+"([^"]+)"\s+(\w+)(?::(\w+))?\s*=>\s*([\w.'₀-₉]+)?/gmu;
  for (const m of src.matchAll(notRe)) {
    const [, mod, p, , lp, sym, , rp, name] = m;
    const strength = prec(p) || Math.min(prec(lp), prec(rp)) || 50;
    // The right argument at the operator's own strength, the left one above it: right-associative.
    addOp(sym, { prec: strength, assoc: rp && prec(rp) <= strength && prec(lp) > strength ? "r" : "l", kind: "infix", ...(name ? { name } : {}) }, mod === "local");
  }

  // Docstrings of definitions, with the namespace they are declared in.
  const lines = src.split("\n");
  const scope = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const ns = /^namespace\s+([\w.']+)/.exec(line);
    if (ns) scope.push(...ns[1].split(".").map((x) => ({ ns: x })));
    const sec = /^(?:noncomputable\s+)?section\b\s*([\w.']*)/.exec(line);
    if (sec) scope.push({ sec: sec[1] || "" });
    const end = /^end\b\s*([\w.']*)/.exec(line);
    if (end) {
      const parts = end[1] ? end[1].split(".") : [""];
      for (let k = 0; k < parts.length && scope.length; k++) scope.pop();
    }
    if (!line.startsWith("/--")) continue;
    // The docstring runs to `-/`; the declaration follows it.
    let doc = line.slice(3);
    let j = i;
    while (!doc.includes("-/") && j + 1 < lines.length) doc += "\n" + lines[++j];
    doc = doc.slice(0, doc.indexOf("-/")).trim();
    let k = j + 1;
    let decl = "";
    while (k < lines.length && k <= j + 4) {
      decl += (decl ? " " : "") + lines[k].trim();
      if (DECL.test(decl)) break;
      if (!/^@\[|^\s*$/.test(lines[k])) break;
      k++;
    }
    const d = DECL.exec(decl);
    if (!d) continue;
    let name = d[2].replace(/^_root_\./, "");
    if (!d[2].startsWith("_root_.")) {
      const prefix = scope.filter((s) => s.ns).map((s) => s.ns);
      if (prefix.length) name = `${prefix.join(".")}.${name}`;
    }
    const first = firstSentence(doc);
    if (first) docs[name] = first;
  }
}

/** The first sentence, with Markdown links reduced to their text and at most 240 characters. */
function firstSentence(doc) {
  const flat = doc
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  if (!flat) return "";
  // A sentence ends at ". " that is not inside $…$ or `…` and not after "e.g" or "i.e".
  let inMath = false;
  let inCode = false;
  for (let i = 0; i < flat.length; i++) {
    const c = flat[i];
    if (c === "$") inMath = !inMath;
    else if (c === "`") inCode = !inCode;
    else if (c === "." && !inMath && !inCode && (flat[i + 1] === " " || i === flat.length - 1) && !/(e\.g|i\.e|cf|resp|etc)$/.test(flat.slice(Math.max(0, i - 4), i))) {
      return clip(flat.slice(0, i + 1));
    }
  }
  return clip(flat);
}
function clip(s) {
  return s.length > 240 ? `${s.slice(0, 237).replace(/\s+\S*$/, "")} …` : s;
}

const notation = { ...CORE };
for (const [s, entries] of Object.entries(seen)) notation[s] = choose(entries);
const sortKeys = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
writeFileSync(
  new URL("mathlib-notation.json", out),
  JSON.stringify({ commit, mined: Object.keys(notation).length, ops: sortKeys(notation) }, null, 1) + "\n",
);
writeFileSync(new URL("mathlib-docs.json", out), JSON.stringify({ commit, docs: sortKeys(docs) }) + "\n");
console.log(`${files} files: ${Object.keys(notation).length} operators, ${Object.keys(docs).length} docstrings (${relative(process.cwd(), root)})`);
