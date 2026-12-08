/**
 * A file's overview, written by rules (no AI): what it defines, what it proves and what it leaves
 * open, what it builds on, and the tactics a reader will meet, each with its meaning. Names are
 * written ⟦label|Name⟧ so the page links them.
 */
import { GLOSSARY, GLOSSARY_SYMBOLS } from "./glossary";

export interface OverviewDecl {
  name: string;
  fullName: string;
  kind: string;
  type: string;
  bodyTokens: string[];
  proofStyle: string;
}

export interface FileOverview {
  /** Sentences with ⟦label|Name⟧ links and $…$ math. */
  sentences: string[];
  /** Tactics used in the proofs, most used first, with what each does. */
  tactics: { name: string; proofs: number; meaning: string }[];
}

/** Words that are tactics (the glossary also explains keywords like `have` and symbols). */
const TACTIC_WORDS = new Set([
  "intro", "intros", "exact", "apply", "refine", "rw", "simp", "simp_all", "omega", "linarith", "nlinarith", "positivity", "norm_num",
  "ring", "field_simp", "decide", "native_decide", "aesop", "grind", "induction", "cases", "rcases", "obtain", "use", "constructor",
  "left", "right", "exists", "unfold", "by_cases", "by_contra", "contradiction", "exfalso", "specialize", "push_neg", "tauto", "ext",
  "funext", "gcongr", "rfl", "trivial", "assumption", "infer_instance", "calc",
]);

const NUMBERS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const word = (n: number) => (n < NUMBERS.length ? NUMBERS[n] : String(n));
const count = (n: number, one: string, many = `${one}s`) => `${word(n)} ${n === 1 ? one : many}`;

function names(ds: OverviewDecl[], max = 5): string {
  const shown = ds.slice(0, max).map((d) => `⟦\`${d.name.replace(/^.*\./, "")}\`|${d.fullName}⟧`);
  const more = ds.length - shown.length;
  if (more > 0) shown.push(`${more} more`);
  return shown.length <= 1 ? (shown[0] ?? "") : `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
}

/**
 * An import as a linked phrase: "Mathlib.FieldTheory.Finite.Basic" → [Mathlib: field theory, finite](docs page);
 * CSLib files link to their source. Lean's own core is left out.
 */
function library(imp: string): { key: string; text: string } | null {
  const parts = imp.split(".");
  const lib = parts[0];
  if (lib === "Init" || lib === "Lean" || lib === "Std") return null;
  if (lib === "Mathlib") {
    const url = `https://leanprover-community.github.io/mathlib4_docs/${parts.join("/")}.html`;
    if (imp === "Mathlib" || parts[1] === "Tactic") return { key: "Mathlib.Tactic", text: `[Mathlib's tactics](https://leanprover-community.github.io/mathlib4_docs/Mathlib/Tactic.html)` };
    const topic = parts
      .slice(1)
      .filter((p) => !/^(Basic|Defs|Lemmas)$/.test(p))
      .slice(-2)
      .map((p) => p.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase())
      .join(", ");
    return { key: imp, text: `[Mathlib: ${topic || "basics"}](${url})` };
  }
  if (lib === "Cslib") {
    const url = `https://github.com/leanprover/cslib/blob/main/${parts.join("/")}.lean`;
    if (parts.includes("LTS")) return { key: imp, text: `[CSLib: labelled transition systems](${url})` };
    const topic = parts.slice(1).filter((p) => !/^(Basic|Defs|Foundations)$/.test(p)).slice(-2).join(", ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
    return { key: imp, text: `[CSLib: ${topic}](${url})` };
  }
  return { key: imp, text: `\`${imp}\`` };
}

export function fileOverview(opts: {
  decls: OverviewDecl[];
  /** Full names of the declarations with a gap (sorry, admit). */
  gaps: Set<string>;
  imports: string[];
  /** Imports that are files of this repository (left out of "builds on"). */
  local?: Set<string>;
}): FileOverview {
  const { decls, gaps } = opts;
  const types = decls.filter((d) => ["structure", "inductive", "class"].includes(d.kind));
  const props = decls.filter((d) => (d.kind === "def" || d.kind === "abbrev") && /(^|→\s*)Prop\s*$/.test(d.type.trim()));
  const defs = decls.filter((d) => (d.kind === "def" || d.kind === "abbrev") && !props.includes(d));
  const results = decls.filter((d) => ["theorem", "lemma"].includes(d.kind));
  const examples = decls.filter((d) => d.kind === "example");
  const open = [...results, ...examples].filter((d) => gaps.has(d.fullName));

  const sentences: string[] = [];
  const made = [
    types.length ? `${count(types.length, "type")} (${names(types)})` : "",
    defs.length ? `${count(defs.length, "function")} (${names(defs)})` : "",
    props.length ? `${count(props.length, "property", "properties")} (${names(props)})` : "",
  ].filter(Boolean);
  if (made.length) sentences.push(`It defines ${made.length > 1 ? `${made.slice(0, -1).join(", ")} and ${made[made.length - 1]}` : made[0]}.`);

  if (results.length || examples.length) {
    const what = [results.length ? count(results.length, "theorem") : "", examples.length ? count(examples.length, "worked example") : ""].filter(Boolean).join(" and ");
    if (open.length === 0) sentences.push(`It states ${what}, all with a complete proof.`);
    else if (open.length === results.length + examples.length)
      sentences.push(`It states ${what}; none is proved yet: each proof is left as \`sorry\`${open.length > 1 ? ", ready to be filled in" : ""}.`);
    else sentences.push(`It states ${what}. ${open.length === 1 ? "One is" : `${word(open.length).replace(/^./, (c) => c.toUpperCase())} are`} left as \`sorry\` to be filled in: ${names(open, 4)}.`);
  }

  const seen = new Set<string>();
  const libs = opts.imports
    .filter((i) => !opts.local?.has(i))
    .map(library)
    .filter((x): x is { key: string; text: string } => !!x && !seen.has(x.key) && !!seen.add(x.key))
    .map((x) => x.text);
  if (libs.length > 4) libs.splice(4, libs.length - 4, `${libs.length - 4} more ${libs.length - 4 === 1 ? "file" : "files"}`);
  if (libs.length) sentences.push(`It builds on ${libs.length > 1 ? `${libs.slice(0, -1).join(", ")} and ${libs[libs.length - 1]}` : libs[0]}.`);

  const used = new Map<string, number>();
  for (const d of decls) {
    if (d.proofStyle !== "tactic") continue;
    for (const t of new Set(d.bodyTokens)) if (TACTIC_WORDS.has(t) && GLOSSARY[t]) used.set(t, (used.get(t) ?? 0) + 1);
  }
  const tactics = [...used]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 10)
    .map(([name, proofs]) => ({ name, proofs, meaning: GLOSSARY[name] }));
  return { sentences, tactics };
}

/** Symbols that only appear in proofs, not in statements a reader needs to understand. */
const PROOF_ONLY = new Set(["⊢", "·", "<|", "|>", "▸", "⟨"]);
const NUMBER_SETS = ["ℕ", "ℤ", "ℚ", "ℝ", "ℂ"];

/** The symbols of a statement a newcomer may not know, in the order they appear, with their meanings. */
export function symbolsIn(text: string, max = 8): { sym: string; meaning: string }[] {
  const found: { sym: string; at: number }[] = [];
  for (const sym of [...GLOSSARY_SYMBOLS, ...NUMBER_SETS]) {
    if (PROOF_ONLY.has(sym)) continue;
    const at = text.indexOf(sym);
    // A longer symbol (∃!, →+*) wins over the one it starts with.
    if (at >= 0 && !found.some((f) => f.at === at && f.sym.length >= sym.length)) {
      for (let i = found.length - 1; i >= 0; i--) if (found[i].at === at) found.splice(i, 1);
      found.push({ sym, at });
    }
  }
  // Nat, Int and Real written out mean the same as the symbols.
  for (const [word, sym] of [["Nat", "ℕ"], ["Int", "ℤ"], ["Real", "ℝ"]] as const) {
    const at = text.search(new RegExp(`(?<![\\w.])${word}(?![\\w.])`));
    if (at >= 0 && !found.some((f) => f.sym === sym)) found.push({ sym, at });
  }
  return found
    .sort((a, b) => a.at - b.at)
    .slice(0, max)
    .map(({ sym }) => ({ sym, meaning: GLOSSARY[sym] }));
}
