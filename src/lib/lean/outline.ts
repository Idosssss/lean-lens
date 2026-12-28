import { table } from "./table";
import { leanProse, leanToLatex, negateLean } from "./latex";
import { lemmaPhrase } from "./lemmas";
import { plainClaim } from "./words";

/**
 * A proof in words, read from its tactics (or its term) by rules, with no AI.
 *
 * Each step says what a paper would say, with the facts it uses: "Suppose, for contradiction, that
 * $n > p$." · "Then $p \mid n!$, since $0 < p$ and $n > p$ (`dvd_factorial`)." To do that the
 * writer keeps track, as it goes, of the goal still to be proved and of the named facts available
 * (the theorem's hypotheses, each `have`, each `obtain`), and it groups a tactic that spans several
 * lines into one step. Anything it cannot read stays as a short generic step, never a guess.
 */

/**
 * What a step is for a reader: a mathematical move (a claim, a witness, a case split, a key lemma),
 * plumbing Lean needs but a paper would not write (rewriting, simplifying, casts, introducing
 * names), a goal closed by automation, or a gap.
 */
export type StepKind = "step" | "plumbing" | "automation" | "missing";

export interface OutlineStep {
  /** Source line number. */
  line: number;
  /** Nesting: 0 for the main proof, 1 inside a case (·), and so on. */
  depth: number;
  /** The step in words, with $…$ math. */
  text: string;
  kind: StepKind;
  /** The tactic that closed this step or claim by automation, if one did (e.g. "nlinarith"). */
  auto?: string;
}

/** What the writer may know about the theorem and its file. */
export interface ProseContext {
  /** The theorem itself: its binders (hypotheses become named facts) and its statement (the first goal). */
  decl?: { binders: string; type: string };
  /** Another declaration of the same file, by name: lets `obtain ⟨p, hp⟩ := lemma x` say what p and hp are. */
  lookup?: (name: string) => { binders: string; type: string; kind?: string } | undefined;
}

/** Tactics that close a goal by search or decision procedure: correct, but no idea to read. */
const AUTOMATION = new Set([
  "omega", "linarith", "nlinarith", "polyrith", "positivity", "ring", "ring_nf", "decide", "native_decide", "simp_all",
  "aesop", "grind", "tauto", "gcongr", "fun_prop", "continuity", "measurability", "bound", "norm_num", "field_simp", "nlinarith!",
]);

/** Moves a paper would write down too. Everything else that is not automation or sorry is plumbing. */
const MATH_MOVES = new Set([
  "obtain", "rcases", "use", "exists", "existsi", "constructor", "left", "right", "exact", "exacts", "apply", "have", "haveI",
  "replace", "suffices", "calc", "induction", "induction'", "cases", "cases'", "rcases'", "match", "by_contra", "by_contra!",
  "by_cases", "exfalso", "set", "let", "ext", "funext", "contrapose", "contrapose!", "filter_upwards", "refine", "refine'", "intro", "rintro",
]);

/** The kind of a single tactic, and the automation that closed it if any. */
export function stepKind(raw: string): { kind: StepKind; auto?: string } {
  const s = raw.replace(/\s*<;>.*$/, "").replace(/\s*--.*$/, "").trim();
  const word = /^[\w!?']+/.exec(s)?.[0] ?? "";
  const rest = s.slice(word.length).trim();
  if (word === "sorry" || word === "admit") return { kind: "missing" };
  if (AUTOMATION.has(word)) {
    // `simp`-like closers with explicit lemmas are rewriting, not search.
    if ((word === "norm_num" || word === "field_simp") && /\bat\b/.test(rest)) return { kind: "plumbing" };
    return { kind: "automation", auto: word };
  }
  if (MATH_MOVES.has(word)) {
    if ((word === "exact" || word === "apply") && /^[a-z]\w*$/.test(rest)) return { kind: "plumbing" }; // `exact h`
    if ((word === "intro" || word === "rintro") && !rest) return { kind: "plumbing" };
    const auto = /:=\s*by\s+([\w!]+)\s*$/.exec(rest)?.[1];
    return auto && AUTOMATION.has(auto) ? { kind: "step", auto } : { kind: "step" };
  }
  if (/^_\s*[=≤<≥]/.test(s)) {
    const auto = /:=\s*by\s+([\w!]+)/.exec(s)?.[1];
    return auto && AUTOMATION.has(auto) ? { kind: "step", auto } : { kind: "step" };
  }
  return { kind: "plumbing" };
}

const CLOSERS: Record<string, string> = table({
  omega: "integer arithmetic", linarith: "linear arithmetic", nlinarith: "non-linear arithmetic", polyrith: "polynomial arithmetic",
  positivity: "positivity", ring: "algebra", ring_nf: "algebra", field_simp: "clearing denominators", norm_num: "computation",
  decide: "direct computation", native_decide: "compiled computation (which trusts the compiler)", simp: "simplification",
  simp_all: "simplification", aesop: "automatic search", grind: "automatic reasoning", tauto: "propositional logic", trivial: "triviality",
  rfl: "definition", assumption: "an assumption", contradiction: "a contradiction among the hypotheses", exact_mod_cast: "a cast-adjusted fact",
  norm_cast: "removing casts", push_cast: "moving casts", gcongr: "comparing term by term", infer_instance: "instance search",
  fun_prop: "function properties", continuity: "continuity", measurability: "measurability", decide_eq_true: "computation", bound: "bounds",
});

/* ---------------- Reading formulas ---------------- */

const formula = (s: string) => {
  const t = leanToLatex(s.trim());
  return t.confidence > 0.4 && t.latex ? `$${t.latex}$` : `\`${s.trim().slice(0, 60)}\``;
};

/** A proposition as words with $…$ math, or the code when the rules cannot read it. */
/** The theorem's variables while its proof is read, so the plain reader does not take them for library names. */
let proofVars: Set<string> = new Set();

const sentence = (s: string) => {
  // The plain reader first (it knows library words like "can take one step"); the formula reader otherwise.
  const p = plainClaim(s.trim(), proofVars);
  if (p) return p.text;
  const t = leanProse(s.trim());
  return t.confidence > 0.4 && t.latex ? t.latex : `\`${s.trim().slice(0, 60)}\``;
};

const code = (s: string) => `\`${s.trim().replace(/\.(mp|mpr|1|2|symm|out)$/, "").replace(/^.*\./, "").slice(0, 40)}\``;

/** Splits at top-level commas: "a, ⟨b, c⟩, d" → ["a", "⟨b, c⟩", "d"]. */
function topSplit(s: string, sep = ","): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if ("([{⟨".includes(ch)) depth++;
    if (")]}⟩".includes(ch)) depth--;
    if (ch === sep && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Arguments of an application at top level: `f (a + 1) b` → ["f", "(a + 1)", "b"]. */
function words(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s.trim()) {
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

const unwrap = (s: string) => {
  let t = s.trim();
  while (/^\(.*\)$/.test(t) && balanced(t.slice(1, -1))) t = t.slice(1, -1).trim();
  return t;
};

function balanced(s: string): boolean {
  let d = 0;
  for (const ch of s) {
    if ("([{⟨".includes(ch)) d++;
    if (")]}⟩".includes(ch)) d--;
    if (d < 0) return false;
  }
  return d === 0;
}

/** The top-level ∃ of a statement: its variables and the conjuncts of its body. */
function splitExists(goal: string): { vars: string[]; parts: string[] } | null {
  const m = /^∃\s*(.+?),\s*(.+)$/.exec(unwrap(goal));
  if (!m) return null;
  // ∃ (j : ℕ) (_ : j < k), P: groups named _ or h… are conditions the witness satisfies, not variables.
  const groups = [...m[1].matchAll(/\(([^():]+):([^()]*(?:\([^()]*\)[^()]*)*)\)/g)];
  if (groups.length && groups.map((g) => g[0]).join(" ").replace(/\s+/g, "") === m[1].replace(/\s+/g, "")) {
    const vars: string[] = [];
    const conds: string[] = [];
    for (const g of groups) {
      const ns = g[1].trim().split(/\s+/);
      if (ns.every((n) => n === "_" || isFactName(n))) conds.push(g[2].trim());
      else vars.push(...ns);
    }
    if (conds.length) {
      const inner = splitExists(m[2].trim());
      return inner ? { vars: [...vars, ...inner.vars], parts: [...conds, ...inner.parts] } : { vars, parts: [...conds, ...topSplit(m[2].trim(), "∧")] };
    }
  }
  // A bounded binder, ∃ m < p, … or ∃ x ∈ S, …: the bound is the first thing the witness satisfies.
  const bounded = /^([\p{L}_][\p{L}\p{N}_'₀-₉]*(?:\s+[\p{L}_][\p{L}\p{N}_'₀-₉]*)*)\s*(<|≤|>|≥|∈|∉|⊆|⊂|≠)\s*(.+)$/u.exec(m[1].trim());
  const vars = bounded
    ? bounded[1].split(/\s+/)
    : m[1].replace(/[()]/g, " ").split(/\s*:\s*/)[0].split(/\s+/).filter((v) => v && v !== "_");
  const bounds = bounded ? vars.map((v) => `${v} ${bounded[2]} ${bounded[3].trim()}`) : [];
  const body = m[2].trim();
  // Nested ∃ after the first: ∃ a, ∃ b, P
  const inner = splitExists(body);
  if (inner && !bounds.length) return { vars: [...vars, ...inner.vars], parts: inner.parts };
  return { vars, parts: [...bounds, ...topSplit(body, "∧")] };
}

/**
 * A goal that is a definition, opened the way a reader would: `Injective f` is ∀ a b, f a = f b → a = b.
 * Only definitions whose meaning is fixed by Mathlib; anything else is returned as it is.
 */
function unfoldGoal(g: string): string {
  const t = unwrap(g);
  const app = /^(?:Function\.)?(Injective|Surjective|Monotone|StrictMono|Antitone|StrictAnti)\s+(\S+)$/.exec(t);
  if (app) {
    const f = app[2];
    return {
      Injective: `∀ a b, ${f} a = ${f} b → a = b`,
      Surjective: `∀ b, ∃ a, ${f} a = b`,
      Monotone: `∀ a b, a ≤ b → ${f} a ≤ ${f} b`,
      StrictMono: `∀ a b, a < b → ${f} a < ${f} b`,
      Antitone: `∀ a b, a ≤ b → ${f} b ≤ ${f} a`,
      StrictAnti: `∀ a b, a < b → ${f} b < ${f} a`,
    }[app[1]]!;
  }
  const sub = topSplit(t, "⊆");
  if (sub.length === 2) return `∀ x, x ∈ ${sub[0]} → x ∈ ${sub[1]}`;
  const not = /^¬\s*([\s\S]+)$/.exec(t);
  if (not && balanced(not[1])) return `${not[1]} → False`;
  return g;
}

/** Replaces whole-word occurrences of names: subst("p ∣ n", {n: "(m + 1)"}). */
function subst(s: string, map: Record<string, string>): string {
  let out = freshenBinders(s, Object.values(map).join(" "));
  for (const [k, v] of Object.entries(map)) out = out.replace(nameRe(k), /^[\w.']+$/u.test(v) ? v : `(${v})`);
  return out;
}

/** A name as a whole word (not inside a longer name or after a dot). Cached: a proof asks for the same names often. */
const NAME_RE = new Map<string, RegExp>();
function nameRe(n: string): RegExp {
  let re = NAME_RE.get(n);
  if (!re) {
    re = new RegExp(`(?<![\\p{L}\\p{N}_.'])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_'])`, "gu");
    if (NAME_RE.size > 5000) NAME_RE.clear();
    NAME_RE.set(n, re);
  }
  re.lastIndex = 0;
  return re;
}

/**
 * Renames the variables bound by ∃, ∀ or fun in `s` that also occur in `incoming`, so a value put
 * into `s` is not captured: substituting a² + b² for m in "∃ a b, a² + b² = m" gives
 * "∃ a' b', a'² + b'² = a² + b²", not a statement about the wrong a and b.
 */
function freshenBinders(s: string, incoming: string): string {
  const free = new Set(incoming.match(/[\p{L}_][\p{L}\p{N}_']*/gu) ?? []);
  let out = s;
  // Last binder first: a rename only changes text after its binder, so earlier positions stay right.
  for (const m of [...s.matchAll(/(?:∃|∀|\bfun\b|λ)\s*((?:[\p{L}_][\p{L}\p{N}_'₀-₉]*\s*)+)/gu)].reverse()) {
    const at = m.index ?? 0;
    for (const n of m[1].trim().split(/\s+/)) {
      if (!free.has(n)) continue;
      let fresh = `${n}'`;
      while (out.includes(fresh) || free.has(fresh)) fresh += "'";
      // The binder's scope runs to the end of the string here: rename from the binder on.
      out = out.slice(0, at) + out.slice(at).replace(nameRe(n), fresh);
    }
  }
  return out;
}

/** Binders of a declaration: explicit ones in order, with names and types. */
function explicitBinders(binders: string): { names: string[]; type: string }[] {
  const out: { names: string[]; type: string }[] = [];
  const re = /\(([^():]+):([^()]*(?:\([^()]*\)[^()]*)*)\)/g;
  for (const m of binders.matchAll(re)) out.push({ names: m[1].trim().split(/\s+/), type: m[2].trim() });
  return out;
}

/* ---------------- The state of the proof ---------------- */

interface State {
  /** Named facts: name → Lean proposition. */
  facts: Map<string, string>;
  /** The proposition still to prove, when known. */
  goal: string | null;
  lookup?: ProseContext["lookup"];
  /**
   * Goals waiting for the next `·` bullets, in order, as Lean queues them: `constructor` on A ↔ B
   * leaves A → B then B → A; `by_cases h : P` leaves the same goal twice, with h : P then h : ¬P.
   */
  pending: Pending[];
  /** True while writing the last tactic of a block: a closer there finishes the goal, so it can say which. */
  last: boolean;
  /** The `induction x with` (or `cases x with`) whose `| ctor args =>` alternatives follow. */
  ind?: { v: string; goal: string | null; kind: "induction" | "cases" };
  /** Induction hypotheses by name, with the value each one is about: ih ↦ k. */
  ihFor?: Map<string, string>;
}

interface Pending {
  goal: string | null;
  /** A fact the branch starts with, as [name, proposition]. */
  fact?: [string, string];
  /** What the branch is, said before its first tactic. */
  label?: string;
}

/** A fact's proposition, read through common field names: hp.pos with hp : p.Prime is 0 < p. */
function factOf(term: string, st: State): string | null {
  const t = unwrap(term);
  const direct = st.facts.get(t);
  if (direct) return direct;
  const m = /^([\p{L}_][\p{L}\p{N}_'₀-₉]*)\.(.+)$/u.exec(t);
  if (!m || !st.facts.has(m[1])) return null;
  let fact = st.facts.get(m[1])!;
  for (const field of m[2].split(".")) {
    const prime = /^(?:Nat\.)?Prime\s+(\S+)$|^(\S+)\.Prime$/.exec(fact.trim());
    const x = prime ? prime[1] ?? prime[2] : null;
    const rel = /^(.+?)\s*(<|≤|=|≠|>|≥)\s*(.+)$/.exec(fact.trim());
    const conj = topSplit(fact, "∧");
    if (x && ({ pos: 1, one_lt: 1, two_le: 1, ne_zero: 1, ne_one: 1, not_dvd_one: 1 } as Record<string, number>)[field]) {
      fact = { pos: `0 < ${x}`, one_lt: `1 < ${x}`, two_le: `2 ≤ ${x}`, ne_zero: `${x} ≠ 0`, ne_one: `${x} ≠ 1`, not_dvd_one: `¬${x} ∣ 1` }[field]!;
    } else if (rel && ["le", "ne", "ne'", "symm", "not_le", "not_lt"].includes(field)) {
      const [, a, op, b] = rel;
      if (field === "le") fact = `${a} ≤ ${b}`;
      else if (field === "ne") fact = `${a} ≠ ${b}`;
      else if (field === "ne'") fact = `${b} ≠ ${a}`;
      else if (field === "symm") fact = `${b} ${op} ${a}`;
      else fact = negateLean(fact);
    } else if (conj.length > 1 && ["1", "2", "left", "right"].includes(field)) {
      fact = field === "1" || field === "left" ? conj[0] : conj.slice(1).join(" ∧ ");
    } else if (["mp", "mpr", "1", "2", "out"].includes(field)) {
      continue;
    } else return null;
  }
  return fact;
}

/** Why something holds, from the term that proves it: the facts it uses and the lemmas it cites. */
function justify(term: string, st: State, claim?: string): string {
  const t = unwrap(term.replace(/^:=\s*/, ""));
  if (!t) return "";
  // `by tac` / `by tac1; tac2`: name the automation.
  const by = /^by\s+([\s\S]*)$/.exec(t);
  if (by) {
    const tacs = by[1].split(/[;\n]|<;>/).map((x) => x.trim()).filter(Boolean);
    const closer = tacs.map((x) => /^[\w!]+/.exec(x)?.[0] ?? "").reverse().find((w) => CLOSERS[w]);
    const used = tacs.flatMap((x) => /^(?:exact|apply)\s+(.+)$/.exec(x)?.[1] ?? []).map((x) => factOf(x, st)).filter(Boolean) as string[];
    if (closer) return `by ${CLOSERS[closer]}${used.length ? `, using ${used.map(sentence).join(" and ")}` : ""}`;
    return tacs.length ? "by a short calculation" : "";
  }
  if (/^(fun|λ)\b/.test(t)) return "";
  // Facts used anywhere in the term, and the library lemmas it cites.
  const facts: string[] = [];
  const lemmas: string[] = [];
  const seen = new Set<string>();
  const visit = (x: string) => {
    for (const w of words(x.replace(/<\||\|>/g, " "))) {
      const u = unwrap(w);
      if (u !== w && u) {
        visit(u);
        continue;
      }
      const dotted = /^\(([\s\S]*)\)(\.[\w'.]+)$/.exec(u);
      if (dotted && balanced(dotted[1])) {
        visit(dotted[1]);
        continue;
      }
      const f = factOf(u, st);
      if (f) {
        if (!seen.has(f)) facts.push(f);
        seen.add(f);
        continue;
      }
      const head = /^@?([\p{L}_][\p{L}\p{N}_'.₀-₉]*)/u.exec(u)?.[1];
      if (!head || /^(fun|by|λ|_|rfl|mod_cast|show|from)$/.test(head)) continue;
      const base = head.replace(/\.(mp|mpr|1|2|symm|le|ne|ne'|trans|elim|resolve_left|resolve_right)$/, "");
      if (isFactName(base.split(".")[0]) || st.facts.has(base.split(".")[0])) continue;
      if (/^[A-Z]|\./.test(base) || base.includes("_")) {
        if (!lemmas.includes(base)) lemmas.push(base);
      }
    }
  };
  visit(t);
  const factText = facts.filter((f) => !claim || f.replace(/\s+/g, "") !== claim.replace(/\s+/g, "")).slice(0, 3).map(sentence);
  // Small order and inequality lemmas only glue the argument together; name them only when nothing else explains the step.
  const meaningful = lemmas.filter((l) => !GLUE.has(l.replace(/^.*\./, "")));
  const shown = (meaningful.length || factText.length ? meaningful : lemmas).slice(0, 2);
  const withPhrase = shown.filter((l) => lemmaPhrase(l));
  const bare = shown.filter((l) => !lemmaPhrase(l));
  const because = withPhrase.map((l) => `${lemmaPhrase(l)} (${code(l)})`).join("; and ");
  const names = bare.length ? `${because ? " " : ""}(${bare.map(code).join(", ")})` : "";
  const reason = because ? `because ${because}${names}` : bare.length ? `by ${bare.map(code).join(" and ")}` : "";
  if (factText.length && reason) return `since ${factText.join(" and ")}, ${reason.startsWith("by ") ? reason : reason}`;
  if (factText.length) return `since ${factText.join(" and ")}`;
  return reason;
}

/** Lemmas that only move between ≤, <, ≠ and their negations. */
const GLUE = new Set([
  "lt_of_not_le", "le_of_not_lt", "lt_of_not_ge", "le_of_not_ge", "le_of_not_gt", "ne_of_gt", "ne_of_gt'", "ne_of_lt", "not_lt", "not_le",
  "le_of_lt", "succ_lt_succ", "lt_of_lt_of_le", "lt_of_le_of_lt", "le_trans", "lt_trans", "le_refl", "le_rfl", "symm", "trans", "mt", "absurd",
]);

const withReason = (main: string, why: string) => (why ? `${main}, ${why}.` : `${main}.`);

/* ---------------- Grouping lines into steps ---------------- */

interface Unit {
  line: number;
  depth: number;
  text: string;
  /** Lines nested under this one: the proof of a claim, the steps of a calc, a case's tactics. */
  children: Unit[];
  /** The unit opens a `·` case: it takes the next goal in the queue. */
  bullet?: boolean;
}

const indentOf = (s: string) => /^\s*/.exec(s)?.[0].length ?? 0;

/** Groups lines into units: a tactic and its continuation lines, with nested blocks as children. */
function parseUnits(lines: { text: string; line: number }[], depth: number): Unit[] {
  const out: Unit[] = [];
  let i = 0;
  while (i < lines.length) {
    const first = lines[i];
    if (!first.text.trim() || /^\s*--/.test(first.text)) {
      i++;
      continue;
    }
    const base = indentOf(first.text);
    let text = first.text.trim();
    let d = depth;
    // `· tac`: a case; its first tactic sits on the bullet line.
    let bullet = false;
    while (/^[·.]\s/.test(text) || text === "·") {
      text = text.replace(/^[·.]\s*/, "");
      d++;
      bullet = true;
    }
    i++;
    const nested: { text: string; line: number }[] = [];
    let open = depthOf(text);
    while (i < lines.length) {
      const l = lines[i];
      if (!l.text.trim()) {
        i++;
        continue;
      }
      const ind = indentOf(l.text);
      if (ind <= base && open <= 0) break;
      // A continuation of the same tactic (brackets still open, or not yet a nested block).
      if (open > 0 || (!opensBlock(text) && !bullet && !/^(calc|·)/.test(l.text.trim()) && !/^\s*(_\s*[=≤<≥]|\|)/.test(l.text))) {
        if (open > 0 || !opensBlock(text)) {
          if (nested.length === 0 && !opensBlock(text)) {
            text = `${text} ${l.text.trim()}`;
            open += depthOf(l.text);
            i++;
            continue;
          }
        }
      }
      nested.push(l);
      open += depthOf(l.text);
      i++;
    }
    const u: Unit = { line: first.line, depth: d, text: text.replace(/\s*--.*$/, "").trim(), children: [], ...(bullet ? { bullet } : {}) };
    if (nested.length) u.children = parseUnits(nested, d + (bullet ? 0 : 1));
    out.push(u);
  }
  return out;
}

const depthOf = (s: string) => {
  let d = 0;
  for (const ch of s.replace(/--.*$/, "")) {
    if ("([{⟨".includes(ch)) d++;
    if (")]}⟩".includes(ch)) d--;
  }
  return d;
};

const opensBlock = (s: string) => /(\bby|=>|\bwith|\bdo|:=|\bcalc|\bfrom)\s*$/.test(s.replace(/--.*$/, "").trim()) || /^calc\b/.test(s.trim());

/* ---------------- Writing each step ---------------- */

interface Written {
  text: string;
  kind?: StepKind;
  auto?: string;
}

/** The step a tactic (or a line of a term proof) says, updating the state. */
function write(u: Unit, st: State, termMode: boolean): Written | null {
  const s = u.text.replace(/\s*<;>.*$/, "").trim();
  if (!s) return null;
  const word = /^[\w!?']+/.exec(s)?.[0] ?? "";
  const rest = s.slice(word.length).trim();

  // A term proof's last line: an anonymous constructor or a lemma application.
  if (termMode && !word && /^⟨/.test(s)) return { text: conclude(s, st), kind: "step" };

  switch (word) {
    case "intro":
    case "intros":
    case "rintro": {
      // Top-level patterns: x, ⟨x, hx⟩, (h | h), (x : T), rfl, _.
      const pats = words(rest).map((x) => x.replace(/^\((\S+)\s*:[^|]*\)$/, "$1")).filter((x) => x && x !== "-");
      if (!pats.length) return { text: "Introduce the hypotheses.", kind: "plumbing" };
      // What each pattern introduces, in the order written: consecutive variables merge into one "let …".
      const said: { var?: string; text?: string }[] = [];
      const vars = { push: (v: string) => said.push({ var: v }) };
      const lets = { push: (t: string) => said.push({ text: `let ${t}` }) };
      const hyps = { push: (t: string) => said.push({ text: t }) };
      let unknown = 0;
      for (const n of pats) {
        const g = unwrap(unfoldGoal(unwrap(st.goal?.trim() ?? "")));
        const forall = /^∀\s*([^,]+?),\s*([\s\S]+)$/.exec(g);
        const imp = topSplit(g, "→");
        const tuple = /^⟨[\s\S]*⟩$/.test(n);
        const alts = /^\([\s\S]*\|[\s\S]*\)$/.test(n) ? topSplit(n.slice(1, -1), "|").map((x) => x.trim()) : null;
        if ((tuple || alts || n === "rfl") && !forall && imp.length > 1) {
          // A pattern against a premise: take the premise apart as it is introduced.
          const prem = unwrap(imp[0]);
          st.goal = imp.slice(1).join(" → ");
          if (n === "rfl") {
            applyRfl(prem, st);
            continue;
          }
          if (alts) {
            const parts = topSplit(prem, "∨");
            if (parts.length === alts.length) st.pending = cases(parts, alts, st.goal);
            hyps.push(`assume ${sentence(prem)}`);
            continue;
          }
          const ns = names(n);
          const ex = splitExists(prem);
          const keep = (x?: string) => x && x !== "_" && x !== "rfl";
          if (ex && ns.length > ex.vars.length - 1) {
            const vs = ns.slice(0, ex.vars.length);
            const map: Record<string, string> = {};
            ex.vars.forEach((v, i) => keep(vs[i]) && (map[v] = vs[i]));
            const parts = ex.parts.map((x) => subst(x, map));
            ns.slice(ex.vars.length).forEach((h, i) => {
              if (keep(h) && parts[i]) st.facts.set(h, parts[i]);
              else if (h === "rfl" && parts[i]) applyRfl(parts[i], st);
            });
            const who = ex.vars.map((v) => formula(map[v] ?? v)).join(", ");
            lets.push(parts.length ? `${who} be such that ${parts.map(sentence).join(" and ")}` : `${who} be given`);
            continue;
          }
          const conj = topSplit(prem, "∧");
          if (conj.length > 1 && conj.length === ns.length) ns.forEach((h, i) => (keep(h) ? st.facts.set(h, conj[i]) : h === "rfl" && applyRfl(conj[i], st)));
          hyps.push(`assume ${sentence(prem)}`);
          continue;
        }
        if (tuple || alts || n === "rfl") {
          // A pattern whose shape the goal does not show.
          st.goal = null;
          unknown++;
          continue;
        }
        // ∀ x ∈ S, P (or ∀ x > 0, P): introducing x leaves x ∈ S → P.
        const bounded = forall && /^([\p{L}_][\p{L}\p{N}_'₀-₉]*(?:\s+[\p{L}_][\p{L}\p{N}_'₀-₉]*)*)\s*(<|≤|>|≥|∈|∉|⊆|⊂|≠)\s*(.+)$/u.exec(forall[1].trim());
        if (bounded) {
          const [v, ...more] = bounded[1].split(/\s+/);
          const bound = `${n} ${bounded[2]} ${bounded[3].trim()}`;
          st.goal = `${bound} → ${subst(more.length ? `∀ ${more.join(" ")} ${bounded[2]} ${bounded[3].trim()}, ${forall![2]}` : forall![2], { [v]: n })}`;
          if (n !== "_") vars.push(formula(n));
        } else if (forall) {
          const vs = forall[1].replace(/[()]/g, " ").split(/\s*:\s*/)[0].split(/\s+/).filter(Boolean);
          const v = vs[0];
          st.goal = vs.length > 1 ? `∀ ${vs.slice(1).join(" ")}${forall[1].includes(":") ? ` : ${forall[1].split(":").slice(1).join(":")}` : ""}, ${forall[2]}` : forall[2];
          if (v && v !== n && n !== "_") st.goal = subst(st.goal, { [v]: n });
          if (n !== "_") vars.push(formula(n));
        } else if (imp.length > 1) {
          if (n !== "_") st.facts.set(n, imp[0]);
          st.goal = imp.slice(1).join(" → ");
          hyps.push(`assume ${sentence(imp[0])}`);
        } else if (isFactName(n) || n === "_") {
          unknown++;
          st.goal = null;
        } else {
          st.goal = null;
          vars.push(formula(n));
        }
      }
      if (unknown) hyps.push(unknown === 1 ? "assume the hypothesis that comes with it" : `assume the ${unknown} hypotheses that come with them`);
      const parts: string[] = [];
      for (let k = 0; k < said.length; k++) {
        if (said[k].text) {
          parts.push(said[k].text!);
          continue;
        }
        const run: string[] = [];
        while (k < said.length && said[k].var) run.push(said[k++].var!);
        k--;
        parts.push(`let ${run.join(", ")} be arbitrary`);
      }
      if (!parts.length) return { text: "Introduce the hypotheses.", kind: "plumbing" };
      const text = parts.join(", and ");
      return { text: `${text.charAt(0).toUpperCase()}${text.slice(1)}.` };
    }
    case "obtain":
    case "rcases": {
      const p = readPattern(rest);
      // Alternatives: rcases h with h | h, obtain h | h := foo
      if (!p.names.length && /\|/.test(rest)) {
        const w = /^([\s\S]+?)\s+with\s+([\s\S]+)$/.exec(rest);
        const a = /^([\s\S]*?)\s*:=\s*([\s\S]*)$/.exec(rest);
        const [pat, src] = word === "rcases" && w ? [w[2], w[1]] : a ? [a[1], a[2]] : ["", p.src];
        const stmt = src ? statementOf(src.trim(), st) : null;
        const alts = stmt ? topSplit(unwrap(stmt), "∨") : [];
        const ns = topSplit(pat.trim().replace(/^⟨([\s\S]*)⟩$/, "$1"), "|").map((x) => x.trim());
        if (stmt && alts.length > 1 && alts.length === ns.length) {
          st.pending = cases(alts, ns, st.goal);
          return { text: `Since ${sentence(stmt)}, we consider each case.` };
        }
        st.goal = null;
        return { text: `Consider the cases given by ${sourceWords(p.src, st)}.` };
      }
      // `obtain ⟨x, hx⟩ : T := proof`, or with the proof of T on the next lines.
      if (p.type) return { text: destructure(p.names, p.type, st, p.src && !/^by\s*$/.test(p.src) ? { why: justify(p.src, st) } : { show: true }) };
      const stmt = statementOf(p.src, st);
      if (stmt) return { text: destructure(p.names, stmt, st, { by: `By ${sourceWords(p.src, st)}` }) };
      return { text: obtained(p.names, p.src, st) };
    }
    case "use":
    case "exists":
    case "existsi": {
      const ws = topSplit(rest.replace(/\s*;[\s\S]*$/, ""));
      const ex = st.goal ? splitExists(st.goal) : null;
      let after = "";
      if (ex) {
        const map: Record<string, string> = {};
        ex.vars.forEach((v, i) => ws[i] && (map[v] = ws[i]));
        st.goal = ex.parts.map((p) => subst(p, map)).join(" ∧ ");
        after = ` It remains to show that ${sentence(st.goal)}.`;
      }
      return { text: `Take ${ws.map(formula).join(", ")}.${after}` };
    }
    case "refine":
    case "refine'": {
      if (rest.startsWith("⟨")) return witness(rest, st);
      st.goal = null;
      return { text: withReason("It suffices to prove what remains", justify(rest, st)) };
    }
    case "constructor": {
      const sp = splitGoal(st.goal);
      if (!sp) {
        st.goal = null;
        return { text: "We prove each part separately." };
      }
      st.pending = sp.parts.map((g, i) => ({ goal: g, label: branchLabel(i, g, sp.iff) }));
      st.goal = sp.parts[0];
      return { text: sp.iff ? "We prove both directions." : "We prove each part separately." };
    }
    case "left":
    case "right": {
      const g = st.goal ? unwrap(st.goal) : "";
      const alts = g && !/^(∀|∃|¬)/.test(g) && topSplit(g, "→").length === 1 ? topSplit(g, "∨") : [];
      if (alts.length > 1) {
        st.goal = word === "left" ? alts[0] : alts.slice(1).join(" ∨ ");
        const w = said(st.goal);
        if (w) return { text: `It is enough to show that ${w}.` };
      } else st.goal = null;
      return { text: word === "left" ? "We prove the first alternative." : "We prove the second alternative." };
    }
    case "rw":
    case "rwa":
    case "rewrite":
    case "simp_rw":
    case "nth_rewrite":
    case "nth_rw": {
      const at = / at (\S+)/.exec(rest)?.[1];
      const used = lemmaList(rest, st);
      const target = at ? (st.facts.has(at) ? `the fact that ${sentence(st.facts.get(at)!)}` : `the hypothesis \`${at}\``) : "the goal";
      const done = word === "rwa" ? ", and the claim follows from an assumption" : "";
      const closes = st.last && !at && word !== "rwa" && st.goal && st.goal !== "False" ? said(st.goal) : null;
      if (closes && used) return { text: `Hence ${closes}, by rewriting with ${used}.`, kind: "plumbing" };
      return { text: `Rewrite ${target} using ${used || "an equation"}${done}.`, kind: "plumbing" };
    }
    case "simp":
    case "simp_all":
    case "dsimp":
    case "norm_num":
    case "field_simp": {
      const used = lemmaList(rest, st);
      const at = / at (\S+)/.exec(rest)?.[1];
      const target = at ? (st.facts.has(at) ? ` the fact that ${sentence(st.facts.get(at)!)}` : ` the hypothesis \`${at}\``) : "";
      if (st.last && !at) return { text: closeWith(CLOSERS[word] ?? "simplification", rest, st) };
      if (st.last && at && word !== "dsimp") return { text: `Simplifying${target}${used ? ` with ${used}` : ""} closes the goal.` };
      return { text: `Simplify${target}${used ? ` using ${used}` : ""}.` };
    }
    case "exact":
    case "exacts":
    case "apply": {
      if (word === "apply" && st.last && st.goal) return { text: finish(rest, st), kind: "step" };
      if (word === "apply") {
        const head = /^@?([\p{L}_][\p{L}\p{N}_'.₀-₉]*)/u.exec(rest)?.[1];
        const phrase = head ? lemmaPhrase(head) : null;
        st.goal = null;
        return { text: head ? `Apply ${phrase ? `${phrase} (${code(head)})` : code(head)}; it remains to check its hypotheses.` : "Apply a lemma." };
      }
      if (rest.startsWith("⟨")) return { text: conclude(rest, st), kind: "step" };
      return { text: finish(rest, st), ...(st.goal ? { kind: "step" as const } : {}) };
    }
    case "have":
    case "haveI":
    case "replace": {
      // `have ⟨x, hx⟩ : T := proof`: state T, then take it apart.
      if (rest.startsWith("⟨")) {
        const p = readPattern(rest);
        if (p.type) return { text: destructure(p.names, p.type, st, p.src && !/^by\s*$/.test(p.src) ? { why: justify(p.src, st) } : { show: true }) };
        return { text: obtained(p.names, p.src, st) };
      }
      const m = /^([\p{L}_][\p{L}\p{N}_'₀-₉]*)?\s*(?::(?!=)\s*(.+?))?\s*(:=\s*([\s\S]*))?$/u.exec(rest);
      if (!m) return { text: "State an intermediate fact.", kind: "plumbing" };
      const [, name, type, , proof] = m;
      if (!type) {
        // `have := lemma args`: an unnamed fact, known only by how it is proved.
        const why = proof ? justify(proof, st) : "";
        return { text: why ? `Note that ${why.replace(/^(since|by|because) /, "")}.` : "Record a fact for later.", kind: "plumbing" };
      }
      if (name) st.facts.set(name, type);
      else st.facts.set("this", type);
      const nested = u.children.length > 0 && (!proof || /^(by)?\s*$/.test(proof.trim()));
      // `have np : n ≤ p :=` with `le_of_not_ge fun h =>` on the next line: a proof by contradiction.
      if (nested && /\bfun\s+\w+\s*=>\s*$/.test(u.children[0]?.text ?? "")) return { text: `We show that ${sentence(type)}, by contradiction.` };
      if (nested) return { text: `We first show that ${sentence(type)}.` };
      const contra = proof && /^(le_of_not_lt|le_of_not_le|le_of_not_gt|le_of_not_ge|lt_of_not_le|lt_of_not_ge|not_lt\.mp|not_le\.mp|by_contra|Classical\.byContradiction|of_not_not)\b.*\bfun\s+(\w+)\s*=>/.exec(proof.trim());
      if (contra) return { text: `We show that ${sentence(type)}, by contradiction.` };
      return { text: withReason(`Then ${sentence(type)}`, proof ? justify(proof, st, type) : "") };
    }
    case "suffices": {
      const m = /^(?:\w+\s*)?:\s*(.+?)(?:\s+(?:by|from)\b.*)?$/.exec(rest);
      if (m) {
        st.goal = m[1];
        return { text: `It suffices to show that ${sentence(m[1])}.` };
      }
      return { text: "Reduce to a stronger claim." };
    }
    case "show":
    case "change":
      if (/\bat\b/.test(rest)) return { text: "Restate a hypothesis.", kind: "plumbing" };
      st.goal = rest.replace(/\s+from[\s\S]*$/, "").replace(/\s+by[\s\S]*$/, "");
      return { text: `It remains to show that ${sentence(st.goal)}.`, kind: "plumbing" };
    case "calc":
      return { text: calcText(u, rest, st) };
    case "conv":
    case "conv_lhs":
    case "conv_rhs": {
      const used = lemmaList(`[${u.children.map((c) => /\[([^\]]*)\]/.exec(c.text)?.[1] ?? "").filter(Boolean).join(", ")}]`, st);
      u.children = [];
      const where = word === "conv_lhs" ? "the left side of the goal" : word === "conv_rhs" ? "the right side of the goal" : "part of the goal";
      return { text: `Rewrite ${where}${used ? ` using ${used}` : ""}.`, kind: "plumbing" };
    }
    case "induction":
    case "induction'": {
      // `induction n, h using Nat.le_induction`: the variable is the first name, without its comma.
      const v = rest.split(/[\s,]+/)[0];
      st.ind = { v, goal: st.goal, kind: "induction" };
      return { text: `We argue by induction on ${formula(v)}.` };
    }
    case "cases":
    case "cases'":
    case "rcases'":
    case "match": {
      const v = rest.split(/\s+/)[0];
      const f = st.facts.get(v);
      const alts = f ? topSplit(unwrap(f), "∨") : [];
      const ns = /\bwith\s+(.+)$/.exec(rest)?.[1].split(/\s+/).filter(Boolean) ?? [];
      if (f && alts.length > 1) {
        st.pending = cases(alts, ns.length === alts.length ? ns : [], st.goal);
        return { text: `Since ${sentence(f)}, we consider each case.` };
      }
      if (/\bwith\s*$/.test(rest)) st.ind = { v, goal: st.goal, kind: "cases" };
      return { text: `We consider the cases for ${st.facts.has(v) ? `\`${v}\`` : formula(v)}.` };
    }
    case "by_contra":
    case "by_contra!": {
      const h = rest.split(/\s+/)[0] || "h";
      if (st.goal) {
        const neg = negateLean(st.goal);
        st.facts.set(h, neg);
        st.goal = "False";
        return { text: `Suppose, for contradiction, that ${sentence(neg)}.` };
      }
      st.goal = "False";
      return { text: "Suppose the opposite, and derive a contradiction." };
    }
    case "by_cases": {
      const m = /^(?:([\p{L}_][\p{L}\p{N}_'₀-₉]*)\s*:\s*)?(.+)$/u.exec(rest);
      if (!m) return { text: "We split into two cases." };
      const h = m[1] ?? "h";
      const yes = m[2].trim();
      const no = negateLean(yes);
      const [a, b] = [said(yes), said(no)];
      st.pending = [
        { goal: st.goal, fact: [h, yes], label: a ? `Case 1: ${a}.` : undefined },
        { goal: st.goal, fact: [h, no], label: b ? `Case 2: ${b}.` : undefined },
      ];
      return { text: a ? `We distinguish whether ${a} or not.` : "We split into two cases." };
    }
    case "exfalso":
      st.goal = "False";
      return { text: "It is enough to derive a contradiction." };
    case "unfold":
    case "delta":
      return { text: `Unfold the definition of ${rest.split(/\s+/).map((x) => `\`${x}\``).join(", ")}.`, kind: "plumbing" };
    case "specialize": {
      const [h, ...as] = words(rest);
      return { text: `Apply \`${h}\` to ${as.map(formula).join(", ")}.` };
    }
    case "let":
    case "set": {
      const m = /^([\p{L}_][\p{L}\p{N}_'₀-₉]*)(?:\s*:[^:=]+)?\s*:=\s*(.+?)(\s+with.*)?$/u.exec(rest);
      return m ? { text: `Let ${formula(m[1])} be ${valueWords(m[2])}.` } : { text: "Introduce a local definition.", kind: "plumbing" };
    }
    case "ext":
    case "funext": {
      const vs = words(rest.replace(/:.*$/, "")).map((x) => x.replace(/[⟨⟩,]/g, " ").trim()).flatMap((x) => x.split(/\s+/)).filter((x) => IDENT.test(x));
      const sides = st.goal ? topSplit(unwrap(st.goal), "=") : [];
      const setLike = sides.length === 2 && sides.some((x) => /[∩∪ᶜ\\]|⁻¹'|''|^\{|Set\.|Finset\./.test(x));
      if (vs.length === 1 && setLike) {
        st.goal = `${vs[0]} ∈ ${sides[0].trim()} ↔ ${vs[0]} ∈ ${sides[1].trim()}`;
        const w = said(st.goal);
        if (w) return { text: `Take any ${formula(vs[0])}; we show that ${w}.` };
      }
      st.goal = null;
      if (vs.length) return { text: `Take any ${vs.map(formula).join(", ")}; we show that both sides agree there.` };
      return { text: "We compare both sides at each point." };
    }
    case "push_neg": {
      const g = st.goal ? unwrap(st.goal) : "";
      if (!/\bat\b/.test(rest) && /^¬/.test(g)) {
        st.goal = negateLean(g.replace(/^¬\s*/, ""));
        const w = said(st.goal);
        if (w) return { text: `Push the negation inwards: it remains to show that ${w}.`, kind: "plumbing" };
      }
      return { text: "Push the negation inwards.", kind: "plumbing" };
    }
    case "contrapose":
    case "contrapose!": {
      const h = rest.split(/\s+/)[0];
      const f = h ? st.facts.get(h) : undefined;
      if (h && f && st.goal) {
        const [ng, nf] = [negateLean(st.goal), negateLean(f)];
        st.facts.set(h, ng);
        st.goal = nf;
        const [a, b] = [said(ng), said(nf)];
        if (a && b) return { text: `We prove the contrapositive: assume ${a}; we show that ${b}.` };
        return { text: "We prove the contrapositive." };
      }
      const imp = !h && st.goal ? topSplit(unfoldGoal(st.goal), "→") : [];
      if (imp.length === 2) {
        st.goal = `${negateLean(imp[1])} → ${negateLean(imp[0])}`;
        const w = said(st.goal);
        if (w) return { text: `We prove the contrapositive: ${w}.` };
        return { text: "We prove the contrapositive." };
      }
      st.goal = null;
      return { text: "We prove the contrapositive." };
    }
    case "symm":
      return { text: "Swap the two sides.", kind: "plumbing" };
    case "congr":
    case "congr!":
      return { text: "It is enough to compare the parts.", kind: "plumbing" };
    case "filter_upwards":
      return { text: "It is enough to check the statement for all points from some index on." };
    case "sorry":
    case "admit":
      return { text: "This step is not proved: it is left as `sorry`.", kind: "missing" };
    case "fun":
    case "λ": {
      // `fun h => …` inside a proof by contradiction: h is the negated claim.
      return null;
    }
    default: {
      if (CLOSERS[word]) return { text: closeWith(CLOSERS[word], rest, st) };
      if (s.startsWith("_") && /=|≤|<|≥/.test(s)) {
        const m = /^_\s*([=≤<≥]+)\s*(.+?)\s*:=\s*(.*)$/.exec(s);
        return m ? { text: `${m[1] === "=" ? "$=$" : `$${m[1].replace("≤", "\\le").replace("≥", "\\ge")}$`} ${formula(m[2])}${justifyTail(m[3], st)}` } : null;
      }
      if (/\bfun\s+\w+\s*=>\s*$/.test(s)) return null;
      if (termMode && s && !/^(by|from)$/.test(s)) return { text: finish(s, st), ...(st.goal ? { kind: "step" as const } : {}) };
      return null;
    }
  }
}

/** "since …" for a calc step, in parentheses. */
function justifyTail(proof: string, st: State): string {
  const why = justify(proof, st);
  return why ? ` (${why})` : "";
}

/** A whole calc block as one chain: $a = b$ (why) $\le c$ (why)… */
function calcText(u: Unit, first: string, st: State): string {
  const lines = [first, ...u.children.map((c) => c.text)].filter(Boolean);
  const pieces: string[] = [];
  for (const l of lines) {
    const m = /^(.+?)\s*:=\s*(.*)$/.exec(l);
    const rel = m ? m[1] : l;
    const why = m ? justify(m[2], st) : "";
    // `_ = rhs`: the relation, then the right-hand side.
    const cont = /^_\s*(=|≤|<|≥|>|≠|∣)\s*([\s\S]+)$/.exec(rel.trim());
    const REL: Record<string, string> = { "=": "=", "≤": "\\le", "<": "<", "≥": "\\ge", ">": ">", "≠": "\\ne", "∣": "\\mid" };
    const t = cont ? `${REL[cont[1]]} ${leanToLatex(cont[2]).latex || cont[2]}` : leanToLatex(rel).latex || rel;
    pieces.push(`$${t}$${why ? ` (${why})` : ""}`);
  }
  u.children = [];
  return `We compute: ${pieces.join(", ")}.`;
}

/**
 * A call's head and arguments. `f a <| by simp` passes a proof as the last argument and
 * `f a <| g b` passes `g b`: everything after the pipe is one argument, not a run of words
 * (which printed as an empty formula).
 */
function callWords(t: string): string[] {
  const all = words(t);
  const pipe = all.findIndex((w) => w === "<|" || w === "$");
  if (pipe < 0) return all;
  // A proof after a further pipe (`g b <| by simp`) is not part of the value.
  const rest = all.slice(pipe + 1).join(" ").replace(/\s*(<\||\$)\s*by\b[\s\S]*$/, "");
  return [...all.slice(0, pipe), ...(rest && !/^by\b/.test(rest) ? [`(${rest})`] : [])];
}

/** How to call a source of facts: a named fact, a lemma (with its plain-words statement), or a term. */
function sourceWords(src: string, st: State): string {
  const t = unwrap(src);
  const ih = st.ihFor?.get(t);
  if (ih) return `the induction hypothesis for ${formula(ih)}`;
  const f = factOf(t, st);
  if (f) return sentence(f);
  const [head, ...args] = callWords(t);
  const local = st.lookup?.(head.replace(/^@/, ""));
  const phrase = lemmaPhrase(head);
  const shown = args
    .filter((a) => !/^(\(by\b|by\b|_|\?_)/.test(a) && !factOf(a, st) && !isProof(unwrap(a)))
    .map((a) => formula(unwrap(a)));
  const name = phrase ? `${phrase} (${code(head)})` : code(head);
  return `${local || !phrase ? code(head) : name}${shown.length ? ` applied to ${shown.join(", ")}` : ""}`;
}

/** An argument that is a proof, not a value: a fact name, `this`, a lemma name, `h.le`. */
const isProof = (a: string) =>
  isFactName(a.replace(/\..*$/, "")) ||
  /^@?[\p{L}_][\p{L}\p{N}'₀-₉]*_[\p{L}\p{N}_'.₀-₉]*(\s|$)/u.test(a) ||
  /^[\p{L}_][\p{L}\p{N}_'₀-₉]*\.(le|lt|ne|ne'|symm|pos|mp|mpr|1|2|out)$/u.test(a);

/** The statement a source proves, when it can be known: a fact, or a lemma of this file with its arguments filled in. */
function statementOf(src: string, st: State): string | null {
  const t = unwrap(src);
  const f = factOf(t, st);
  if (f) return f;
  const [head, ...args] = callWords(t);
  const local = st.lookup?.(head.replace(/^@/, ""));
  if (!local) return null;
  const params = explicitBinders(local.binders).flatMap((b) => b.names);
  const map: Record<string, string> = {};
  params.forEach((p, i) => {
    if (args[i] && !/^(\(by\b|by\b|_)/.test(args[i])) map[p] = unwrap(args[i]);
  });
  return subst(local.type, map);
}

/**
 * The parts of `obtain`/`rcases`/`have` with a pattern: the names bound (nested ⟨…⟩ flattened),
 * the statement when it is written (`: T`), and what is taken apart.
 */
function readPattern(rest: string): { names: string[]; type?: string; src: string } {
  let pat = "";
  let after = rest.trim();
  if (after.startsWith("⟨")) {
    let d = 0;
    let end = after.length;
    for (let i = 0; i < after.length; i++) {
      if (after[i] === "⟨") d++;
      if (after[i] === "⟩" && --d === 0) {
        end = i + 1;
        break;
      }
    }
    pat = after.slice(0, end);
    after = after.slice(end).trim();
  } else {
    const w = /^([\s\S]+?)\s+with\s+([\s\S]+)$/.exec(after);
    const a = /^([\s\S]*?)\s*:=\s*([\s\S]*)$/.exec(after);
    if (w) return { names: names(w[2]), src: w[1].trim() };
    if (a) return { names: names(a[1]), src: a[2].trim() };
    return { names: [], src: after };
  }
  const typed = /^:(?!=)\s*([\s\S]+?)\s*(?::=\s*([\s\S]*))?$/.exec(after);
  if (typed) return { names: names(pat), type: typed[1].trim(), src: (typed[2] ?? "").trim() };
  return { names: names(pat), src: after.replace(/^:=\s*/, "").trim() };
}

/** Names in a pattern, in order; a pattern with alternatives (a | b) gives none. */
function names(pat: string): string[] {
  if (topSplit(pat.replace(/^⟨|⟩$/g, ""), "|").length > 1 || /^[^⟨]*\|/.test(pat)) return [];
  return pat
    .replace(/[⟨⟩()]/g, ",")
    .split(",")
    .map((x) => x.trim().replace(/^[-@]/, ""))
    .filter(Boolean);
}

/** A name for a fact rather than a value: h, hx, hp₀, this. */
const isFactName = (n: string) => /^(h|H)[\p{L}\p{N}_'₀-₉]*$|^this$|^ih/u.test(n);

/**
 * Taking a known statement apart into the names of a pattern: an ∃ gives its witnesses, a ∣ gives
 * the quotient, an ∧ gives its parts. Records each named fact and says it in one sentence.
 */
function destructure(ns: string[], stmt: string, st: State, o: { by?: string; why?: string; show?: boolean }): string {
  const ex = splitExists(stmt);
  const keep = (n?: string) => n && n !== "_" && n !== "rfl";
  let claim = sentence(stmt);
  if (ex && ns.length) {
    const vars = ns.slice(0, ex.vars.length);
    const map: Record<string, string> = {};
    ex.vars.forEach((v, i) => keep(vars[i]) && (map[v] = vars[i]));
    const parts = ex.parts.map((p) => subst(p, map));
    ns.slice(ex.vars.length).forEach((h, i) => {
      if (keep(h) && parts[i]) st.facts.set(h, parts[i]);
      else if (h === "rfl" && parts[i]) applyRfl(parts[i], st);
    });
    const who = ex.vars.map((v) => formula(map[v] ?? v)).join(", ");
    claim = `there ${ex.vars.length > 1 ? "are" : "is"} ${who}${parts.length ? ` such that ${parts.map(sentence).join(" and ")}` : ""}`;
  } else if (ns.length === 2 && /∣/.test(stmt) && topSplit(stmt, "∣").length === 2) {
    // d ∣ e taken apart as ⟨k, hk⟩ means e = d * k.
    const [d0, e] = topSplit(stmt, "∣").map((x) => x.trim());
    // 2^(p+2) - 1 ∣ s gives s = (2^(p+2) - 1) * k, not 2^(p+2) - 1 * k.
    const d = topSplit(d0, "+").length > 1 || topSplit(d0, "-").length > 1 ? `(${d0})` : d0;
    const eq = `${e} = ${d} * ${ns[0]}`;
    if (keep(ns[1])) st.facts.set(ns[1], eq);
    else if (ns[1] === "rfl") applyRfl(eq, st);
    // `rcases hm with ⟨m, rfl⟩` reuses the name: Lean's new m is the quotient. Said as written it
    // reads "m = 2m for some m", so the quotient gets a prime and the reuse is spelled out.
    const reused = nameRe(ns[0]).test(`${d} ${e}`);
    let q = ns[0];
    if (reused) {
      q = `${ns[0]}'`;
      while (nameRe(q).test(`${d} ${e}`)) q += "'";
    }
    const said = reused ? `${e} = ${d} * ${q}` : eq;
    const rename = reused ? `; from here on ${formula(ns[0])} stands for ${formula(q)}` : "";
    // "By 2 ∣ m, 2 ∣ m, so …" says the fact twice: when the source is that very fact, start from it.
    if (o.by && o.by.endsWith(sentence(stmt))) return `Since ${sentence(stmt)}, we have ${formula(said)} for some ${formula(q)}${rename}.`;
    claim = `${sentence(stmt)}, so ${formula(said)} for some ${formula(q)}${rename}`;
  } else {
    const conj = topSplit(stmt, "∧");
    if (conj.length > 1 && conj.length === ns.length) conj.forEach((p, i) => (keep(ns[i]) ? st.facts.set(ns[i], p) : ns[i] === "rfl" && applyRfl(p, st)));
    else if (ns.length === 1 && keep(ns[0])) st.facts.set(ns[0], stmt);
    else if (ns.length === 1 && ns[0] === "rfl") applyRfl(stmt, st);
  }
  if (o.show) return `We show that ${claim}.`;
  if (o.by) return `${o.by}, ${claim}.`;
  return withReason(`Then ${claim}`, o.why ?? "");
}

/** Taking apart something whose statement is not known: name the values, count the facts. */
function obtained(ns: string[], src: string, st: State): string {
  if (ns.includes("rfl")) st.goal = null;
  const from = /^by\b/.test(src.trim()) || !src.trim() ? "From the argument below" : `From ${sourceWords(src, st)}`;
  const vals = ns.filter((n) => n !== "_" && n !== "rfl" && !isFactName(n));
  const facts = ns.filter(isFactName).length;
  const about = facts ? ` together with ${facts === 1 ? "a fact" : `${facts} facts`} about ${vals.length > 1 ? "them" : "it"}` : "";
  if (vals.length) return `${from}, we obtain ${vals.map(formula).join(", ")}${about}.`;
  if (facts) return `${from}, we obtain ${facts === 1 ? "a fact" : `${facts} facts`} for later.`;
  return `We take apart ${from.replace(/^From /, "")}.`;
}

/** `refine ⟨p, ?_, hp⟩` against the goal ∃ p, A ∧ B. */
function witness(tuple: string, st: State): Written {
  const items = topSplit(tuple.replace(/^⟨|⟩$/g, ""));
  const ex = st.goal ? splitExists(st.goal) : null;
  if (!ex) return pieces(items, st);
  const map: Record<string, string> = {};
  ex.vars.forEach((v, i) => items[i] && (map[v] = unwrap(items[i])));
  const parts = ex.parts.map((p) => subst(p, map));
  const given = items.slice(ex.vars.length);
  const done: string[] = [];
  const left: string[] = [];
  parts.forEach((p, i) => {
    const g = given[i];
    if (!g || /^\?_|^_$/.test(g)) left.push(p);
    else done.push(p);
  });
  st.goal = left.length ? left.join(" ∧ ") : null;
  const take = `Take ${ex.vars.map((v) => formula(map[v] ?? v)).join(", ")}`;
  const known = done.length ? `; then ${done.map(sentence).join(" and ")}` : "";
  const remains = left.length ? `, and it remains to show that ${left.map(sentence).join(" and ")}` : "";
  return { text: `${take}${known}${remains}.` };
}

/** A statement in words, or null when the rules can only show it as code. */
function said(prop: string): string | null {
  const t = sentence(prop);
  return t.startsWith("`") ? null : t;
}

const IDENT = /^[\p{L}_][\p{L}\p{N}_'₀-₉]*$/u;

/** One side of an implication, in parentheses when a binder or arrow would otherwise swallow the rest. */
const side = (x: string) => {
  const t = x.trim();
  return /^(∀|∃|∃!|fun\b|λ|¬\s*∃|¬\s*∀)/.test(t) || topSplit(t, "→").length > 1 || topSplit(t, "↔").length > 1 ? `(${t})` : t;
};

/**
 * The goals a split leaves, in Lean's order: A ∧ B gives A, then B; A ↔ B gives A → B, then B → A.
 * `all` lists every conjunct, which is what an anonymous constructor ⟨a, b, c⟩ fills.
 */
function splitGoal(g: string | null): { parts: string[]; all: string[]; iff: boolean } | null {
  if (!g) return null;
  const t = unwrap(g);
  if (/^(∀|∃|¬|fun\b|λ)/.test(t)) return null;
  const iff = topSplit(t, "↔");
  if (iff.length === 2) {
    const [l, r] = iff.map(side);
    const parts = [`${l} → ${r}`, `${r} → ${l}`];
    return { parts, all: parts, iff: true };
  }
  if (topSplit(t, "→").length > 1) return null;
  const and = topSplit(t, "∧");
  if (and.length > 1) return { parts: [and[0], and.slice(1).join(" ∧ ")], all: and, iff: false };
  return null;
}

/** The labels for the branches of a split goal: "First, we show that …", then "Conversely, …" or "Next, …". */
function branchLabel(i: number, goal: string, iff: boolean): string {
  const lead = i === 0 ? "First" : iff ? "Conversely" : "Next";
  const w = said(goal);
  return w ? `${lead}, we show that ${w}.` : `${lead}, the ${iff ? (i === 0 ? "forward direction" : "converse") : "next part"}.`;
}

/** `obtain ⟨k, rfl⟩`: an equation used as rfl replaces its variable everywhere in the goal. */
function applyRfl(eq: string, st: State) {
  if (!st.goal) return;
  const sides = topSplit(eq, "=").map((x) => x.trim());
  if (sides.length !== 2) st.goal = null;
  else if (IDENT.test(sides[0])) st.goal = subst(st.goal, { [sides[0]]: sides[1] });
  else if (IDENT.test(sides[1])) st.goal = subst(st.goal, { [sides[1]]: sides[0] });
  else st.goal = null;
}

/**
 * A closing tactic in words. As the last tactic of its block it must close the goal, so when the goal
 * is known it says which: "Hence $a + b = b + a$, by algebra." The lemmas it is given are named.
 */
function closeWith(how: string, rest: string, st: State): string {
  const used = lemmaList(rest, st);
  const tail = `by ${how}${used ? `, using ${used}` : ""}`;
  if (st.last && st.goal === "False") return `This is a contradiction, ${tail}.`;
  const g = st.last && st.goal ? said(st.goal) : null;
  return g ? `Hence ${g}, ${tail}.` : `This follows ${tail}.`;
}

/** Tactics after which the goal is something new that the rules do not compute: forget it rather than repeat a stale one. */
const REPLACES = new Set([
  "induction", "induction'", "cases", "cases'", "rcases", "obtain", "match", "subst", "interval_cases", "fin_cases", "split_ifs", "split",
  "congr", "congr!", "gcongr", "apply", "refine", "refine'", "nth_rewrite", "nth_rw", "convert", "trans", "calc",
]);

/**
 * `refine ⟨fun h => ?_, foo⟩` against A ↔ B (or ⟨?_, ?_⟩ against A ∧ B): which parts are given, and
 * the goals left for the next lines, queued in order with what each starts from.
 */
function pieces(items: string[], st: State): Written {
  const sp = splitGoal(st.goal);
  const parts = sp ? (sp.iff ? sp.parts : sp.all) : [];
  if (!sp || parts.length !== items.length) {
    st.goal = null;
    return { text: "We build the statement from its parts.", kind: "plumbing" };
  }
  const given: string[] = [];
  const queue: Pending[] = [];
  items.forEach((raw, i) => {
    const it = raw.trim();
    const name = sp.iff ? (i === 0 ? "the forward direction" : "the converse") : said(parts[i]) ?? "one part";
    if (/^\?_$/.test(it)) {
      queue.push({ goal: parts[i], label: branchLabel(queue.length ? 1 : i, parts[i], sp.iff) });
      return;
    }
    const lam = /^(?:fun|λ)\s+([\p{L}_][\p{L}\p{N}_'₀-₉]*)\s*(?:=>|↦)\s*\?_$/u.exec(it);
    const imp = topSplit(unfoldGoal(parts[i]), "→");
    if (lam && imp.length > 1) {
      const [hyp, concl] = [imp[0], imp.slice(1).join(" → ")];
      const h = said(hyp), c = said(concl);
      const lead = queue.length || i ? (sp.iff ? "Conversely" : "Next") : "First";
      queue.push({ goal: concl, fact: [lam[1], hyp], label: h && c ? `${lead}, suppose ${h}; we show that ${c}.` : branchLabel(i, parts[i], sp.iff) });
      return;
    }
    if (/^\?_|^_$/.test(it) || /\?_/.test(it)) {
      queue.push({ goal: null, label: `${i ? "Next" : "First"}, ${name}.` });
      return;
    }
    const why = justify(it, st);
    given.push(`${name} ${sp.iff ? "holds " : ""}${why || "is immediate"}`.replace(/^(\S)/, (c) => c));
  });
  st.pending = queue;
  st.goal = queue[0]?.goal ?? null;
  const head = sp.iff ? "We prove both directions" : "We prove each part separately";
  const giv = given.length ? `; ${given.join("; ")}` : "";
  // One goal left and no bullets needed: say its label now and start on it.
  if (queue.length === 1) {
    const only = queue[0];
    if (only.fact) st.facts.set(only.fact[0], only.fact[1]);
    st.pending = [{ goal: only.goal, fact: only.fact }];
    return { text: `${head}${giv}. ${only.label ?? ""}`.trim(), kind: "step" };
  }
  return { text: `${head}${giv}.`, kind: "step" };
}

/** The branches of a case split on A ∨ B: each keeps the goal and starts from its alternative. */
function cases(alts: string[], ns: string[], goal: string | null): Pending[] {
  return alts.map((a, i) => {
    const n = ns[i];
    const w = said(a);
    const fact: [string, string] | undefined = n && IDENT.test(n) && n !== "rfl" ? [n, a] : undefined;
    // `rcases h with rfl | rfl`: the case substitutes, so the goal changes in a way not tracked here.
    const g = n === "rfl" ? null : n && !IDENT.test(n) ? goal : goal;
    return { goal: g, ...(fact ? { fact } : {}), ...(w ? { label: `Case ${i + 1}: ${w}.` } : {}) };
  });
}

/** A term that finishes the goal: say what it proves and why. */
function finish(term: string, st: State): string {
  const why = justify(term, st);
  if (st.goal === "False") return why ? `This is a contradiction, ${why}.` : "This is a contradiction.";
  if (st.goal) return withReason(`Hence ${sentence(st.goal)}`, why);
  return why ? `This follows ${why.replace(/^by `/, "from `")}.` : "This finishes the proof.";
}

/** `⟨p, np, pp⟩` closing an ∃: name the witness and what it satisfies. */
function conclude(tuple: string, st: State): string {
  const items = topSplit(tuple.replace(/^⟨|⟩$/g, ""));
  const ex = st.goal ? splitExists(st.goal) : null;
  if (!ex) return "This gives the statement, assembled from the facts above.";
  // ⟨_, _, rfl⟩: Lean reads the witnesses off the equation above.
  if (items.slice(0, ex.vars.length).some((x) => x.trim() === "_")) {
    const w = said(st.goal!);
    return w ? `Hence ${w}, with the witnesses read off from the line above.` : "This gives the statement, with the witnesses read off from the line above.";
  }
  const map: Record<string, string> = {};
  ex.vars.forEach((v, i) => items[i] && (map[v] = unwrap(items[i])));
  const parts = ex.parts.map((p) => subst(p, map));
  return `So ${ex.vars.map((v) => formula(map[v] ?? v)).join(", ")} ${ex.vars.length > 1 ? "satisfy" : "satisfies"} the statement: ${parts.map(sentence).join(" and ")}.`;
}

/** What a local definition is: `minFac (n ! + 1)` → "the smallest prime factor of n! + 1". */
function valueWords(v: string): string {
  const t = unwrap(v);
  const m = /^(?:Nat\.)?minFac\s+(.+)$/.exec(t);
  if (m) return `the smallest prime factor of ${formula(unwrap(m[1]))}`;
  const g = /^(?:Nat\.)?gcd\s+(\S+)\s+(\S+)$/.exec(t);
  if (g) return `the greatest common divisor of ${formula(g[1])} and ${formula(g[2])}`;
  return formula(t);
}

/**
 * What rw/simp use, in words: a fact by its statement, the induction hypothesis by name, a lemma by
 * its plain-words phrase (with its name), anything else by its name.
 */
function lemmaList(s: string, st: State): string {
  const m = /\[([^\]]*)\]/.exec(s);
  if (!m) return "";
  const items = topSplit(m[1]).map((x) => x.replace(/^←\s*/, "").trim()).filter((x) => x && !/^(show|by)\b/.test(x));
  const said = items.map((x) => {
    if (x === "*") return "all the hypotheses";
    if (/^(ih|IH|hind|ind)[\p{L}\p{N}_'₀-₉]*$/u.test(x)) return "the induction hypothesis";
    const f = factOf(x, st);
    if (f) return `the fact that ${sentence(f)}`;
    const name = x.replace(/\s.*$/, "").replace(/^@/, "");
    const local = st.lookup?.(name);
    // Rewriting with a definition's name unfolds it; with a theorem's name, uses it.
    if (local) return local.kind && !["theorem", "lemma"].includes(local.kind) ? `the definition of ${code(name)}` : `${code(name)} (proved above)`;
    const phrase = lemmaPhrase(name);
    if (!phrase && /^[A-Z]/.test(name.replace(/^.*\./, ""))) return `the definition of ${code(name)}`;
    if (!phrase) return code(name);
    // "that multiplication is commutative", but "splitting off the last term of a sum".
    return `${/\b(is|are|can|cannot|divides?|gives?|means|has|have|keeps?|respects?|equals|holds?)\b|[=≤<≠]/.test(phrase) ? "that " : ""}${phrase} (${code(name)})`;
  });
  const uniq = [...new Set(said)];
  const shown = uniq.slice(0, 4);
  const more = uniq.length - shown.length;
  const list = shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}` : shown.join("");
  return more > 0 ? `${list}, and ${more} more ${more === 1 ? "rule" : "rules"}` : list;
}

/* ---------------- The outline ---------------- */

/** Steps the rules could only describe generically say nothing to a reader: fold them with the plumbing. */
const GENERIC = new Set(["Introduce a local definition.", "State an intermediate fact.", "Introduce the hypotheses.", "Apply a lemma.", "Record a fact for later."]);

/**
 * The outline of a proof. `body` is the text after `:=`; `firstLine` is its line number in the file.
 * `ctx` (optional) gives the theorem and its file, so steps can name what they use.
 */
/** `goal` with the variable `v` replaced by `e`, when the goal is known. */
function substVar(goal: string | null, v: string, e: string): string | null {
  return goal ? subst(goal, { [v]: e }) : null;
}

const isHyp = (a: string) => /^(ih|IH|h|H)/.test(a) || a === "_";

/**
 * How a paper names one case of an induction or case split: "Base case: n = 0",
 * "Inductive step: …, assuming the statement for k". It also moves the goal into the case, and
 * records each induction hypothesis as a fact, so the case's own steps read against them.
 */
function caseLabel(ctor: string, args: string[], st: State): string {
  const ind = st.ind;
  const name = ctor.replace(/^.*\./, "");
  if (!ind) return `Case \`${name}\`.`;
  const v = ind.v;
  const terms = args.filter((a) => !isHyp(a));
  const hyps = args.filter((a) => isHyp(a) && a !== "_");
  const into = (e: string) => {
    st.goal = substVar(ind.goal, v, e);
  };
  // The induction hypotheses come last (`succ n hmn ih`: hmn is a side condition, ih the hypothesis).
  const assume = (xs: string[]) => {
    const ihs = hyps.slice(-xs.length);
    xs.forEach((x, i) => {
      const h = ihs[i];
      const f = substVar(ind.goal, v, x);
      if (h && f) st.facts.set(h, f);
      if (h) (st.ihFor ??= new Map()).set(h, x);
    });
    return xs.length ? `, assuming the statement for ${xs.map((x) => formula(x)).join(" and ")}` : "";
  };
  if (ind.kind === "induction") {
    switch (name) {
      case "zero":
        into("0");
        return `Base case: ${formula(`${v} = 0`)}.`;
      case "base":
      case "refl":
        st.goal = null;
        return "Base case.";
      case "one":
        into("1");
        return `Case ${formula(`${v} = 1`)}.`;
      case "succ": {
        const k = terms[0];
        if (!k || !hyps.length) {
          st.goal = k ? substVar(ind.goal, v, `${k} + 1`) : null;
          return `Inductive step: from ${formula(k ?? v)} to ${formula(`${k ?? v} + 1`)}.`;
        }
        assume([k]);
        into(`${k} + 1`);
        // Lean often reuses the name (`succ n ih`), so not "n = n + 1".
        return `Inductive step: assuming the statement for ${formula(k)}, we prove it for ${formula(`${k} + 1`)}.`;
      }
      case "pred": {
        // Induction on an integer: the step down, from −n to −n − 1.
        const k = terms[0];
        if (!k) {
          st.goal = null;
          return "Downward step.";
        }
        if (hyps.length) assume([`-${k}`]);
        into(`-${k} - 1`);
        return `Downward step: ${hyps.length ? `assuming the statement for ${formula(`-${k}`)}, we` : "we"} prove it for ${formula(`-${k} - 1`)}.`;
      }
      // Lists: said in words. The goal is not restated, since `x :: xs` inside it does not print as maths.
      case "nil":
        st.goal = null;
        return `Base case: ${formula(v)} is the empty list.`;
      case "cons": {
        const [x = "a", xs = "l"] = terms;
        const rest = assume([xs]);
        st.goal = null;
        return `Inductive step: ${formula(v)} has first element ${formula(x)} and the rest ${formula(xs)}${rest}.`;
      }
      case "prime":
        if (terms[0]) into(terms[0]);
        return `Case: ${formula(v)} is a prime${terms[0] ? ` ${formula(terms[0])}` : ""}.`;
      case "mul":
      case "add":
        if (terms.length === 2) {
          const op = name === "mul" ? "*" : "+";
          const rest = assume(terms);
          into(`${terms[0]} ${op} ${terms[1]}`);
          // Not "n = m n": the case's own names can reuse the induction variable's.
          return `Case of a ${name === "mul" ? "product" : "sum"} ${formula(`${terms[0]} ${op} ${terms[1]}`)}${rest}.`;
        }
    }
    // An eliminator this does not know: only hypotheses named ih… are taken as induction hypotheses.
    const ihs = hyps.filter((h) => /^(ih|IH)/.test(h));
    st.goal = null;
    return `Case \`${name}\`${terms.length ? ` (with ${terms.map((t) => formula(t)).join(", ")})` : ""}${ihs.length ? ", using the induction hypothesis" : ""}.`;
  }
  st.goal = ind.goal;
  if (name === "inl") return "First case.";
  if (name === "inr") return "Second case.";
  return `Case \`${name}\`${terms.length ? ` (with ${terms.map((t) => formula(t)).join(", ")})` : ""}.`;
}

export function proofOutline(body: string, firstLine: number, uses: string[] = [], ctx: ProseContext = {}): OutlineStep[] {
  const st: State = { facts: new Map(), goal: ctx.decl?.type?.trim() || null, lookup: ctx.lookup, pending: [], last: false };
  proofVars = new Set();
  for (const b of explicitBinders(ctx.decl?.binders ?? "")) for (const n of b.names) {
    if (/^h|^H/.test(n)) st.facts.set(n, b.type);
    else proofVars.add(n);
  }
  for (const m of (ctx.decl?.binders ?? "").matchAll(/[{⦃]([^{}⦃⦄:]+):/g)) for (const n of m[1].trim().split(/\s+/)) proofVars.add(n);

  const trimmed = body.replace(/^\s*:=\s*/, "");
  const tactic = /^\s*by\b/.test(trimmed);
  const lines = body.split("\n").map((text, i) => ({ text: i === 0 ? text.replace(/^\s*:=\s*/, "").replace(/^\s*by\b\s*/, "") : text, line: firstLine + i }));
  // The first line's leftover text sits at column 0 after stripping; give it the indentation of the next line.
  if (lines.length > 1 && lines[0].text.trim()) lines[0].text = " ".repeat(indentOf(lines.find((l, i) => i > 0 && l.text.trim())?.text ?? "")) + lines[0].text.trim();
  const units = parseUnits(lines, 0);

  const steps: OutlineStep[] = [];
  const walk = (us: Unit[], depth: number) => {
    for (let i = 0; i < us.length; i++) {
      const u = us[i];
      if (steps.length >= 80) return;
      const alt = /^(?:\||case\s)\s*([\p{L}_][\p{L}\p{N}_'.]*)((?:\s+[^\s=]+)*)\s*=>\s*([\s\S]*)$/u.exec(u.text);
      if (alt) {
        const args = alt[2].trim().split(/\s+/).filter(Boolean);
        const queued = st.pending.shift();
        let label: string;
        if (queued) {
          st.goal = queued.goal;
          if (queued.fact) st.facts.set(queued.fact[0], queued.fact[1]);
          label = queued.label ?? `Case \`${alt[1]}\`.`;
        } else label = caseLabel(alt[1], args, st);
        steps.push({ line: u.line, depth: Math.min(u.depth, 4), text: label, kind: "step" });
        const inline = alt[3].trim();
        const inner: Unit[] = inline ? [{ line: u.line, depth: u.depth + 1, text: inline, children: [] }, ...u.children] : u.children;
        const outer = st.ind;
        walk(inner, depth + 1);
        st.ind = outer;
        st.goal = outer?.goal ?? null;
        continue;
      }
      // A `·` case takes the next goal Lean queued for it, and says what it is.
      let rest: Pending[] | null = null;
      // `by_cases h : P` then `· case one` then the second case written without a bullet: it is the next goal.
      if (!u.bullet && i > 0 && us[i - 1].bullet && st.pending.length) {
        const next = st.pending.shift()!;
        st.pending = [];
        st.goal = next.goal;
        if (next.fact) st.facts.set(next.fact[0], next.fact[1]);
        if (next.label) steps.push({ line: u.line, depth: Math.min(u.depth, 4), text: next.label, kind: "step" });
      }
      if (u.bullet) {
        const next = st.pending.shift();
        rest = st.pending;
        st.pending = [];
        st.goal = next ? next.goal : null;
        if (next?.fact) st.facts.set(next.fact[0], next.fact[1]);
        if (next?.label) steps.push({ line: u.line, depth: Math.min(u.depth, 4), text: next.label, kind: "step" });
      }
      st.last = u.bullet ? !u.children.length : i === us.length - 1 && !u.children.length;
      // A contradiction inside a term: `… := le_of_not_ge fun h => …` — h is the negated claim.
      const goalBefore = st.goal;
      let w: Written | null = null;
      try {
        w = write(u, st, !tactic);
      } catch {
        w = null;
      }
      const k = stepKind(u.text);
      const word = /^[\w!?']+/.exec(u.text.trim())?.[0] ?? "";
      if (REPLACES.has(word) && !st.pending.length && !(word === "obtain" || word === "rcases" || word === "refine" || word === "refine'")) st.goal = null;
      if (w) {
        const kind = w.kind ?? (GENERIC.has(w.text) && k.kind === "step" ? "plumbing" : k.kind);
        steps.push({ line: u.line, depth: Math.min(u.depth, 4), text: w.text, kind, ...(k.auto ? { auto: k.auto } : {}) });
      }
      if (u.children.length) {
        // The children prove the claim just stated (have … := by / := le_of_not_ge fun h =>): that claim is their goal.
        const claim = /^(?:have|haveI|replace)\s+(?:[\p{L}_][\p{L}\p{N}_'₀-₉]*)?\s*:\s*(.+?)\s*:=/u.exec(u.text)?.[1];
        const contra = /\bfun\s+(\w+)\s*=>\s*$/.exec(u.text)?.[1];
        const saved = st.goal;
        const savedQueue = st.pending;
        if (claim || contra) st.pending = [];
        if (claim) st.goal = claim;
        if (contra && st.goal) {
          const neg = negateLean(st.goal);
          st.facts.set(contra, neg);
          steps.push({ line: u.line, depth: Math.min(u.depth + 1, 4), text: `Suppose, for contradiction, that ${sentence(neg)}.`, kind: "step" });
          st.goal = "False";
        }
        walk(u.children, depth + 1);
        if (claim || contra) st.pending = savedQueue;
        st.goal = claim || contra ? saved : st.goal;
        if (claim && goalBefore !== null && !contra) st.goal = goalBefore;
      }
      if (rest) {
        st.pending = rest;
        st.goal = rest[0]?.goal ?? null;
      }
    }
  };
  walk(units, 0);

  if (!tactic && !steps.length) {
    const names = uses.slice(0, 5).map((u) => `\`${u.replace(/^.*\./, "")}\``);
    return [{ line: firstLine, depth: 0, text: names.length ? `Built directly (a term proof) from ${names.join(", ")}.` : "Built directly as a term, without tactics.", kind: "step" }];
  }
  return steps;
}
