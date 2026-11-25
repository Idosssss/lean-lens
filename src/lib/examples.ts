/**
 * Starting points on the home screen. Each is pinned to a commit (taken 2026-11-24), so explanations
 * in the shared library keep matching; move a pin forward to show newer work.
 */
export const EXAMPLES = [
  {
    group: "math",
    owner: "leanprover-community",
    repo: "mathlib4",
    ref: "aad247f928b1eb7c58478742119fdd15a37f0ffd",
    file: "Mathlib/Data/Nat/Prime/Infinite.lean",
    title: "Euclid: infinitely many primes",
    preview: "∀ n, ∃ p ≥ n, p prime",
    what: "A short Mathlib file: a good first read of how a classical proof looks in Lean.",
  },
  {
    group: "math",
    owner: "leanprover-community",
    repo: "mathlib4",
    ref: "aad247f928b1eb7c58478742119fdd15a37f0ffd",
    file: "Mathlib/NumberTheory/SumFourSquares.lean",
    title: "Lagrange's four-square theorem",
    preview: "n = a² + b² + c² + d²",
    what: "A longer proof, with the lemmas it is built from.",
  },
  {
    group: "math",
    owner: "teorth",
    repo: "pfr",
    ref: "1899ce8ed95fc310cce53d4c7ecfa2beb20ebec4",
    file: "PFR/Main.lean",
    title: "Polynomial Freiman–Ruzsa conjecture",
    preview: "|A + A| ≤ K|A|",
    what: "The main statements of the 2023 formalization led by Terence Tao.",
  },
  {
    group: "cs",
    owner: "leanprover",
    repo: "cslib",
    ref: "c97167423a85693ad30805ca57699cad4a7762e9",
    file: "Cslib/Foundations/Semantics/LTS/Basic.lean",
    title: "Labelled transition systems",
    preview: "s ─μ→ s′",
    what: "Definitions from CSLib, the computer science library for Lean.",
  },
  {
    group: "cs",
    owner: "Idosssss",
    repo: "lean_project",
    ref: "536b5bafcd971d1d698998bd0225b4b090c4bfc6",
    file: "LeanProject/Liveness.lean",
    title: "Liveness of transition systems",
    preview: "V(s′) < V(s)  ⇒  ◇ Q",
    what: "A project in progress, with a report from Lean: see which results are really proved.",
  },
] as const;

/**
 * "Spot the flaw": proofs that Lean accepts and that still mislead, one per way it happens. Each
 * opens on the paste page with Lean's own verdict beside what Lean Lens finds.
 */
export const FLAWS = [
  {
    case: "hidden-sorry",
    title: "A sorry in the helper",
    preview: "theorem … := by obtain … := helper",
    what: "The main proof is written out in full. The lemma it rests on is sorry, and only the dependency path shows it.",
    tone: "negative",
    badge: "Uses sorry",
  },
  {
    case: "native-decide",
    title: "Proved by the compiler",
    preview: "Nat.Prime (2 ^ 31 - 1) := by native_decide",
    what: "True, and accepted, but the proof is a run of compiled code that Lean's kernel never checks: an extra axiom.",
    tone: "warning",
    badge: "Uses an axiom",
  },
  {
    case: "off-by-one",
    title: "A green badge for the wrong theorem",
    preview: "len t ≤ c   -- “strictly below c”",
    what: "Lean says proved, and it is. But the definition says ≤ where its comment promises <, so the theorem is not the one described.",
    tone: "positive",
    badge: "Proved",
  },
] as const;

/** The theorem the guided tour walks through: short, fully proved, with a proof outline. */
export const TOUR_HREF =
  "/leanprover-community/mathlib4?ref=aad247f928b1eb7c58478742119fdd15a37f0ffd" +
  `&file=${encodeURIComponent("Mathlib/Data/Nat/Prime/Infinite.lean")}&decl=Nat.exists_infinite_primes&tour=1`;

export function exampleHref(e: (typeof EXAMPLES)[number]): string {
  return `/${e.owner}/${e.repo}?ref=${e.ref}&file=${encodeURIComponent(e.file)}`;
}
