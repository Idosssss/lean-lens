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
  /** Shortest chain to a declaration proved by native_decide (trusts compiled code). */
  nativePath: string[] | null;
  hidden: { code: string; note: string }[];
  /** Definitions of the paste it relies on, nearest first. */
  relies: AuditedDecl[];
  findings: Finding[];
  /** The file's `variable` commands in scope here, which Lean adds to the statement when it uses them. */
  variables: string[];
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
  if (!body) return null;
  // Strip the lambdas: `fun n c => True` has the same body as `True` once its arguments are bound.
  const lambda = /^(?:fun|λ)\s+([^=]*?)\s*=>\s*/u;
  let core = body;
  const lambdaArgs: string[] = [];
  for (let m = lambda.exec(core); m; m = lambda.exec(core)) {
    lambdaArgs.push(...m[1].replace(/[()]/g, " ").split(/\s+/).filter((x) => x && x !== ":" && !/^[:\p{S}]/u.test(x)));
    core = core.slice(m[0].length).trim();
  }
  core = core.replace(/^\(\s*([\s\S]*?)\s*\)$/u, "$1");
  const tail = lambdaArgs.length ? " for every argument" : "";
  if (/^(True|⊤)$/u.test(core)) return `Its value is True${tail}, so everything satisfies it and any theorem that uses it says nothing about the intended notion.`;
  if (/^(False|⊥)$/u.test(core)) return `Its value is False${tail}, so nothing satisfies it: a theorem that assumes it holds vacuously.`;
  if (/^(sorry|admit)$/.test(core)) return "Its value is sorry: the definition was never written, so nothing proved about it means anything yet.";
  // A proposition that never looks at its arguments is a constant: it cannot single anything out.
  const isPropDef = d.type.trim() === "Prop" || /→\s*Prop$/.test(d.type.trim());
  const args = [...d.binders.matchAll(/[({]\s*([^:(){}]+?)\s*:/g)].flatMap((m) => m[1].split(/\s+/)).concat(lambdaArgs).filter((x) => x && x !== "_");
  if (isPropDef && args.length > 0) {
    const mentions = (x: string) => new RegExp(`(^|[^\\p{L}\\p{N}_'.])${x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}_'])`, "u").test(core);
    if (!args.some(mentions)) return `It is a proposition about ${args.join(", ")} whose value never mentions ${args.length > 1 ? "them" : "it"}, so it is the same statement for every input.`;
  }
  return null;
}

/**
 * The docstring promises one inequality and the code states another: "strictly below c" over
 * `≤ c`, or "at most" over `<`. The proof then checks a different statement than the one described,
 * and Lean has no way to notice: comments are not checked.
 */
export function docMismatch(d: Decl): Finding | null {
  if (!d.doc) return null;
  const doc = d.doc.toLowerCase();
  // Arrows and pipes are not comparisons.
  const code = d.source.replace(/=>|->|<-|<\||\|>|<;>|<\$>|<\*>/g, " ");
  const strictInCode = /[<>]/.test(code);
  const weakInCode = /[≤≥]/.test(code);
  const saysStrict = /\bstrictly\b|\b(less|smaller|fewer|greater|larger|more) than\b|\bbelow\b|\babove\b|\bexceeds?\b/.test(doc) && !/\bor equal\b/.test(doc);
  const saysWeak = /\bat (most|least)\b|\bno (more|less|fewer) than\b|\bor equal\b|\bdoes not exceed\b/.test(doc);
  if (saysStrict && weakInCode && !strictInCode)
    return {
      tone: "warning",
      title: "The comment says strict, the code says ≤",
      detail: "The docstring describes a strict inequality, but the code only uses ≤ or ≥. The proof checks the weaker statement; check which one was meant.",
    };
  if (saysWeak && strictInCode && !weakInCode)
    return {
      tone: "warning",
      title: "The comment says ≤, the code says strict",
      detail: "The docstring says “at most” or “at least”, but the code uses < or >. Check which inequality was meant.",
    };
  return null;
}

/** A side of a comparison simple enough to compare as text: a name, a number, `x'`, `a₁`. */
const ATOM = String.raw`[\p{L}\p{N}_'.]+`;

/**
 * Two comparisons that can never hold together, asked for in the same branch of a definition:
 * `a < b → b < a → …` or `x < y ∧ y ≤ x`. Whatever the definition demands after them is never
 * demanded, so every input satisfies it (the "dense integers" trap). Branches of `∨`/`↔` are read
 * separately, so trichotomy (`a < b ∨ b < a ∨ a = b`) is fine, and a negated comparison
 * (`a < b → ¬ b < a`, or `… → b < a → False`) is the definition of asymmetry, not a slip.
 */
export function impossiblePair(text: string): { said: string; a: string; b: string } | null {
  const clean = text.replace(/=>|->|<-|<\||\|>|<;>|<\$>|<\*>/g, " ");
  const re = new RegExp(`(${ATOM})\\s*(<|≤|>|≥)\\s*(${ATOM})`, "gu");
  // Branches: `∨`, `↔`, and the arms of `if … then … else` and `match … | …`.
  for (const part of clean.split(/∨|↔|\bthen\b|\belse\b|\|/u)) {
    const seen: { a: string; b: string; strict: boolean; text: string }[] = [];
    for (const m of part.matchAll(re)) {
      const before = part.slice(0, m.index);
      const after = part.slice(m.index + m[0].length);
      if (/¬\s*\(?\s*$/u.test(before) || /^\s*\)?\s*→\s*False\b/u.test(after)) continue;
      // Both sides must be whole terms: `gcd n k < k` is not `k < k`, and `-π < x` is not `π < x`.
      if (!/(^|[(,→∧⟨:])\s*$/u.test(before) || !/^\s*($|[),→∧⟩:])/u.test(after)) continue;
      let [, a, op, b] = m;
      if (op === ">" || op === "≥") {
        [a, b] = [b, a];
        op = op === ">" ? "<" : "≤";
      }
      seen.push({ a, b, strict: op === "<", text: m[0].replace(/\s+/g, " ") });
    }
    for (const x of seen) {
      if (x.strict && x.a === x.b) return { said: `\`${x.text}\``, a: x.a, b: x.b };
      const y = seen.find((s) => s !== x && s.a === x.b && s.b === x.a && (s.strict || x.strict));
      if (y) return { said: `\`${x.text}\` and \`${y.text}\``, a: x.a, b: x.b };
    }
  }
  return null;
}

/**
 * A definition whose name promises uniformity but whose quantifiers let the witness depend on the
 * point: `∀ x, ∀ ε > 0, ∃ δ > 0, …` is plain continuity, `∀ x, ∀ ε > 0, ∃ N, …` plain convergence.
 * A `∀` over a tolerance (written `ε > 0`, or named like ε) may come first; one over a point may not.
 */
export function quantifierOrder(d: Decl, body: string): string | null {
  if (!/uniform/i.test(d.name)) return null;
  const qs = [...body.matchAll(/([∀∃])\s*([^,]+?),/gu)].map((m) => {
    const tolerance = /[>≥]\s*0\b/u.test(m[2]);
    const vars = m[2].replace(/[<>≤≥∈:][\s\S]*$/u, "").replace(/[()]/g, " ").trim().split(/\s+/).filter(Boolean);
    return { q: m[1], vars, tolerance };
  });
  const first = qs.findIndex((q) => q.q === "∃");
  if (first <= 0) return null;
  const points = qs
    .slice(0, first)
    .filter((q) => q.q === "∀" && !q.tolerance)
    .flatMap((q) => q.vars)
    .filter((v) => !/^(ε|ϵ|eps|η)/u.test(v));
  if (!points.length) return null;
  const witness = qs[first].vars[0] ?? "the witness";
  const p = points[0];
  return `Its name says uniform, but \`∃ ${witness}\` comes after \`∀ ${p}\`, so ${witness} may depend on ${p}. That is the pointwise notion; the uniform one chooses ${witness} before ${p}.`;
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
  const pair = impossiblePair(hyps.map((h) => h.text).join(" → "));
  if (pair)
    out.push({
      tone: "negative",
      title: "The hypotheses contradict each other",
      detail: `The theorem assumes ${pair.said}, which can never both hold, so it is true for no reason and proves nothing.`,
    });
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
    if (bd.lo > bd.hi && !out.some((f) => f.title === "The hypotheses contradict each other"))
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
      const pair = why || !/(^|→\s*)Prop$/.test(d.type.trim()) ? null : impossiblePair(body);
      if (pair)
        findings.push({
          tone: "warning",
          title: "Two conditions here can never hold together",
          detail: `It asks for ${pair.said} at once, which no ${pair.a === pair.b ? pair.a : `${pair.a} and ${pair.b}`} can satisfy. What it demands after them is never really demanded, so every input passes.`,
        });
      const order = quantifierOrder(d, body);
      if (order) findings.push({ tone: "warning", title: "The quantifiers let the choice depend on the point", detail: order });
    }
    const mismatch = docMismatch(d);
    if (mismatch) findings.push(mismatch);
    base.set(d, {
      decl: d,
      isProp,
      rules: isProp ? ruleStatement(d.kind, d.name, d.binders, d.type) : null,
      definition: isProp ? "" : definitionText(d.kind, d.fullName, d.binders, d.source.slice(d.bodyOffset)),
      sorryPath: null,
      axiomPaths: [],
      nativePath: null,
      hidden: [...d.binders.matchAll(/\[([^[\]]+)\]/g)].map((m) => ({ code: `[${m[1]}]`, note: describeInstance(`[${m[1]}]`).note })),
      relies: [],
      findings,
      variables: parsed.variables.filter((v) => v.line < d.startLine && v.scope.every((id, i) => d.scope[i] === id)).map((v) => v.text),
    });
  }

  for (const d of decls) {
    const a = base.get(d)!;
    a.sorryPath = written(d) ? [d.name] : shortestPath(d, uses, written);
    a.nativePath = shortestPath(d, uses, (x) => x.flags.some((f) => f.kind === "native_decide"));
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
        const off = r.findings.find((f) => f.title.startsWith("The comment says"));
        if (off)
          a.findings.push({
            tone: "warning",
            title: `${r.decl.name} may not say what its comment says`,
            detail: `${off.detail} This theorem is about the definition as written.`,
          });
        const pair = r.findings.find((f) => f.title === "Two conditions here can never hold together");
        if (pair)
          a.findings.push({
            tone: "negative",
            title: `${r.decl.name} asks for something impossible`,
            detail: `${pair.detail} So this theorem may hold for every input, without proving what its name says.`,
          });
        const order = r.findings.find((f) => f.title === "The quantifiers let the choice depend on the point");
        if (order)
          a.findings.push({
            tone: "warning",
            title: `${r.decl.name} may not be the uniform notion`,
            detail: `${order.detail} This theorem is about the definition as written.`,
          });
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
