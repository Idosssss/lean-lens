import { leanToLatex } from "./latex";

/**
 * A proof's outline in words, read from its tactics by rules, with no AI.
 * Each tactic line becomes a step a mathematician would say: "Let n be given", "Claim: …",
 * "Take p = …", "Rewrite with …", "Close by linear arithmetic".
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

/** Tactics that close a goal by search or decision procedure: correct, but no idea to read. */
const AUTOMATION = new Set([
  "omega", "linarith", "nlinarith", "polyrith", "positivity", "ring", "ring_nf", "decide", "native_decide", "simp_all",
  "aesop", "grind", "tauto", "gcongr", "fun_prop", "continuity", "measurability", "bound", "norm_num", "field_simp", "nlinarith!",
]);

/** Moves a paper would write down too. Everything else that is not automation or sorry is plumbing. */
const MATH_MOVES = new Set([
  "obtain", "rcases", "use", "exists", "existsi", "constructor", "left", "right", "exact", "exacts", "apply", "have", "haveI",
  "replace", "suffices", "calc", "induction", "induction'", "cases", "cases'", "rcases'", "match", "by_contra", "by_contra!",
  "by_cases", "exfalso", "set", "let", "ext", "funext", "contrapose", "contrapose!", "filter_upwards", "refine", "refine'",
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
    if ((word === "refine" || word === "refine'") && rest.startsWith("⟨")) return { kind: "plumbing" };
    if ((word === "exact" || word === "apply") && /^[a-z]\w*$/.test(rest)) return { kind: "plumbing" }; // `exact h`
    const auto = /:=\s*by\s+([\w!]+)/.exec(rest)?.[1];
    return auto && AUTOMATION.has(auto) ? { kind: "step", auto } : { kind: "step" };
  }
  if (/^_\s*[=≤<≥]/.test(s)) {
    const auto = /:=\s*by\s+([\w!]+)/.exec(s)?.[1];
    return auto && AUTOMATION.has(auto) ? { kind: "step", auto } : { kind: "step" };
  }
  return { kind: "plumbing" };
}

const CLOSERS: Record<string, string> = {
  omega: "integer arithmetic (omega)", linarith: "linear arithmetic (linarith)", nlinarith: "non-linear arithmetic (nlinarith)",
  positivity: "positivity", ring: "algebra in a commutative ring (ring)", ring_nf: "algebra (ring_nf)", field_simp: "clearing denominators",
  norm_num: "numerical computation (norm_num)", decide: "direct computation (decide)", native_decide: "compiled computation (native_decide, trusts the compiler)",
  simp: "simplification (simp)", simp_all: "simplification (simp_all)", aesop: "automatic search (aesop)", grind: "automatic reasoning (grind)",
  tauto: "propositional logic (tauto)", trivial: "triviality", rfl: "definition (rfl)", assumption: "an assumption", contradiction: "a contradiction among the hypotheses",
  exact_mod_cast: "a cast-adjusted fact", norm_cast: "removing casts", push_cast: "moving casts", gcongr: "comparing term by term (gcongr)",
  infer_instance: "instance search", fun_prop: "function properties (fun_prop)", continuity: "continuity (continuity)", measurability: "measurability",
};

const math = (s: string) => {
  const t = leanToLatex(s.trim());
  return t.confidence > 0.4 && t.latex ? `$${t.latex}$` : `\`${s.trim()}\``;
};

/** Names inside [ … ] of rw/simp, shortened for reading. */
function lemmaList(s: string): string {
  const m = /\[([^\]]*)\]/.exec(s);
  if (!m) return "";
  const names = m[1]
    .split(",")
    .map((x) => x.trim().replace(/^←\s*/, "").replace(/\s.*$/, ""))
    .filter(Boolean);
  const shown = names.slice(0, 4).map((n) => `\`${n}\``).join(", ");
  return names.length > 4 ? `${shown} and ${names.length - 4} more` : shown;
}

function stepFor(raw: string): string | null {
  const s = raw.replace(/\s*<;>.*$/, "").replace(/\s*--.*$/, "").trim();
  if (!s) return null;
  const word = /^[\w!?']+/.exec(s)?.[0] ?? "";
  const rest = s.slice(word.length).trim();
  switch (word) {
    case "intro":
    case "intros":
    case "rintro": {
      const vars = rest.replace(/[⟨⟩()]/g, " ").split(/[\s,]+/).filter((v) => v && !/^(rfl|_|-)$/.test(v));
      return vars.length ? `Let ${vars.map((v) => (/^h/.test(v) ? `\`${v}\`` : math(v))).join(", ")} be given.` : "Introduce the hypotheses.";
    }
    case "obtain":
    case "rcases": {
      const pat = /⟨([^⟩]*)⟩/.exec(rest)?.[1];
      const src = /:=\s*(.+)$/.exec(rest)?.[1] ?? (/ with /.test(rest) ? rest.split(" with ")[0] : rest);
      const got = pat ? pat.split(",").map((x) => x.trim()).filter((x) => x && x !== "_" && x !== "rfl") : [];
      return got.length ? `From \`${src.trim().slice(0, 40)}\`, obtain ${got.map((g) => `\`${g}\``).join(", ")}.` : `Take apart \`${src.trim().slice(0, 40)}\`.`;
    }
    case "use":
    case "exists":
    case "existsi":
      return `Take ${rest.split(",").map((x) => math(x)).join(", ")}.`;
    case "refine":
    case "refine'":
      return rest.startsWith("⟨") ? "Build the statement from its parts." : `Reduce to \`${rest.slice(0, 50)}\`.`;
    case "constructor":
      return "Prove each part separately.";
    case "left":
      return "Prove the left side of the “or”.";
    case "right":
      return "Prove the right side of the “or”.";
    case "rw":
    case "rwa":
    case "rewrite":
    case "simp_rw":
    case "nth_rewrite":
    case "nth_rw": {
      const at = / at (\S+)/.exec(rest)?.[1];
      return `Rewrite ${at ? `\`${at}\`` : "the goal"} with ${lemmaList(rest) || "an equation"}.`;
    }
    case "simp":
    case "simp_all":
    case "dsimp":
    case "norm_num":
    case "field_simp": {
      const lemmas = lemmaList(rest);
      const at = / at (\S+)/.exec(rest)?.[1];
      return `Simplify${at ? ` \`${at}\`` : ""}${lemmas ? ` using ${lemmas}` : ""} (${word}).`;
    }
    case "exact":
    case "exacts":
    case "apply":
    case "refine_lift": {
      const head = /^[@]?([\w.'₀-₉]+)/.exec(rest)?.[1];
      if (word === "apply") return head ? `Apply \`${head}\`; what remains are its hypotheses.` : "Apply a lemma.";
      if (rest.startsWith("⟨")) return "Conclude by giving the witness and its proof.";
      return head ? `Conclude with \`${head}\`.` : "Conclude.";
    }
    case "have":
    case "haveI":
    case "replace": {
      const m = /^(\w[\w'₀-₉]*)?\s*:\s*(.+?)\s*(:=.*)?$/.exec(rest);
      if (m) {
        const how = m[3] ? /:=\s*by\s+(\w+)/.exec(m[3])?.[1] : null;
        return `Claim${m[1] ? ` \`${m[1]}\`` : ""}: ${math(m[2])}${how && CLOSERS[how] ? `, by ${CLOSERS[how]}` : ""}.`;
      }
      return "State an intermediate fact.";
    }
    case "suffices": {
      const m = /:\s*(.+?)\s*(by|from|$)/.exec(rest);
      return m ? `It suffices to show ${math(m[1])}.` : "Reduce to a stronger claim.";
    }
    case "show":
      return `The goal is now ${math(rest.replace(/\s+from.*$/, ""))}.`;
    case "calc":
      return rest ? `Compute: ${math(rest.replace(/:=.*$/, ""))}` : "Compute step by step:";
    case "induction":
    case "induction'":
      return `Induction on ${math(rest.split(/\s+/)[0])}.`;
    case "cases":
    case "cases'":
    case "rcases'":
    case "match":
      return `Case analysis on \`${rest.split(/\s+/)[0]}\`.`;
    case "by_contra":
    case "by_contra!":
      return "Suppose the opposite, and derive a contradiction.";
    case "by_cases": {
      const m = /:\s*(.+)$/.exec(rest);
      return m ? `Split on whether ${math(m[1])}.` : "Split into two cases.";
    }
    case "exfalso":
      return "It is enough to derive a contradiction.";
    case "unfold":
    case "delta":
      return `Unfold the definition of ${rest.split(/\s+/).map((x) => `\`${x}\``).join(", ")}.`;
    case "specialize":
      return `Apply \`${rest.split(/\s+/)[0]}\` to ${rest.split(/\s+/).slice(1).map((x) => math(x)).join(", ")}.`;
    case "let":
    case "set": {
      const m = /^(\w+)(?:\s*:[^:=]+)?\s*:=\s*(.+?)(\s+with.*)?$/.exec(rest);
      return m ? `Set ${math(m[1])} $=$ ${math(m[2])}.` : "Introduce a local definition.";
    }
    case "ext":
    case "funext":
      return "Compare both sides point by point.";
    case "push_neg":
      return "Push the negation inwards.";
    case "contrapose":
    case "contrapose!":
      return "Prove the contrapositive.";
    case "symm":
      return "Swap the two sides.";
    case "trans":
      return "Go through an intermediate value.";
    case "congr":
    case "congr!":
      return "Reduce to equality of the parts.";
    case "filter_upwards":
      return "Reduce to a statement that holds eventually.";
    case "sorry":
    case "admit":
      return "**Missing:** this step is `sorry` — not proved.";
    default:
      if (CLOSERS[word]) return `Close by ${CLOSERS[word]}.`;
      if (s.startsWith("_") && /=|≤|<|≥/.test(s)) {
        const m = /^_\s*([=≤<≥]+)\s*(.+?)\s*:=/.exec(s);
        return m ? `${m[1] === "=" ? "$=$" : `$${m[1].replace("≤", "\\le").replace("≥", "\\ge")}$`} ${math(m[2])}` : null;
      }
      return null;
  }
}

/**
 * The outline of a proof. `body` is the text after `:=`; `firstLine` is its line number in the file.
 * Term-mode proofs get a single step naming what they are built from.
 */
/** Steps the rules could only describe generically say nothing to a reader: fold them with the plumbing. */
const GENERIC = new Set(["Introduce a local definition.", "State an intermediate fact.", "Introduce the hypotheses.", "Apply a lemma.", "Conclude."]);
function withGeneric(text: string, k: { kind: StepKind; auto?: string }): { kind: StepKind; auto?: string } {
  return k.kind === "step" && GENERIC.has(text) ? { kind: "plumbing" } : k;
}

export function proofOutline(body: string, firstLine: number, uses: string[] = []): OutlineStep[] {
  const trimmed = body.replace(/^\s*:=\s*/, "");
  const byMatch = /^\s*by\b/.exec(trimmed);
  if (!byMatch) {
    if (!trimmed.trim()) return [];
    // Term proofs still say things step by step with let / have / show / suffices / obtain.
    const steps: OutlineStep[] = [];
    body.split("\n").forEach((raw, i) => {
      const t = raw.replace(/^\s*:=\s*/, "").trim();
      const word = /^[\w!?']+/.exec(t)?.[0] ?? "";
      if (["let", "have", "show", "suffices", "obtain", "calc"].includes(word)) {
        const st = stepFor(t);
        if (st) steps.push({ line: firstLine + i, depth: Math.min(4, Math.round(((/^\s*/.exec(raw)?.[0].length ?? 0) - 2) / 4)), text: st, ...stepKind(t) });
      } else if (/^⟨.*⟩$/.test(t) && steps.length) {
        steps.push({ line: firstLine + i, depth: 0, text: "Conclude by giving the witness and its proof.", kind: "step" });
      }
    });
    if (steps.length) return steps.map((s) => ({ ...s, depth: Math.max(0, s.depth) })).slice(0, 60);
    const names = uses.slice(0, 5).map((u) => `\`${u.replace(/^.*\./, "")}\``);
    return [{ line: firstLine, depth: 0, text: names.length ? `Built directly (a term proof) from ${names.join(", ")}.` : "Built directly as a term, without tactics.", kind: "step" }];
  }
  const lines = body.split("\n");
  const steps: OutlineStep[] = [];
  let baseIndent: number | null = null;
  lines.forEach((raw, i) => {
    let text = raw;
    if (i === 0) text = text.replace(/^.*?\bby\b/, "");
    if (!text.trim() || /^\s*--/.test(text)) return;
    const indent = /^\s*/.exec(text)?.[0].length ?? 0;
    if (baseIndent === null) baseIndent = indent;
    let depth = Math.max(0, Math.round((indent - baseIndent) / 2));
    let t = text.trim();
    while (t.startsWith("·") || t.startsWith(".")) {
      t = t.slice(1).trim();
      depth++;
    }
    // Several tactics on one line: `constructor <;> simp`, `intro x; simp`
    for (const piece of t.split(/\s*;\s*/)) {
      const s = stepFor(piece);
      if (s) steps.push({ line: firstLine + i, depth: Math.min(depth, 4), text: s, ...withGeneric(s, stepKind(piece)) });
    }
  });
  return steps.slice(0, 60);
}
