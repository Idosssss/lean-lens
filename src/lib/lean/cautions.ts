/**
 * Where a reader could be misled, found by rules (no AI): the places in one declaration where
 * Lean's arithmetic or conventions differ from a paper's, each named with the actual expression
 * and a small worked example. Unlike the general checklist in traps.ts, a caution here points at
 * a specific spot and is dropped when a hypothesis already rules the problem out: `n - 1` is
 * flagged, but not when `0 < n` is assumed.
 */
import { table } from "./table";
import { looksLikeProp, parseTerm, splitBinders, termLatex, type TermNode as Node } from "./latex";

export type CautionTopic = "natural_subtraction" | "division_by_zero" | "coercion" | "vacuous_hypothesis" | "unusual_definition" | "other";

export interface Caution {
  topic: CautionTopic;
  severity: "note" | "caution" | "serious";
  /** A short label for the pill. */
  title: string;
  /** What to watch for here, with $…$ math. */
  message: string;
}

type Num = "N" | "Z" | "Q" | "R" | "C";

const TYPE_OF: Record<string, Num> = table({ ℕ: "N", Nat: "N", ℤ: "Z", Int: "Z", ℚ: "Q", Rat: "Q", ℝ: "R", Real: "R", ℂ: "C", Complex: "C" });
const NAME: Record<Num, string> = { N: "natural numbers", Z: "integers", Q: "rationals", R: "real numbers", C: "complex numbers" };
/** Functions whose value is a natural number whatever their argument. */
const NAT_VALUED = /(^|\.)(card|ncard|length|natAbs|toNat|sqrt|log|size|natDegree|count|factorization|totient|gcd|lcm|succ|pred|factorial|choose)$/;

export interface CautionContext {
  /** Field types of the file's structures: `Buffer.queued` → `Nat`. */
  fields?: Record<string, string>;
  /** Result types of the file's definitions: `splitBytes` → `Nat`. */
  returns?: Record<string, string>;
}

interface Env {
  vars: Map<string, string>;
  fields: Record<string, string>;
  returns: Record<string, string>;
  /** Facts the hypotheses give, as `a ≤ b`, `a < b`, `a ≠ 0` over printed terms. */
  facts: Set<string>;
}

const tex = (n: Node) => termLatex(n).latex;
const m = (s: string) => `$${s}$`;

/** An operand as printed inside a bigger expression: (x - y) keeps its brackets. */
function side(n: Node): string {
  const inner = strip(n);
  return inner.k === "bin" && ["+", "-", "*", "/", "%"].includes(inner.op) ? `(${tex(inner)})` : tex(inner);
}

function strip(n: Node): Node {
  return n.k === "wrap" && n.l === "(" ? strip(n.e) : n;
}

/** The number system a term lives in, when the variables and fields say so. */
function numType(raw: Node, env: Env): Num | null {
  const n = strip(raw);
  switch (n.k) {
    case "id": {
      const t = env.vars.get(n.v) ?? env.returns[n.v];
      if (t) return TYPE_OF[t] ?? null;
      // s.queued: the field's type, from the structure s belongs to.
      const dot = /^([\p{L}_][\p{L}\p{N}_']*)\.([\p{L}_][\p{L}\p{N}_']*)$/u.exec(n.v);
      if (dot) {
        const owner = env.vars.get(dot[1]);
        const ft = owner ? (env.fields[`${owner}.${dot[2]}`] ?? env.fields[`${owner.replace(/^.*\./, "")}.${dot[2]}`]) : undefined;
        if (ft) return TYPE_OF[ft] ?? null;
      }
      return null;
    }
    case "cast":
      return n.ty.k === "id" ? (TYPE_OF[n.ty.v] ?? null) : null;
    case "bin":
      if (["+", "-", "*", "/", "%", "^"].includes(n.op)) return numType(n.l, env) ?? (n.op === "^" ? null : numType(n.r, env));
      return null;
    case "un":
      return n.op === "-" ? numType(n.e, env) : null;
    case "app":
      if (n.f.k === "id" && env.returns[n.f.v]) return TYPE_OF[env.returns[n.f.v]] ?? null;
      if (n.f.k === "id" && NAT_VALUED.test(n.f.v)) return "N";
      return null;
    default:
      return null;
  }
}

function walk(n: Node, visit: (n: Node, parent: Node | null) => void, parent: Node | null = null) {
  visit(n, parent);
  switch (n.k) {
    case "app":
      walk(n.f, visit, n);
      for (const a of n.args) walk(a, visit, n);
      break;
    case "bin":
      walk(n.l, visit, n);
      walk(n.r, visit, n);
      break;
    case "un":
    case "post":
    case "wrap":
      walk(n.e, visit, n);
      break;
    case "cast":
      walk(n.e, visit, n);
      break;
    case "bind":
      if (n.bound) walk(n.bound.e, visit, n);
      walk(n.body, visit, n);
      break;
    case "big":
      if (n.dom) walk(n.dom.e, visit, n);
      if (n.hi) walk(n.hi, visit, n);
      walk(n.body, visit, n);
      break;
    case "setb":
      walk(n.body, visit, n);
      break;
    case "setl":
    case "tuple":
      for (const x of n.items) walk(x, visit, n);
      break;
  }
}

/** Facts stated by a hypothesis: `a ≤ b` and `b ≥ a` both become "a ≤ b". */
function addFacts(n: Node, facts: Set<string>) {
  walk(n, (x) => {
    if (x.k !== "bin") return;
    const [l, r] = [tex(strip(x.l)), tex(strip(x.r))];
    if (x.op === "≤" || x.op === "<") facts.add(`${l} ${x.op} ${r}`);
    else if (x.op === "≥" || x.op === ">") facts.add(`${r} ${x.op === "≥" ? "≤" : "<"} ${l}`);
    else if (x.op === "≠") {
      facts.add(`${l} ≠ ${r}`);
      facts.add(`${r} ≠ ${l}`);
    }
  });
}

/** Prime p gives 2 ≤ p, which subtraction and division checks can use. */
function primeFacts(text: string, facts: Set<string>) {
  for (const mm of text.matchAll(/(?:^|[\s(])(?:Nat\.)?Prime\s+([\p{L}_][\p{L}\p{N}_']*)|([\p{L}_][\p{L}\p{N}_']*)\.Prime\b/gu)) {
    const p = mm[1] ?? mm[2];
    if (p) facts.add(`2 ≤ ${p}`);
  }
}

/** The best lower bound the hypotheses give for `x`: from `c ≤ x`, `c < x` and `x ≠ 0`. */
function lowerBound(x: string, facts: Set<string>): number {
  let best = 0;
  for (const f of facts) {
    const le = /^(\d+) (≤|<) (.+)$/.exec(f);
    if (le && le[3] === x) best = Math.max(best, Number(le[1]) + (le[2] === "<" ? 1 : 0));
    if (f === `${x} ≠ 0`) best = Math.max(best, 1);
  }
  return best;
}

/** Whether the hypotheses already say `small ≤ big`. */
function knownAtMost(small: string, big: string, facts: Set<string>): boolean {
  if (facts.has(`${small} ≤ ${big}`) || facts.has(`${small} < ${big}`)) return true;
  // A number: 1 ≤ n follows from 0 < n, n ≠ 0 or Prime n.
  if (/^\d+$/.test(small)) return Number(small) <= lowerBound(big, facts);
  return false;
}

/** Whether the hypotheses say `0 ≤ x` (or more). */
function facts0(x: string, facts: Set<string>): boolean {
  return facts.has(`0 ≤ ${x}`) || facts.has(`0 < ${x}`);
}

function knownNonzero(x: string, facts: Set<string>): boolean {
  return facts.has(`0 ≠ ${x}`) || lowerBound(x, facts) > 0 || /^[1-9]\d*$/.test(x);
}

/** The hypotheses before the conclusion: `A → B → C` gives A and B. */
function premises(n: Node): Node[] {
  const out: Node[] = [];
  let cur = strip(n);
  for (;;) {
    if (cur.k === "bin" && cur.op === "→") {
      out.push(cur.l);
      cur = strip(cur.r);
    } else if (cur.k === "bind" && cur.q === "∀") cur = strip(cur.body);
    else break;
  }
  return out;
}

const JUNK: [RegExp, string][] = [
  [/^(Real\.)?sqrt$/, "$\\sqrt{x} = 0$ for every negative $x$"],
  [/^(Real\.)?log$/, "$\\log 0 = 0$, and $\\log x = \\log |x|$ for negative $x$"],
  [/^deriv$/, "the derivative of a function that is not differentiable at a point is $0$ there"],
  [/^(sSup|iSup)$/, "the supremum of an empty set is $0$ (and of reals or naturals, also of an unbounded set)"],
  [/^(sInf|iInf)$/, "the infimum of an empty set is $0$ (and of reals, also of a set unbounded below)"],
  [/^(Nat\.)?sqrt$/, "it rounds down: $\\mathrm{Nat.sqrt}(10) = 3$"],
];

/**
 * The cautions for one declaration: its binders and statement (or, for a definition, its value).
 * At most four, the most serious first.
 */
export function cautions(binders: string, type: string, body = "", ctx: CautionContext = {}): Caution[] {
  const env: Env = { vars: new Map(), fields: ctx.fields ?? {}, returns: ctx.returns ?? {}, facts: new Set() };
  const trees: Node[] = [];
  for (const b of splitBinders(binders)) {
    if (b.type && looksLikeProp(b.type)) {
      const t = parseTerm(b.type);
      if (t) {
        addFacts(t.tree, env.facts);
        trees.push(t.tree);
      }
    } else if (b.type) for (const x of b.names) env.vars.set(x, b.type.trim());
    if (b.type) primeFacts(b.type, env.facts);
  }
  primeFacts(type, env.facts);
  const stmt = type ? parseTerm(type) : null;
  if (stmt) {
    // Variables bound inside the statement (∀ n : ℕ, …) count too.
    walk(stmt.tree, (x) => {
      if (x.k === "bind" && x.ty?.k === "id") for (const v of x.vars) env.vars.set(v, x.ty.v);
    });
    for (const p of premises(stmt.tree)) addFacts(p, env.facts);
    trees.push(stmt.tree);
  }
  const value = body.replace(/^\s*:=\s*/, "").trim();
  if (value && !/^by\b/.test(value) && value.length < 400) {
    // A record update `{ s with f := e }` is not a term the parser reads; its field values are.
    const parts = /^\{[\s\S]*\bwith\b([\s\S]*)\}$/.exec(value)?.[1].split(",").map((p) => p.replace(/^[^:]*:=/, "")) ?? [value];
    for (const p of parts) {
      const t = parseTerm(p);
      if (t) trees.push(t.tree);
    }
  }

  const out: (Caution & { key: string })[] = [];
  const add = (c: Caution, key: string) => {
    if (!out.some((o) => o.key === key)) out.push({ ...c, key });
  };

  for (const tree of trees)
    walk(tree, (x, parent) => {
      const n = strip(x);
      if (n.k === "bin" && n.op === "-") {
        const t = numType(n, env);
        if (t !== "N") return;
        const [a, b] = [tex(strip(n.l)), tex(strip(n.r))];
        if (knownAtMost(b, a, env.facts)) return;
        const [sa, sb] = [side(n.l), side(n.r)];
        // Inside a cast the damage is done before the conversion.
        const cast = parent && strip(parent).k === "cast" ? " It is worked out on $\\mathbb{N}$ before the conversion, so the conversion cannot bring back a negative value." : "";
        add(
          {
            topic: "natural_subtraction",
            severity: cast ? "serious" : "caution",
            title: "Subtraction stops at 0",
            message:
              b === "1"
                ? `${m(`${sa} - 1`)} is subtraction of natural numbers: when ${m(`${a} = 0`)} it gives $0$, not $-1$.${cast}`
                : a.length + b.length > 40
                  ? `${m(`${sa} - ${sb}`)} is subtraction of natural numbers: if the second number is ever the larger one, it gives $0$ instead of a negative number (for example $3 - 5 = 0$).${cast}`
                  : `${m(`${sa} - ${sb}`)} is subtraction of natural numbers: it never goes below $0$, so when ${m(b)} is larger than ${m(a)} it gives $0$ (for example $3 - 5 = 0$).${cast}`,
          },
          `sub:${a}-${b}`,
        );
      }
      if (n.k === "bin" && (n.op === "/" || n.op === "%")) {
        const t = numType(n, env);
        const [a, b] = [tex(strip(n.l)), tex(strip(n.r))];
        const [sa, sb] = [side(n.l), side(n.r)];
        const zeroOk = knownNonzero(b, env.facts);
        if (n.op === "/" && (t === "N" || t === "Z")) {
          add(
            {
              topic: "division_by_zero",
              severity: "caution",
              title: "Division rounds down",
              message: `${m(`${sa} / ${sb}`)} is division of ${NAME[t]}: it rounds down ($7 / 2 = 3$${t === "Z" ? ", $-7 / 2 = -4$" : ""})${zeroOk ? "" : `, and it gives $0$ when ${m(`${b} = 0`)}`}.`,
            },
            `div:${a}/${b}`,
          );
        } else if (n.op === "/" && (t === "R" || t === "Q" || t === "C") && !zeroOk && strip(n.r).k !== "num") {
          add(
            {
              topic: "division_by_zero",
              severity: "note",
              title: "Dividing by zero",
              message: `Nothing here rules out ${m(`${b} = 0`)}, and in Lean ${m(`${sa} / 0 = 0`)}. So the statement also covers that case, with this value.`,
            },
            `div0:${b}`,
          );
        } else if (n.op === "%" && (t === "N" || t === "Z") && !zeroOk) {
          add({ topic: "other", severity: "note", title: "Remainder by zero", message: `${m(`${sa} \\% ${sb}`)} is the remainder; when ${m(`${b} = 0`)} Lean gives ${m(a)}.` }, `mod:${b}`);
        }
      }
      // A hypothesis that can never hold makes the statement say nothing.
      if (n.k === "bin" && n.op === "<" && strip(n.r).k === "num" && (strip(n.r) as { v: string }).v === "0" && numType(n.l, env) === "N") {
        add(
          {
            topic: "vacuous_hypothesis",
            severity: "serious",
            title: "A condition that never holds",
            message: `${m(`${tex(strip(n.l))} < 0`)} is never true for a natural number, so anything assuming it holds trivially.`,
          },
          `vac:${tex(n)}`,
        );
      }
      if (n.k === "app" && n.f.k === "id") {
        const f = n.f.v;
        if (/^(Finset\.)?range$/.test(f) && n.args[0]) {
          const k = tex(strip(n.args[0]));
          add(
            {
              topic: "unusual_definition",
              severity: "note",
              title: "Ranges start at 0",
              message: `${m(`\\mathrm{range}(${k})`)} is ${m(`\\{0, 1, \\dots, ${k} - 1\\}`)}: it starts at $0$ and leaves out ${m(k)}.`,
            },
            `range:${k}`,
          );
        }
        const arg = n.args.length === 1 && strip(n.args[0]).k === "id" ? tex(strip(n.args[0])) : null;
        const argType = n.args.length === 1 ? numType(n.args[0], env) : null;
        // Nat.sqrt and Nat.log are different functions; the real ones only misbehave off their domain.
        if (/^(Nat\.)?sqrt$/.test(f) && (f.startsWith("Nat.") || argType === "N")) {
          add({ topic: "unusual_definition", severity: "note", title: "Rounds down", message: `${m(`\\mathrm{sqrt}(${arg ?? "n"})`)} is the square root of a natural number, rounded down: $\\mathrm{sqrt}(10) = 3$.` }, "junk:natsqrt");
        } else if (arg && (f === "Real.sqrt" || f === "sqrt")) {
          if (!facts0(arg, env.facts)) add({ topic: "unusual_definition", severity: "note", title: "Defined everywhere", message: `Lean gives ${m(`\\sqrt{${arg}}`)} a value even when ${m(`${arg} < 0`)}: it is $0$ there.` }, "junk:sqrt");
        } else if (arg && (f === "Real.log" || f === "log") && argType !== "N") {
          if (!knownNonzero(arg, env.facts)) add({ topic: "unusual_definition", severity: "note", title: "Defined everywhere", message: `Lean gives ${m(`\\log ${arg}`)} a value everywhere: $\\log 0 = 0$, and for negative ${m(arg)} it is ${m(`\\log |${arg}|`)}.` }, "junk:log");
        } else
          for (const [re, junk] of JUNK.slice(2, 5))
            if (re.test(f)) {
              add({ topic: "unusual_definition", severity: "note", title: "Defined everywhere", message: `Lean gives ${m(`\\mathrm{${f.replace(/^.*\./, "")}}`)} a value everywhere: ${junk}.` }, `junk:${f}`);
              break;
            }
      }
      if (n.k === "un" && n.op === "√" && strip(n.e).k === "id" && !facts0(tex(strip(n.e)), env.facts)) add({ topic: "unusual_definition", severity: "note", title: "Defined everywhere", message: `Lean gives $\\sqrt{\\ }$ a value everywhere: ${JUNK[0][1]}.` }, "junk:sqrt");
    });

  const rank = { serious: 0, caution: 1, note: 2 };
  return out
    .sort((a, b) => rank[a.severity] - rank[b.severity])
    .slice(0, 4)
    .map((c): Caution => ({ topic: c.topic, severity: c.severity, title: c.title, message: c.message }));
}

/** Result types of a file's definitions, for the arithmetic they appear in. */
export function definitionTypes(decls: { kind: string; name: string; fullName: string; type: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const d of decls)
    if ((d.kind === "def" || d.kind === "abbrev") && TYPE_OF[d.type.trim()]) {
      out[d.name] = d.type.trim();
      out[d.fullName] = d.type.trim();
    }
  return out;
}

/** Field types of a file's structures, from their source: `structure Buffer where queued : Nat …`. */
export function structureFields(decls: { kind: string; name: string; fullName: string; source: string; bodyOffset: number }[]): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const d of decls) {
    if (d.kind !== "structure" && d.kind !== "class") continue;
    for (const line of d.source.slice(d.bodyOffset).split("\n")) {
      const f = /^\s*\(?([\p{L}_][\p{L}\p{N}_' ]*?)\s*:\s*([^:=]+?)\s*\)?\s*(:=.*)?$/u.exec(line);
      if (!f || /^(deriving|extends)\b/.test(f[1])) continue;
      for (const name of f[1].split(/\s+/)) {
        fields[`${d.name}.${name}`] = f[2].trim();
        fields[`${d.fullName}.${name}`] = f[2].trim();
      }
    }
  }
  return fields;
}
