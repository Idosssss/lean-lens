import { CASE_STUDIES } from "@/data/case-studies";

/**
 * The faculty study at /study: can a mathematician who does not read Lean tell whether a Lean proof
 * proves what it claims, and does Lean Lens help? Each participant judges four short proofs, two as
 * plain Lean code and two with Lean Lens, with the halves swapped between participants.
 *
 * The four are drawn at random from a pool: two sound and two flawed, one of each in every half, so
 * each condition has one of each kind, and every proof of the pool is seen in both conditions across
 * participants. Every answer rests on Lean: the sound proofs are compiled in public/Study.lean, and
 * each flawed one comes with a theorem proving its flaw (public/Study.lean for the two case studies,
 * public/Misformalizations.lean for the others).
 */

// v3: the role question splits "Graduate student" into Master's and PhD (the items are unchanged).
// v4: the Lean Lens reading now warns about impossible conditions (dense-integers) and about
// quantifiers in a "uniform" definition (uniform-continuity); the items themselves are unchanged.
// v5: the round that is sent out. "gauss-range" is retired (see there), and Lean Lens shows division of
// whole numbers as rounding down (half-cast). Earlier responses were pilots; the results page leaves them out unless asked.
// v6: the round with faculty and graduate students. The items and the Lean Lens reading are unchanged; the form is not:
// the answers read "Proves the claim / Flawed / Not sure", a flawed verdict can take a one-tap reason, a paired 1–5
// question on judging Lean proofs is asked before and after, time pauses while the tab is hidden, the Lean Lens aids a
// participant points at are counted, and the closing questions are shorter ("easier" and "would use" are no longer asked).
export const STUDY_VERSION = "2026-12-v6";

/** A link with ?src=test (or test-…) runs the whole study and stores nothing: for trying it before sending it out. */
export const isTestRun = (source: string) => /^test(?![a-z])/i.test(source);

/** Whether a response counts in the round that is being run now. */
export const inRound = (r: { version: string; source: string }) => r.version === STUDY_VERSION && !isTestRun(r.source);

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
  /** For a flawed proof: the exact piece of code where it goes wrong, highlighted when the answer is shown. */
  culprit?: string;
  /** The Lean theorem that settles the answer, and the file it is in. */
  key: { theorem: string; file: "Study.lean" | "Misformalizations.lean" };
  /** The case study the code comes from, if any (for "try more" links). */
  caseId?: string;
  /** No longer drawn, but kept so that earlier responses can still be read. */
  retired?: boolean;
}

function caseCode(id: string): string {
  const c = CASE_STUDIES.find((s) => s.id === id);
  if (!c) throw new Error(`Missing case study ${id}`);
  return c.code;
}

export const STUDY_ITEMS: StudyItem[] = [
  // ---- Sound ----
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
    key: { theorem: "StudyTwoAb.two_ab_le_sq_add_sq", file: "Study.lean" },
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
    key: { theorem: "StudyEuclid.infinitely_many_primes", file: "Study.lean" },
  },
  {
    id: "odd-sum",
    claim: "For every natural number $n$, $1 + 3 + 5 + \\dots + (2n - 1) = n^2$.",
    code: `import Mathlib

/-- The sum of the first n odd numbers, 1 + 3 + ⋯ + (2n − 1), is n². -/
theorem sum_first_odd (n : ℕ) : ∑ i ∈ Finset.range n, (2 * i + 1) = n ^ 2 := by
  induction n with
  | zero => simp
  | succ k ih =>
    rw [Finset.sum_range_succ, ih]
    ring
`,
    correct: "yes",
    kind: "Sound proof (the range is right)",
    explanation:
      "`Finset.range n` is $\\{0, \\dots, n-1\\}$, and $2i + 1$ for $i = 0, \\dots, n-1$ runs through $1, 3, \\dots, 2n - 1$: exactly the claim. The induction is complete.",
    key: { theorem: "StudyOddSum.sum_first_odd", file: "Study.lean" },
  },
  {
    id: "even-square",
    claim: "The square of an even integer is even.",
    code: `import Mathlib

/-- The square of an even integer is even. -/
theorem even_sq (n : ℤ) (h : Even n) : Even (n ^ 2) := by
  obtain ⟨k, rfl⟩ := h
  exact ⟨2 * k ^ 2, by ring⟩
`,
    correct: "yes",
    kind: "Sound proof",
    explanation:
      "In Mathlib, `Even n` means $n = k + k$ for some $k$. Then $n^2 = (k+k)^2 = 2k^2 + 2k^2$, which is even. The statement is exactly the claim.",
    key: { theorem: "StudyEvenSquare.even_sq", file: "Study.lean" },
  },
  // ---- Flawed ----
  {
    id: "pinned-variable",
    claim: "Every prime $p$ with $p \\equiv 1 \\pmod 4$ is a sum of two squares (Fermat).",
    code: caseCode("pinned-variable"),
    correct: "no",
    kind: "A hypothesis fixes the variable",
    explanation:
      "The extra hypothesis `h5 : p = 5` leaves a single prime to check, and $5 = 1^2 + 2^2$. Lean accepts the proof, but it proves one example, not Fermat's theorem.",
    culprit: "(h5 : p = 5)",
    key: { theorem: "StudyKey.pinned_variable_leaves_out_primes", file: "Study.lean" },
    caseId: "pinned-variable",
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
    culprit: "len t ≤ c",
    key: { theorem: "StudyKey.off_by_one_claim_is_false", file: "Study.lean" },
    caseId: "off-by-one",
  },
  {
    id: "gauss-range",
    claim: "For every natural number $n$, $1 + 2 + \\dots + n = \\dfrac{n(n+1)}{2}$ (Gauss).",
    code: caseCode("off-by-one-range"),
    correct: "no",
    kind: "The range is off by one",
    explanation:
      "`Finset.range n` is $\\{0, \\dots, n-1\\}$, so the theorem sums only up to $n - 1$, and its right side is $n(n-1)/2$, not $n(n+1)/2$. Gauss's formula as claimed is a different statement.",
    culprit: "n * (n - 1) / 2",
    key: { theorem: "Mis.OffByOne.flaw", file: "Misformalizations.lean" },
    caseId: "off-by-one-range",
    // The theorem is true, and at n + 1 it is exactly Gauss's formula: a careful reader can fairly answer "yes".
    retired: true,
  },
  {
    id: "uniform-continuity",
    claim: "The function $x \\mapsto x^2$ is uniformly continuous on $\\mathbb{R}$.",
    code: caseCode("quantifier-order"),
    correct: "no",
    kind: "Quantifiers in the wrong order",
    explanation:
      "In the definition, $\\delta$ is chosen after $x$: that is plain continuity, not uniform continuity. And $x^2$ is the standard example of a continuous function on $\\mathbb{R}$ that is not uniformly continuous, so the claim is false.",
    culprit: "∀ x, ∀ ε > 0, ∃ δ > 0",
    key: { theorem: "Mis.QuantifierOrder.flaw", file: "Misformalizations.lean" },
    caseId: "quantifier-order",
  },
  {
    id: "dense-integers",
    claim: "The integers are dense in $\\mathbb{R}$.",
    code: caseCode("vacuous-density"),
    correct: "no",
    kind: "A definition that holds for everything",
    explanation:
      "The definition asks for a point between $a$ and $b$ only when $a < b$ and also $b < a$, which never happens, so every set is “dense”. The claim itself is false: there is no integer strictly between $0.1$ and $0.2$.",
    culprit: "a < b → b < a →",
    key: { theorem: "Mis.VacuousDefinition.flaw", file: "Misformalizations.lean" },
    caseId: "vacuous-density",
  },
  {
    id: "half-cast",
    claim: "For every natural number $n$, half of $n$ plus half of $n$ is $n$.",
    code: caseCode("misplaced-cast"),
    correct: "no",
    kind: "A cast in the wrong place",
    explanation:
      "`n / 2` is computed in $\\mathbb{N}$, rounding down, before it becomes a real number. Lean proves the halves add up to at most $n$; for odd $n$ they add up to less ($1$ gives $0 + 0$), so the claim is false as stated.",
    culprit: "≤ n",
    key: { theorem: "Mis.Coercion.flaw", file: "Misformalizations.lean" },
    caseId: "misplaced-cast",
  },
];

/** The pools the four proofs are drawn from. */
export const SOUND = STUDY_ITEMS.filter((i) => i.correct === "yes" && !i.retired).map((i) => i.id);
export const FLAWED = STUDY_ITEMS.filter((i) => i.correct === "no" && !i.retired).map((i) => i.id);

export interface PlannedItem {
  item: StudyItem;
  condition: Condition;
}

/** `k` distinct elements of `xs`, in random order. */
function pick<T>(xs: readonly T[], k: number, random: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, k);
}

/**
 * Two sound and two flawed proofs, drawn at random; each half gets one of each. Group A reads the
 * first half as plain code and the second with Lean Lens; group B the reverse. The order inside each
 * half is shuffled, so the sound proof is not always first.
 */
export function planStudy(group: "A" | "B", random: () => number = Math.random): PlannedItem[] {
  const byId = new Map(STUDY_ITEMS.map((i) => [i.id, i]));
  const sound = pick(SOUND, 2, random);
  const flawed = pick(FLAWED, 2, random);
  const halves = [
    [sound[0], flawed[0]],
    [sound[1], flawed[1]],
  ];
  const conditions: [Condition, Condition] = group === "A" ? ["plain", "lens"] : ["lens", "plain"];
  return halves.flatMap((ids, b) => {
    const order = random() < 0.5 ? ids : [...ids].reverse();
    return order.map((id) => ({ item: byId.get(id)!, condition: conditions[b] }));
  });
}

/* ---------------- What is recorded ---------------- */

export const ROLES = ["Master's student", "PhD student", "Postdoc", "Faculty", "Undergraduate", "Other"] as const;
export const LEAN_FAMILIARITY = ["Never heard of it", "Heard of it", "Tried it", "Use it regularly"] as const;

/** For the results: "None" has never used Lean, "Some" has at least tried it. */
export const familiarity = (lean: string): "None" | "Some" => (lean === "Tried it" || lean === "Use it regularly" ? "Some" : "None");

/** One-tap reasons a participant may give when they call a proof flawed (optional). */
export const REASON_TAGS = ["statement", "vacuous", "incomplete", "axiom", "other"] as const;
export type ReasonTag = (typeof REASON_TAGS)[number];
export const REASONS: Record<ReasonTag, string> = {
  statement: "Wrong statement or edge case",
  vacuous: "Vacuous or contradictory",
  incomplete: "Incomplete (sorry)",
  axiom: "Axiom or shortcut",
  other: "Other",
};

/**
 * The Lean Lens aids a participant pointed at while judging a proof, counted without asking anything:
 * the glossary on a keyword, the statement and its parts, the findings (warnings and hidden assumptions),
 * "Places to check", the definitions a theorem relies on; and whether the Lean Lens reading was scrolled into view.
 */
export const AIDS = ["glossary", "statement", "findings", "traps", "definitions", "seen"] as const;
export type Aid = (typeof AIDS)[number];
export const FEATURES = [
  "Mathematical statement beside the code",
  "Status labels (sorry, axiom, …)",
  "Warnings about hypotheses and definitions",
  "Definitions the theorem relies on",
  "Places to check (common traps)",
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
  /** Optional, for a "Flawed" answer: the reason chosen in one tap. */
  reasonTag?: ReasonTag;
  /** Time from showing the proof to answering, without the time the tab was hidden. */
  ms: number;
  /** The same, with the hidden time (v6 on). */
  wallMs?: number;
  /** Lean Lens aids used, as counts of distinct things pointed at (v6 on; Lean Lens condition only). */
  aids?: Partial<Record<Aid, number>>;
}

export interface StudyResponse {
  id: string;
  version: string;
  group: "A" | "B";
  /** Optional tag from ?src=, e.g. which session or room. */
  source: string;
  /** Responses already given on this device before this one: 0 for most people, more on a shared laptop or a second try. */
  earlier?: number;
  startedAt: string;
  finishedAt: string;
  about: {
    role: string;
    field: string;
    lean: string;
    trustBefore: number;
    /** How well they can tell whether a Lean proof matches its claim, 1–5 (v6 on; paired with abilityAfter). */
    abilityBefore?: number;
  };
  items: ItemResponse[];
  after: {
    trustAfter: number;
    abilityAfter?: number;
    /** Asked up to v5 only. */
    easier?: number;
    wouldUse?: number;
    helped: string[];
    missing: string;
  };
}

export function isCorrect(r: ItemResponse): boolean {
  const item = STUDY_ITEMS.find((i) => i.id === r.id);
  return !!item && r.answer === item.correct;
}
