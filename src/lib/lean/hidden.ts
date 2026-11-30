import { describeInstance } from "./latex";

/**
 * Assumptions a statement depends on but does not show, found by rules (no AI): instance
 * arguments, whether written in the statement or in a `variable` line; the other arguments that
 * `variable` lines add; the measure behind ℙ; and local notation that changes what a symbol in the
 * statement means. When Lean's report lists the instance arguments, those are used instead of
 * reading them from the text.
 */

export type HiddenKind = "Instance" | "Variable" | "Measure" | "Notation" | "Universe";

export interface HiddenAssumption {
  kind: HiddenKind;
  code: string;
  note: string;
}

export interface HiddenInput {
  binders: string;
  type: string;
  /** `variable` commands in scope, as written. */
  variables: string[];
  /** `notation` / `macro_rules` commands in scope, as written. */
  notations: string[];
  /** Instance arguments as Lean printed them, from a report; overrides the text. */
  leanInstances?: string[];
  universes: string[];
}

/** Top-level bracketed binders of a binder list: `(x : T)`, `{y}`, `[C x]`, `⦃z⦄`. */
export function topLevelBinders(src: string): { open: string; text: string; inner: string }[] {
  const out: { open: string; text: string; inner: string }[] = [];
  const closeOf: Record<string, string> = { "(": ")", "{": "}", "[": "]", "⦃": "⦄", "⟨": "⟩" };
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (!(c in closeOf) || c === "⟨") {
      i++;
      continue;
    }
    let depth = 0;
    let j = i;
    for (; j < src.length; j++) {
      if ("([{⦃⟨".includes(src[j])) depth++;
      else if (")]}⦄⟩".includes(src[j]) && --depth === 0) break;
    }
    const text = src.slice(i, j + 1);
    out.push({ open: c, text, inner: text.slice(1, -1).trim() });
    i = j + 1;
  }
  return out;
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

const IDENT = /[\p{L}_][\p{L}\p{N}_'!?₀-₉ₐ-ₜᵢ-ᵪ]*/gu;
const identifiers = (s: string) => new Set(s.match(IDENT) ?? []);

/** Names a binder binds: `(a b : T)` gives a, b; `[inst : C x]` gives inst; `[C x]` gives none. */
function boundNames(inner: string): string[] {
  const colon = inner.search(/\s:\s|\s:$|^[^:]*[^:\s]:\s/);
  if (colon < 0) return [];
  return inner.slice(0, inner.indexOf(":")).trim().split(/\s+/).filter(Boolean);
}

interface VariableBinder {
  open: string;
  text: string;
  names: string[];
  /** The binder's type (after the colon), or the whole class application for an anonymous instance. */
  type: string;
}

/**
 * The `variable` binders that actually become arguments of a declaration, following Lean: a
 * variable is included when the statement mentions it, or when the type of an included variable
 * does; a name the declaration binds again is its own, not the variable; an instance is included
 * when every variable it mentions is.
 */
export function includedVariables(variables: string[], binders: string, type: string): VariableBinder[] {
  const all: VariableBinder[] = variables.flatMap((v) =>
    topLevelBinders(v.replace(/^\s*variable\b/, "")).map((b) => {
      const names = boundNames(b.inner);
      const type = names.length ? b.inner.slice(b.inner.indexOf(":") + 1).trim() : b.inner;
      return { open: b.open, text: squash(b.text), names, type };
    }),
  );
  const own = new Set(topLevelBinders(binders).flatMap((b) => boundNames(b.inner)));
  // A later `variable` binding the same name shadows an earlier one.
  const byName = new Map<string, VariableBinder>();
  for (const b of all) if (b.open !== "[") for (const n of b.names) byName.set(n, b);
  const variableNames = new Set([...byName.keys()].filter((n) => !own.has(n)));

  const included = new Set<string>();
  const queue = [...identifiers(`${binders} ${type}`)].filter((n) => variableNames.has(n));
  while (queue.length) {
    const n = queue.pop()!;
    if (included.has(n)) continue;
    included.add(n);
    for (const m of identifiers(byName.get(n)!.type)) if (variableNames.has(m) && !included.has(m)) queue.push(m);
  }
  return all.filter((b) => {
    if (b.open !== "[") return b.names.some((n) => included.has(n) && byName.get(n) === b);
    const mentioned = [...identifiers(b.type)].filter((n) => variableNames.has(n) || own.has(n));
    return mentioned.length > 0 && mentioned.every((n) => included.has(n));
  });
}

/** Notation whose symbols appear in the statement, with what it changes when a rule knows. */
function notationAssumption(cmd: string, statement: string): HiddenAssumption | null {
  const text = squash(cmd);
  // `local macro_rules | `($x ^ $y) => `(HPow.hPow ($x : ℝ) ($y : ℝ))`: every power is a real power.
  if (/macro_rules/.test(text) && /\^\s*\$/.test(text) && /:\s*ℝ\)/.test(text)) {
    if (!/\^/.test(statement)) return null;
    return {
      kind: "Notation",
      code: text,
      note: "Every power `x ^ y` in this file is a real power: the base and the exponent are cast to $\\mathbb{R}$ first, even when they look like natural numbers.",
    };
  }
  const symbols = [...text.matchAll(/"([^"\s]+)"/g)].map((m) => m[1]).filter((s) => s.trim().length > 0);
  if (symbols.length && !symbols.some((s) => statement.includes(s))) return null;
  return {
    kind: "Notation",
    code: text.length > 160 ? text.slice(0, 159) + "…" : text,
    note: "Notation declared in this file: it gives these symbols a meaning of its own, so read its definition before trusting the familiar reading.",
  };
}

export function hiddenAssumptions(input: HiddenInput): HiddenAssumption[] {
  const statement = `${input.binders} ${input.type}`;
  const out: HiddenAssumption[] = [];
  const included = includedVariables(input.variables, input.binders, input.type);

  // Instances: Lean's list when there is one, else the statement's own and those of `variable` lines.
  const instances: { code: string; fromVariable: boolean }[] = input.leanInstances
    ? input.leanInstances.map((code) => ({ code, fromVariable: false }))
    : [
        ...topLevelBinders(input.binders)
          .filter((b) => b.open === "[")
          .map((b) => ({ code: squash(b.text), fromVariable: false })),
        ...included.filter((b) => b.open === "[").map((b) => ({ code: b.text, fromVariable: true })),
      ];
  const seen = new Set<string>();
  for (const i of instances) {
    if (seen.has(i.code)) continue;
    seen.add(i.code);
    const note = describeInstance(i.code).note;
    out.push({
      kind: "Instance",
      code: i.code,
      note: i.fromVariable ? `${note} From a \`variable\` line above, so the statement does not show it.` : note,
    });
  }

  // The other arguments `variable` lines add to this declaration.
  const others = included.filter((b) => b.open !== "[");
  if (others.length)
    out.push({
      kind: "Variable",
      code: others.map((b) => b.text).join(" "),
      note: "Added by a `variable` line above the declaration: these arguments are part of the statement although it does not show them.",
    });

  // ℙ: which measure, and whether it is a probability measure.
  const context = `${statement} ${included.map((b) => b.text).join(" ")}`;
  if (/ℙ|\bvolume\b/.test(statement)) {
    const probability = /IsProbabilityMeasure/.test(`${context} ${(input.leanInstances ?? []).join(" ")}`);
    out.push({
      kind: "Measure",
      code: "ℙ",
      note:
        "$\\mathbb{P}$ (also written `volume`) is the measure that the `MeasureSpace` instance puts on the sample space; it is not fixed in advance. " +
        (probability
          ? "An `IsProbabilityMeasure` instance makes it a probability measure (total mass 1), and notions such as uniform, independent or entropy are taken with respect to it."
          : "Nothing visible here makes it a probability measure, so it may be any measure; check for an `IsProbabilityMeasure` assumption."),
    });
  }

  for (const n of input.notations) {
    const a = notationAssumption(n, statement);
    if (a) out.push(a);
  }

  if (input.universes.length)
    out.push({
      kind: "Universe",
      code: input.universes.map((u) => `universe ${u}`).join(", "),
      note: "Works for types of any size. Safe to ignore when reading the mathematics.",
    });
  return out;
}
