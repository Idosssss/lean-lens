/** Starting points on the home screen. Each path was checked to exist on GitHub on 2026-11-23. */
export const EXAMPLES = [
  {
    owner: "Idosssss",
    repo: "lean_project",
    file: "LeanProject/Liveness.lean",
    title: "Liveness of transition systems",
    what: "A course project in progress, with a report from Lean: see which results are really proved.",
  },
  {
    owner: "leanprover-community",
    repo: "mathlib4",
    file: "Mathlib/Data/Nat/Prime/Infinite.lean",
    title: "Euclid: infinitely many primes",
    what: "A short Mathlib file: a good first read of how a classical proof looks in Lean.",
  },
  {
    owner: "leanprover-community",
    repo: "mathlib4",
    file: "Mathlib/NumberTheory/SumFourSquares.lean",
    title: "Lagrange's four-square theorem",
    what: "A longer proof, with the lemmas it is built from.",
  },
  {
    owner: "teorth",
    repo: "pfr",
    file: "PFR/Main.lean",
    title: "Polynomial Freiman–Ruzsa conjecture",
    what: "The main statements of the 2023 formalization led by Terence Tao.",
  },
  {
    owner: "leanprover",
    repo: "cslib",
    file: "Cslib/Foundations/Semantics/LTS/Basic.lean",
    title: "Labelled transition systems",
    what: "Definitions from CSLib, the computer science library for Lean.",
  },
] as const;

export function exampleHref(e: (typeof EXAMPLES)[number]): string {
  return `/${e.owner}/${e.repo}?file=${encodeURIComponent(e.file)}`;
}
