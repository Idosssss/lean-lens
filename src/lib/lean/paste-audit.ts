import { describeInstance, definitionText, ruleStatement, type RuleStatement } from "./latex";
import { DEFINITION_KINDS, isProposition, parseLean, type Decl } from "./parse";

/**
 * The audit behind "Paste Lean code": everything Lean Lens can say about a piece of Lean read as
 * text, with no repository, no build and no AI. It runs in the browser, so pasted code never
 * leaves the reader's machine. What it cannot do is compile: for Lean's own verdict, `#audit`.
 *
 * It looks for the ways an autoformalized proof goes wrong while still compiling: a `sorry` in a
 * helper, an `axiom` that assumes the hard part, hypotheses that contradict each other or pin a
 * variable to one value, and definitions that define nothing.
 */

export type Tone = "negative" | "warning" | "neutral";

export interface Finding {
  tone: Tone;
  title: string;
  detail: string;
}

export interface AuditedDecl {
  decl: Decl;
  isProp: boolean;
  /** Theorems: the statement in mathematics, made by rules. */
  rules: RuleStatement | null;
  /** Definitions: the definition in mathematics, when rules can say it reliably. */
  definition: string;
  /** Shortest chain of pasted declarations from this one to a written `sorry`/`admit`. */
  sorryPath: string[] | null;
  /** For each `axiom` declared in the paste that this rests on, the chain down to it. */
  axiomPaths: { axiom: string; path: string[] }[];
  hidden: { code: string; note: string }[];
  /** Definitions of the paste it relies on, nearest first. */
  relies: AuditedDecl[];
  findings: Finding[];
}

export interface PasteAudit {
  decls: AuditedDecl[];
  imports: string[];
  stray: { line: number; text: string }[];
}

/**
 * Why a definition looks vacuous, in one sentence for a reader, or null when it looks like a real
 * definition. A vacuous definition is the quietest way for an autoformalized proof to compile while
 * proving nothing: `def IsProperColoring … : Prop := True` makes every colouring "proper".
 *
 * `d.kind` is "def", "abbrev", "structure", …; `d.binders` is the text of the arguments, e.g.
 * "(n : ℕ) (c : Fin n → Fin 3)"; `d.type` is the declared type ("Prop", "ℕ", or "" when omitted);
 * `body` is the definition's value with `:=` removed and trimmed ("True", "fun x => x ∈ S", …).
 */
export function vacuityReason(d: Decl, body: string): string | null {
  // TODO(human)
  return null;
}

/* ---------------- dependencies inside the paste ---------------- */

function resolver(decls: Decl[]) {
  const byKey = new Map<string, Decl>();
  for (const d of decls) {
    if (d.kind === "example") continue;
    byKey.set(d.fullName, d);
    if (!byKey.has(d.name)) byKey.set(d.name, d);
    const short = d.fullName.replace(/^.*\./, "");
    if (!byKey.has(short)) byKey.set(short, d);
  }
  /** The pasted declarations `d` refers to, in order of first mention. */
  return (d: Decl): Decl[] => {
    const out: Decl[] = [];
    for (const t of [...d.signatureTokens, ...d.bodyTokens]) {
      const hit = byKey.get(t) ?? byKey.get(t.replace(/^.*\./, ""));
      if (hit && hit !== d && !out.includes(hit)) out.push(hit);
    }
    return out;
  };
}

/** Breadth-first: the shortest chain from `start` to a declaration satisfying `done`. */
function shortestPath(start: Decl, uses: (d: Decl) => Decl[], done: (d: Decl) => boolean, skipStart = false): string[] | null {
  const prev = new Map<Decl, Decl | null>([[start, null]]);
  const queue = [start];
  while (queue.length) {
    const cur = queue.shift()!;
    if (done(cur) && !(skipStart && cur === start)) {
      const chain: string[] = [];
      for (let n: Decl | null = cur; n; n = prev.get(n) ?? null) chain.unshift(n.name);
      return chain;
    }
    for (const u of uses(cur))
      if (!prev.has(u)) {
        prev.set(u, cur);
        queue.push(u);
      }
  }
  return null;
}

function reachable(start: Decl, uses: (d: Decl) => Decl[]): Decl[] {
  const seen = new Set<Decl>([start]);
  const queue = [start];
  const out: Decl[] = [];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const u of uses(cur))
      if (!seen.has(u)) {
        seen.add(u);
        out.push(u);
        queue.push(u);
      }
  }
  return out;
}

/* ---------------- hypotheses that say too much ---------------- */

const INTEGER_TYPES = /^(ℕ|Nat|ℤ|Int)$/;

/** `(n m : ℕ)` → n, m are integers; natural numbers also get the bound n ≥ 0. */
function integerVariables(binders: string): Map<string, { natural: boolean }> {
  const out = new Map<string, { natural: boolean }>();
  for (const m of binders.matchAll(/[({]\s*([^():{}[\]]+?)\s*:\s*([^():{}[\]]+?)\s*[)}]/g)) {
    const ty = m[2].trim();
    if (!INTEGER_TYPES.test(ty)) continue;
    for (const n of m[1].trim().split(/\s+/)) out.set(n, { natural: /^(ℕ|Nat)$/.test(ty) });
  }
  return out;
}

/** `(h : 2 < n)` → { name: "h", text: "2 < n" } for every hypothesis written as a binder. */
function hypotheses(binders: string): { name: string; text: string }[] {
  const out: { name: string; text: string }[] = [];
  for (const m of binders.matchAll(/\(\s*([\w'₀-₉]+)\s*:\s*([^()]+(?:\([^()]*\)[^()]*)*)\)/g)) {
    const text = m[2].trim();
    if (/[<>≤≥=≠]|^False$|^¬/.test(text) && !/→|∀|∃|fun\b/.test(text)) out.push({ name: m[1], text });
  }
  return out;
}

/**
 * Hypotheses that contradict each other (2 < n and n < 2) make a theorem vacuously true; one that
 * pins a variable to a single value (p = 5) turns a general theorem into one example. Read from
 * bounds against integer literals on ℕ/ℤ variables, which is where autoformalizers slip.
 */
function boundFindings(d: Decl): Finding[] {
  const vars = integerVariables(d.binders);
  const hyps = hypotheses(d.binders);
  const out: Finding[] = [];
  const falseHyp = hyps.find((h) => h.text === "False");
  if (falseHyp)
    out.push({ tone: "negative", title: "A hypothesis is False", detail: `\`${falseHyp.name} : False\` can never hold, so the theorem says nothing.` });

  const bounds = new Map<string, { lo: number; hi: number; why: string[] }>();
  for (const [v, info] of vars) bounds.set(v, { lo: info.natural ? 0 : -Infinity, hi: Infinity, why: [] });
  const num = (s: string) => (/^-?\d+$/.test(s) ? Number(s) : null);
  for (const h of hyps) {
    const m = /^(\S+)\s*(<|≤|>|≥|=)\s*(\S+)$/.exec(h.text);
    if (!m) continue;
    let [, a, op, b] = m;
    // Put the variable on the left: 2 < n becomes n > 2.
    if (num(a) !== null && bounds.has(b)) {
      [a, b] = [b, a];
      op = { "<": ">", "≤": "≥", ">": "<", "≥": "≤", "=": "=" }[op]!;
    }
    const c = num(b);
    const bd = bounds.get(a);
    if (c === null || !bd) continue;
    if (op === "<") bd.hi = Math.min(bd.hi, c - 1);
    if (op === "≤") bd.hi = Math.min(bd.hi, c);
    if (op === ">") bd.lo = Math.max(bd.lo, c + 1);
    if (op === "≥") bd.lo = Math.max(bd.lo, c);
    if (op === "=") {
      bd.lo = Math.max(bd.lo, c);
      bd.hi = Math.min(bd.hi, c);
    }
    bd.why.push(h.text);
  }
  for (const [v, bd] of bounds) {
    if (!bd.why.length) continue;
    const said = bd.why.map((w) => `\`${w}\``).join(" and ");
    if (bd.lo > bd.hi)
      out.push({
        tone: "negative",
        title: "The hypotheses contradict each other",
        detail: `${said}${vars.get(v)?.natural ? ` (with ${v} a natural number)` : ""}: no ${v} satisfies them, so the theorem is true for no reason and proves nothing.`,
      });
    else if (bd.lo === bd.hi)
      out.push({
        tone: "warning",
        title: `A hypothesis fixes ${v} = ${bd.lo}`,
        detail: `${said} ${bd.why.length > 1 ? "leave" : "leaves"} only one value of ${v}: the theorem is about that single case, not the general statement its name suggests.`,
      });
  }
  return out;
}

/* ---------------- the audit ---------------- */

export function auditPaste(src: string): PasteAudit {
  const parsed = parseLean(src);
  const decls = parsed.decls;
  const uses = resolver(decls);
  const written = (d: Decl) => d.flags.some((f) => f.kind === "sorry" || f.kind === "admit");
  const axioms = decls.filter((d) => d.kind === "axiom");

  const base = new Map<Decl, AuditedDecl>();
  for (const d of decls) {
    const isProp = isProposition(d);
    const body = d.source.slice(d.bodyOffset).replace(/^\s*:=\s*/, "").trim();
    const findings: Finding[] = [];
    if (DEFINITION_KINDS.includes(d.kind)) {
      const why = vacuityReason(d, body);
      if (why) findings.push({ tone: "warning", title: "This definition looks vacuous", detail: why });
    }
    base.set(d, {
      decl: d,
      isProp,
      rules: isProp ? ruleStatement(d.kind, d.name, d.binders, d.type) : null,
      definition: isProp ? "" : definitionText(d.kind, d.fullName, d.binders, d.source.slice(d.bodyOffset)),
      sorryPath: null,
      axiomPaths: [],
      hidden: [...d.binders.matchAll(/\[([^[\]]+)\]/g)].map((m) => ({ code: `[${m[1]}]`, note: describeInstance(`[${m[1]}]`).note })),
      relies: [],
      findings,
    });
  }

  for (const d of decls) {
    const a = base.get(d)!;
    a.sorryPath = written(d) ? [d.name] : shortestPath(d, uses, written);
    for (const ax of axioms) {
      if (ax === d) continue;
      const path = shortestPath(d, uses, (x) => x === ax);
      if (path) a.axiomPaths.push({ axiom: ax.name, path });
    }
    a.relies = reachable(d, uses)
      .filter((x) => DEFINITION_KINDS.includes(x.kind) && x.kind !== "instance")
      .map((x) => base.get(x)!);
    if (a.isProp) {
      a.findings.push(...boundFindings(d));
      for (const r of a.relies) {
        const vac = r.findings.find((f) => f.title === "This definition looks vacuous");
        if (vac)
          a.findings.push({
            tone: "negative",
            title: `Relies on a vacuous definition: ${r.decl.name}`,
            detail: `${vac.detail} So this theorem may be proved without proving what its name says.`,
          });
      }
    }
  }
  return { decls: decls.filter((d) => d.kind !== "example" || d.flags.length).map((d) => base.get(d)!), imports: parsed.imports, stray: parsed.stray };
}
