import { leanProse, leanToLatex, negateLean } from "./latex";
import { lemmaPhrase } from "./lemmas";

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
  lookup?: (name: string) => { binders: string; type: string } | undefined;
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

const CLOSERS: Record<string, string> = {
  omega: "integer arithmetic", linarith: "linear arithmetic", nlinarith: "non-linear arithmetic", polyrith: "polynomial arithmetic",
  positivity: "positivity", ring: "algebra", ring_nf: "algebra", field_simp: "clearing denominators", norm_num: "computation",
  decide: "direct computation", native_decide: "compiled computation (which trusts the compiler)", simp: "simplification",
  simp_all: "simplification", aesop: "automatic search", grind: "automatic reasoning", tauto: "propositional logic", trivial: "triviality",
  rfl: "definition", assumption: "an assumption", contradiction: "a contradiction among the hypotheses", exact_mod_cast: "a cast-adjusted fact",
  norm_cast: "removing casts", push_cast: "moving casts", gcongr: "comparing term by term", infer_instance: "instance search",
  fun_prop: "function properties", continuity: "continuity", measurability: "measurability", decide_eq_true: "computation", bound: "bounds",
};

/* ---------------- Reading formulas ---------------- */

const formula = (s: string) => {
  const t = leanToLatex(s.trim());
  return t.confidence > 0.4 && t.latex ? `$${t.latex}$` : `\`${s.trim().slice(0, 60)}\``;
};

/** A proposition as words with $…$ math, or the code when the rules cannot read it. */
const sentence = (s: string) => {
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
  const m = /^∃\s*(.+?),\s*(.+)$/.exec(goal.trim());
  if (!m) return null;
  const vars = m[1].replace(/[()]/g, " ").split(/\s*:\s*/)[0].split(/\s+/).filter((v) => v && v !== "_");
  const body = m[2].trim();
  // Nested ∃ after the first: ∃ a, ∃ b, P
  const inner = splitExists(body);
  if (inner) return { vars: [...vars, ...inner.vars], parts: inner.parts };
  return { vars, parts: topSplit(body, "∧") };
}

/** Replaces whole-word occurrences of names: subst("p ∣ n", {n: "(m + 1)"}). */
function subst(s: string, map: Record<string, string>): string {
  let out = s;
  for (const [k, v] of Object.entries(map)) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}_.'])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_'])`, "gu");
    out = out.replace(re, /^[\w.']+$/u.test(v) ? v : `(${v})`);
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
      if (!head || /^(fun|by|λ|_|rfl)$/.test(head)) continue;
      const base = head.replace(/\.(mp|mpr|1|2|symm|le|ne|ne'|trans|elim|resolve_left|resolve_right)$/, "");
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
    const u: Unit = { line: first.line, depth: d, text: text.replace(/\s*--.*$/, "").trim(), children: [] };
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
      const names = rest.replace(/[⟨⟩()]/g, " ").split(/[\s,]+/).filter((v) => v && !/^(rfl|_|-)$/.test(v));
      if (!names.length) return { text: "Introduce the hypotheses.", kind: "plumbing" };
      const said: string[] = [];
      for (const n of names) {
        const g = st.goal?.trim() ?? "";
        const forall = /^∀\s*([^,]+?),\s*(.+)$/.exec(g);
        const imp = topSplit(g, "→");
        if (forall) {
          const vs = forall[1].replace(/[()]/g, " ").split(/\s*:\s*/)[0].split(/\s+/).filter(Boolean);
          const v = vs[0];
          st.goal = vs.length > 1 ? `∀ ${vs.slice(1).join(" ")}${forall[1].includes(":") ? ` : ${forall[1].split(":").slice(1).join(":")}` : ""}, ${forall[2]}` : forall[2];
          if (v && v !== n) st.goal = subst(st.goal, { [v]: n });
          said.push(formula(n));
        } else if (imp.length > 1) {
          st.facts.set(n, imp[0]);
          st.goal = imp.slice(1).join(" → ");
          said.push(`assume ${sentence(imp[0])}`);
        } else said.push(/^h/.test(n) ? `\`${n}\`` : formula(n));
      }
      const vars = said.filter((x) => !x.startsWith("assume"));
      const hyps = said.filter((x) => x.startsWith("assume"));
      const parts = [vars.length ? `Let ${vars.join(", ")} be arbitrary` : "", ...hyps].filter(Boolean);
      const text = parts.join(", and ");
      return { text: `${text.charAt(0).toUpperCase()}${text.slice(1)}.` };
    }
    case "obtain":
    case "rcases": {
      const pat = /⟨([^⟩]*)⟩/.exec(rest)?.[1] ?? "";
      const src = (/:=\s*(.+)$/.exec(rest)?.[1] ?? (/ with /.test(rest) ? rest.split(/\s+with\s+/)[0] : rest)).trim();
      const names = topSplit(pat).map((x) => x.trim());
      // Alternatives: rcases h with h | h
      if (/\|/.test(rest) && !pat) return { text: `Consider the cases given by ${sourceWords(src, st)}.` };
      const stmt = statementOf(src, st);
      const ex = stmt ? splitExists(stmt) : null;
      if (ex && names.length) {
        const vars = names.slice(0, ex.vars.length);
        const map: Record<string, string> = {};
        ex.vars.forEach((v, i) => vars[i] && (map[v] = vars[i]));
        const parts = ex.parts.map((p) => subst(p, map));
        names.slice(ex.vars.length).forEach((h, i) => {
          if (h && h !== "_" && h !== "rfl" && parts[i]) st.facts.set(h, parts[i]);
        });
        const who = vars.filter((v) => v !== "_").map(formula).join(", ");
        const such = parts.length ? ` such that ${parts.map(sentence).join(" and ")}` : "";
        return { text: `By ${sourceWords(src, st)}, there ${vars.length > 1 ? "are" : "is"} ${who}${such}.` };
      }
      if (stmt && names.length > 1 && topSplit(stmt, "∧").length === names.length) {
        topSplit(stmt, "∧").forEach((p, i) => names[i] && names[i] !== "_" && st.facts.set(names[i], p));
        return { text: `By ${sourceWords(src, st)}, ${topSplit(stmt, "∧").map(sentence).join(" and ")}.` };
      }
      const got = names.filter((x) => x && x !== "_" && x !== "rfl");
      return { text: got.length ? `From ${sourceWords(src, st)}, obtain ${got.map((g) => `\`${g}\``).join(", ")}.` : `Take apart ${sourceWords(src, st)}.` };
    }
    case "use":
    case "exists":
    case "existsi": {
      const ws = topSplit(rest);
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
    case "constructor":
      return { text: st.goal && /↔/.test(st.goal) ? "We prove both directions." : "We prove each part separately." };
    case "left":
      return { text: "We prove the first alternative." };
    case "right":
      return { text: "We prove the second alternative." };
    case "rw":
    case "rwa":
    case "rewrite":
    case "simp_rw":
    case "nth_rewrite":
    case "nth_rw": {
      const at = / at (\S+)/.exec(rest)?.[1];
      const used = lemmaList(rest, st);
      return { text: `Rewrite ${at ? `\`${at}\`` : "the goal"} using ${used || "an equation"}.`, kind: "plumbing" };
    }
    case "simp":
    case "simp_all":
    case "dsimp":
    case "norm_num":
    case "field_simp": {
      const used = lemmaList(rest, st);
      const at = / at (\S+)/.exec(rest)?.[1];
      return { text: `Simplify${at ? ` \`${at}\`` : ""}${used ? ` using ${used}` : ""}.` };
    }
    case "exact":
    case "exacts":
    case "apply": {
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
      st.goal = rest.replace(/\s+from[\s\S]*$/, "").replace(/\s+by[\s\S]*$/, "");
      return { text: `It remains to show that ${sentence(st.goal)}.`, kind: "plumbing" };
    case "calc":
      return { text: calcText(u, rest, st) };
    case "induction":
    case "induction'": {
      const v = rest.split(/\s+/)[0];
      return { text: `We argue by induction on ${formula(v)}.` };
    }
    case "cases":
    case "cases'":
    case "rcases'":
    case "match": {
      const v = rest.split(/\s+/)[0];
      const f = st.facts.get(v);
      if (f && /∨/.test(f)) return { text: `Since ${sentence(f)}, we consider each case.` };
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
      const m = /^(?:(\w+)\s*:\s*)?(.+)$/.exec(rest);
      return { text: m ? `We distinguish whether ${sentence(m[2])} or not.` : "We split into two cases." };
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
    case "funext":
      return { text: "We compare both sides at each point." };
    case "push_neg":
      return { text: "Push the negation inwards.", kind: "plumbing" };
    case "contrapose":
    case "contrapose!":
      return { text: "We prove the contrapositive." };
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
      if (CLOSERS[word]) return { text: `This follows by ${CLOSERS[word]}.` };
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
    const stepRel = /^_\s*/.test(rel) ? rel.replace(/^_\s*/, "") : rel;
    const t = leanToLatex(stepRel).latex || stepRel;
    pieces.push(`$${/^_/.test(rel) ? "{}" : ""}${t}$${why ? ` (${why})` : ""}`);
  }
  u.children = [];
  return `We compute: ${pieces.join(", ")}.`;
}

/** How to call a source of facts: a named fact, a lemma (with its plain-words statement), or a term. */
function sourceWords(src: string, st: State): string {
  const t = unwrap(src);
  const f = factOf(t, st);
  if (f) return sentence(f);
  const [head, ...args] = words(t);
  const local = st.lookup?.(head.replace(/^@/, ""));
  const phrase = lemmaPhrase(head);
  const shown = args
    .filter((a) => !/^(\(by\b|by\b|_)/.test(a) && !factOf(a, st))
    .map((a) => formula(unwrap(a)));
  const name = phrase ? `${phrase} (${code(head)})` : code(head);
  return `${local || !phrase ? code(head) : name}${shown.length ? ` applied to ${shown.join(", ")}` : ""}`;
}

/** The statement a source proves, when it can be known: a fact, or a lemma of this file with its arguments filled in. */
function statementOf(src: string, st: State): string | null {
  const t = unwrap(src);
  const f = factOf(t, st);
  if (f) return f;
  const [head, ...args] = words(t);
  const local = st.lookup?.(head.replace(/^@/, ""));
  if (!local) return null;
  const params = explicitBinders(local.binders).flatMap((b) => b.names);
  const map: Record<string, string> = {};
  params.forEach((p, i) => {
    if (args[i] && !/^(\(by\b|by\b|_)/.test(args[i])) map[p] = unwrap(args[i]);
  });
  return subst(local.type, map);
}

/** `refine ⟨p, ?_, hp⟩` against the goal ∃ p, A ∧ B. */
function witness(tuple: string, st: State): Written {
  const items = topSplit(tuple.replace(/^⟨|⟩$/g, ""));
  const ex = st.goal ? splitExists(st.goal) : null;
  if (!ex) return { text: "We build the statement from its parts.", kind: "plumbing" };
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

/** A term that finishes the goal: say what it proves and why. */
function finish(term: string, st: State): string {
  const why = justify(term, st);
  if (st.goal === "False") return why ? `This is a contradiction, ${why}.` : "This is a contradiction.";
  if (st.goal) return withReason(`Hence ${sentence(st.goal)}`, why);
  return why ? `This follows ${why}.` : "This finishes the proof.";
}

/** `⟨p, np, pp⟩` closing an ∃: name the witness and what it satisfies. */
function conclude(tuple: string, st: State): string {
  const items = topSplit(tuple.replace(/^⟨|⟩$/g, ""));
  const ex = st.goal ? splitExists(st.goal) : null;
  if (!ex) return "This gives the statement, assembled from the facts above.";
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

/** Names inside [ … ] of rw/simp: facts by their statement, lemmas by name. */
function lemmaList(s: string, st: State): string {
  const m = /\[([^\]]*)\]/.exec(s);
  if (!m) return "";
  const items = topSplit(m[1]).map((x) => x.replace(/^←\s*/, ""));
  const shown = items.slice(0, 3).map((x) => {
    const f = factOf(x, st);
    return f ? sentence(f) : code(x.replace(/\s.*$/, ""));
  });
  return items.length > 3 ? `${shown.join(", ")} and ${items.length - 3} more` : shown.join(", ");
}

/* ---------------- The outline ---------------- */

/** Steps the rules could only describe generically say nothing to a reader: fold them with the plumbing. */
const GENERIC = new Set(["Introduce a local definition.", "State an intermediate fact.", "Introduce the hypotheses.", "Apply a lemma.", "Record a fact for later."]);

/**
 * The outline of a proof. `body` is the text after `:=`; `firstLine` is its line number in the file.
 * `ctx` (optional) gives the theorem and its file, so steps can name what they use.
 */
export function proofOutline(body: string, firstLine: number, uses: string[] = [], ctx: ProseContext = {}): OutlineStep[] {
  const st: State = { facts: new Map(), goal: ctx.decl?.type?.trim() || null, lookup: ctx.lookup };
  for (const b of explicitBinders(ctx.decl?.binders ?? "")) for (const n of b.names) if (/^h|^H/.test(n)) st.facts.set(n, b.type);

  const trimmed = body.replace(/^\s*:=\s*/, "");
  const tactic = /^\s*by\b/.test(trimmed);
  const lines = body.split("\n").map((text, i) => ({ text: i === 0 ? text.replace(/^\s*:=\s*/, "").replace(/^\s*by\b\s*/, "") : text, line: firstLine + i }));
  // The first line's leftover text sits at column 0 after stripping; give it the indentation of the next line.
  if (lines.length > 1 && lines[0].text.trim()) lines[0].text = " ".repeat(indentOf(lines.find((l, i) => i > 0 && l.text.trim())?.text ?? "")) + lines[0].text.trim();
  const units = parseUnits(lines, 0);

  const steps: OutlineStep[] = [];
  const walk = (us: Unit[], depth: number) => {
    for (const u of us) {
      if (steps.length >= 80) return;
      // A contradiction inside a term: `… := le_of_not_ge fun h => …` — h is the negated claim.
      const goalBefore = st.goal;
      let w: Written | null = null;
      try {
        w = write(u, st, !tactic);
      } catch {
        w = null;
      }
      const k = stepKind(u.text);
      if (w) {
        const kind = w.kind ?? (GENERIC.has(w.text) && k.kind === "step" ? "plumbing" : k.kind);
        steps.push({ line: u.line, depth: Math.min(u.depth, 4), text: w.text, kind, ...(k.auto ? { auto: k.auto } : {}) });
      }
      if (u.children.length) {
        // The children prove the claim just stated (have … := by / := le_of_not_ge fun h =>): that claim is their goal.
        const claim = /^(?:have|haveI|replace)\s+(?:[\p{L}_][\p{L}\p{N}_'₀-₉]*)?\s*:\s*(.+?)\s*:=/u.exec(u.text)?.[1];
        const contra = /\bfun\s+(\w+)\s*=>\s*$/.exec(u.text)?.[1];
        const saved = st.goal;
        if (claim) st.goal = claim;
        if (contra && st.goal) {
          const neg = negateLean(st.goal);
          st.facts.set(contra, neg);
          steps.push({ line: u.line, depth: Math.min(u.depth + 1, 4), text: `Suppose, for contradiction, that ${sentence(neg)}.`, kind: "step" });
          st.goal = "False";
        }
        walk(u.children, depth + 1);
        st.goal = claim || contra ? saved : st.goal;
        if (claim && goalBefore !== null && !contra) st.goal = goalBefore;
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
