import type { Decl } from "./lean/parse";
import { isCompilerAxiom, nonStandardAxioms, type VerifiedDecl } from "./verified";

/** Lean's three standard axioms in a mathematician's words; other names stay as Lean writes them. */
const AXIOM_WORDS: Record<string, string> = {
  "Classical.choice": "the axiom of choice",
  propext: "propositional extensionality",
  "Quot.sound": "quotients",
};
const axiomInWords = (a: string) => AXIOM_WORDS[a] ?? a;
/** "a", "a and b", "a, b and c". */
const plainList = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/**
 * One status per declaration, and where it came from. Only Lean may say "proved";
 * reading the text can only say what it did or did not find.
 */
export type Tone = "positive" | "negative" | "warning" | "neutral";

export interface Status {
  label: string;
  tone: Tone;
  source: "Lean" | "text";
  detail: string;
}

const PROP = new Set(["theorem", "lemma", "example"]);

export function statusOf(d: Decl, v: VerifiedDecl | null, fileLooksBroken = false): Status {
  const isProp = PROP.has(d.kind);
  if (!v && fileLooksBroken && isProp && !d.flags.some((f) => f.kind === "sorry" || f.kind === "admit"))
    return {
      label: "File may not build",
      tone: "warning",
      source: "text",
      detail: "The file contains text that is not Lean, so it most likely fails to compile, and then nothing in it is proved.",
    };
  if (v) {
    if (v.sorry)
      return { label: "Uses sorry", tone: "negative", source: "Lean", detail: "Lean reports that this depends on sorryAx: something in it, or under it, is not proved." };
    if (v.contradiction)
      return {
        label: "Vacuous",
        tone: "warning",
        source: "Lean",
        detail: `Lean derived False from the hypotheses (with ${v.contradiction}, checked by the kernel): no values satisfy them, so the theorem says nothing.`,
      };
    if (v.triviality)
      return {
        label: v.triviality.verdict === "always" ? "Always true" : "Never true",
        tone: "warning",
        source: "Lean",
        detail:
          v.triviality.verdict === "always"
            ? `Lean proved this holds for every input (with ${v.triviality.tactic}, checked by the kernel), so it constrains nothing.`
            : `Lean proved this holds for no input (with ${v.triviality.tactic}, checked by the kernel).`,
      };
    const extra = nonStandardAxioms(v.axioms);
    if (extra.length && extra.every(isCompilerAxiom))
      return {
        label: "native_decide",
        tone: "warning",
        source: "Lean",
        detail: "Lean reports that a step was evaluated by compiled code (native_decide), not checked by the kernel: the proof trusts the compiler.",
      };
    if (extra.length)
      return { label: `Uses ${extra.length === 1 ? "an axiom" : `${extra.length} axioms`}`, tone: "warning", source: "Lean", detail: `Depends on ${extra.join(", ")}, beyond Lean's three standard axioms.` };
    if (isProp)
      return { label: "Proved", tone: "positive", source: "Lean", detail: v.axioms.length ? `Checked by Lean. It rests only on standard axioms: ${plainList(v.axioms.map(axiomInWords))}.` : "Checked by Lean, with no axioms at all." };
    if (d.kind === "axiom") return { label: "Axiom", tone: "warning", source: "Lean", detail: "Assumed without proof." };
    return { label: "Checked", tone: "neutral", source: "Lean", detail: "Lean accepted this definition with no sorry." };
  }
  const sorry = d.flags.filter((f) => f.kind === "sorry" || f.kind === "admit");
  if (sorry.length)
    return { label: "Contains sorry", tone: "negative", source: "text", detail: `The source has ${sorry[0].kind} at line ${sorry.map((f) => f.line).join(", ")}.` };
  if (d.kind === "axiom") return { label: "Axiom", tone: "warning", source: "text", detail: "Declared as an axiom: assumed without proof." };
  const native = d.flags.find((f) => f.kind === "native_decide");
  if (native)
    return { label: "native_decide", tone: "warning", source: "text", detail: `Line ${native.line} trusts compiled code, which Lean records as an extra axiom.` };
  if (isProp)
    return { label: "No sorry in text", tone: "neutral", source: "text", detail: "No sorry, admit or axiom is written here. Lean has not confirmed this: lemmas from other libraries, and any hidden in tactics or notation, were not checked." };
  return { label: d.kind === "instance" ? "Instance" : "Definition", tone: "neutral", source: "text", detail: "No sorry written in this definition." };
}

export function firstSentence(s: string | null | undefined, max = 160): string {
  if (!s) return "";
  const flat = s.replace(/\s+/g, " ").trim();
  const m = /^(.+?[.!?])(\s|$)/.exec(flat);
  const out = m ? m[1] : flat;
  return out.length > max ? out.slice(0, max - 1) + "…" : out;
}
