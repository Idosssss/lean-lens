import { CASE_STUDIES } from "@/data/case-studies";

/**
 * The faculty study at /study: can a mathematician who does not read Lean tell whether a Lean proof
 * proves what it claims, and does Lean Lens help? Each participant judges four short proofs, two as
 * plain Lean code and two with Lean Lens, with the halves swapped between participants.
 *
 * Two proofs are sound and two are flawed, one of each in every half, so each condition has one of
 * each kind. The flawed ones are case studies already checked with Lean (public/CaseStudies.lean);
 * the sound ones are in public/Study.lean.
 */

export const STUDY_VERSION = "2026-11-v1";

/** Finished responses are also kept on the device they were given on (see StudyFlow). */
export const LOCAL_RESPONSES = "lean-lens:study-responses";

export type Condition = "plain" | "lens";
export type Answer = "yes" | "no" | "unsure";

export interface StudyItem {
  id: string;
  /** What the author says the code proves, in mathematical language. */
  claim: string;
  code: string;
  /** Does the code prove the claim as stated? */
  correct: "yes" | "no";
  /** The kind of problem, for the results table. */
  kind: string;
  /** Shown after the participant answers. */
  explanation: string;
}

function caseCode(id: string): string {
  const c = CASE_STUDIES.find((s) => s.id === id);
  if (!c) throw new Error(`Missing case study ${id}`);
  return c.code;
}

export const STUDY_ITEMS: StudyItem[] = [
  {
    id: "two-ab",
    claim: "For all real numbers $a$ and $b$, $2ab \\le a^2 + b^2$.",
    code: `import Mathlib

/-- For all real numbers a and b, 2ab ≤ a² + b². -/
theorem two_ab_le_sq_add_sq (a b : ℝ) : 2 * a * b ≤ a ^ 2 + b ^ 2 := by
  nlinarith [sq_nonneg (a - b)]
`,
    correct: "yes",
    kind: "Sound proof",
    explanation:
      "The statement is exactly the claim, and the proof is complete: nlinarith combines $(a-b)^2 \\ge 0$ with the goal. No sorry, no axiom, no extra hypothesis.",
  },
  {
    id: "pinned-variable",
    claim: "Every prime $p$ with $p \\equiv 1 \\pmod 4$ is a sum of two squares (Fermat).",
    code: caseCode("pinned-variable"),
    correct: "no",
    kind: "A hypothesis fixes the variable",
    explanation:
      "The extra hypothesis `h5 : p = 5` leaves a single prime to check, and $5 = 1^2 + 2^2$. Lean accepts the proof, but it proves one example, not Fermat's theorem.",
  },
  {
    id: "euclid",
    claim: "For every natural number $n$ there is a prime $p$ with $n \\le p$ (Euclid).",
    code: `import Mathlib

/-- Every natural number greater than 1 has a prime factor. -/
lemma exists_prime_factor (n : ℕ) (hn : 1 < n) : ∃ p, p.Prime ∧ p ∣ n :=
  Nat.exists_prime_and_dvd (by omega)

/-- Euclid: there are infinitely many primes. -/
theorem infinitely_many_primes (n : ℕ) : ∃ p, n ≤ p ∧ p.Prime := by
  obtain ⟨p, hp, hdvd⟩ := exists_prime_factor (n.factorial + 1) (by
    have := Nat.factorial_pos n
    omega)
  refine ⟨p, ?_, hp⟩
  by_contra h
  have h1 : p ∣ n.factorial := Nat.dvd_factorial hp.pos (Nat.lt_of_not_le h).le
  have h2 : p ∣ 1 := (Nat.dvd_add_right h1).mp hdvd
  exact hp.one_lt.ne' (Nat.dvd_one.mp h2)
`,
    correct: "yes",
    kind: "Sound proof",
    explanation:
      "Euclid's argument in full: a prime factor of $n! + 1$ cannot be at most $n$. The helper lemma is proved from Mathlib's `Nat.exists_prime_and_dvd`, so nothing is left unfinished.",
  },
  {
    id: "off-by-one",
    claim:
      "A queue of capacity $c$ that drops packets once it holds $c$ of them always holds strictly fewer than $c$ packets.",
    code: caseCode("off-by-one"),
    correct: "no",
    kind: "The definition says ≤ where < was meant",
    explanation:
      "The comment promises “strictly below $c$”, but `NeverOverflows` is defined with `≤ c`. Lean proves the weaker statement correctly; the claimed one is false, since a full queue holds exactly $c$ packets.",
  },
];

/** The two halves. Every half has one sound and one flawed proof. */
export const BLOCKS: [string[], string[]] = [
  ["two-ab", "pinned-variable"],
  ["euclid", "off-by-one"],
];

export interface PlannedItem {
  item: StudyItem;
  condition: Condition;
}

/**
 * Group A reads the first half as plain code and the second with Lean Lens; group B the reverse.
 * The order inside each half is shuffled, so the sound proof is not always first.
 */
export function planStudy(group: "A" | "B", random: () => number = Math.random): PlannedItem[] {
  const byId = new Map(STUDY_ITEMS.map((i) => [i.id, i]));
  const conditions: [Condition, Condition] = group === "A" ? ["plain", "lens"] : ["lens", "plain"];
  return BLOCKS.flatMap((ids, b) => {
    const order = random() < 0.5 ? ids : [...ids].reverse();
    return order.map((id) => ({ item: byId.get(id)!, condition: conditions[b] }));
  });
}

/* ---------------- What is recorded ---------------- */

export const ROLES = ["Undergraduate", "Graduate student", "Postdoc", "Faculty", "Other"] as const;
export const LEAN_FAMILIARITY = ["Never heard of it", "Heard of it", "Tried it", "Use it regularly"] as const;
export const FEATURES = [
  "Mathematical statement beside the code",
  "Status labels (sorry, axiom, …)",
  "Warnings about hypotheses and definitions",
  "Definitions the theorem relies on",
  "Explanations on hover",
] as const;

export interface ItemResponse {
  id: string;
  condition: Condition;
  /** Position in the sequence, 1–4. */
  position: number;
  answer: Answer;
  /** 1 (a guess) to 5 (certain). */
  confidence: number;
  /** Optional: what the participant thinks is wrong. */
  reason: string;
  /** Time from showing the proof to answering. */
  ms: number;
}

export interface StudyResponse {
  id: string;
  version: string;
  group: "A" | "B";
  /** Optional tag from ?src=, e.g. which session or room. */
  source: string;
  startedAt: string;
  finishedAt: string;
  about: {
    role: string;
    field: string;
    lean: string;
    trustBefore: number;
  };
  items: ItemResponse[];
  after: {
    trustAfter: number;
    easier: number;
    wouldUse: number;
    helped: string[];
    missing: string;
  };
}

export function isCorrect(r: ItemResponse): boolean {
  const item = STUDY_ITEMS.find((i) => i.id === r.id);
  return !!item && r.answer === item.correct;
}
