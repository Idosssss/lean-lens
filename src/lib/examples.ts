/**
 * Starting points on the home screen. Each is pinned to a commit (taken 2026-11-24), so explanations
 * in the shared library keep matching; move a pin forward to show newer work.
 */
export const EXAMPLES = [
  {
    owner: "Idosssss",
    repo: "lean_project",
    ref: "536b5bafcd971d1d698998bd0225b4b090c4bfc6",
    file: "LeanProject/Liveness.lean",
    title: "Liveness of transition systems",
    preview: "V(s′) < V(s)  ⇒  ◇ Q",
    what: "A course project in progress, with a report from Lean: see which results are really proved.",
  },
  {
    owner: "leanprover-community",
    repo: "mathlib4",
    ref: "aad247f928b1eb7c58478742119fdd15a37f0ffd",
    file: "Mathlib/Data/Nat/Prime/Infinite.lean",
    title: "Euclid: infinitely many primes",
    preview: "∀ n, ∃ p ≥ n, p prime",
    what: "A short Mathlib file: a good first read of how a classical proof looks in Lean.",
  },
  {
    owner: "leanprover-community",
    repo: "mathlib4",
    ref: "aad247f928b1eb7c58478742119fdd15a37f0ffd",
    file: "Mathlib/NumberTheory/SumFourSquares.lean",
    title: "Lagrange's four-square theorem",
    preview: "n = a² + b² + c² + d²",
    what: "A longer proof, with the lemmas it is built from.",
  },
  {
    owner: "teorth",
    repo: "pfr",
    ref: "1899ce8ed95fc310cce53d4c7ecfa2beb20ebec4",
    file: "PFR/Main.lean",
    title: "Polynomial Freiman–Ruzsa conjecture",
    preview: "|A + A| ≤ K|A|",
    what: "The main statements of the 2023 formalization led by Terence Tao.",
  },
  {
    owner: "leanprover",
    repo: "cslib",
    ref: "c97167423a85693ad30805ca57699cad4a7762e9",
    file: "Cslib/Foundations/Semantics/LTS/Basic.lean",
    title: "Labelled transition systems",
    preview: "s ─μ→ s′",
    what: "Definitions from CSLib, the computer science library for Lean.",
  },
] as const;

/** The theorem the guided tour walks through: short, fully proved, with a proof outline. */
export const TOUR_HREF =
  "/leanprover-community/mathlib4?ref=aad247f928b1eb7c58478742119fdd15a37f0ffd" +
  `&file=${encodeURIComponent("Mathlib/Data/Nat/Prime/Infinite.lean")}&decl=Nat.exists_infinite_primes&tour=1`;

export function exampleHref(e: (typeof EXAMPLES)[number]): string {
  return `/${e.owner}/${e.repo}?ref=${e.ref}&file=${encodeURIComponent(e.file)}`;
}
