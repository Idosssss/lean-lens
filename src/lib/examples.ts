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
    what: "A course project in progress: how a small development of our own reads, theorem by theorem.",
  },
] as const;

/**
 * "Spot the flaw": proofs that Lean accepts and that still mislead, one per way it happens. Each
 * opens on the paste page with Lean's own verdict beside what Lean Lens finds.
 */
export const FLAWS = [
  {
    case: "hidden-sorry",
    title: "An unfinished step, hidden one level down",
    claims: "Euclid's theorem: there are infinitely many primes.",
    wrong: "The main proof looks complete, but it calls a lemma whose proof is sorry, Lean's placeholder for “not done yet”.",
    code: { before: "lemma exists_prime_factor\n    (n : ℕ) (hn : 1 < n) :\n    ∃ p, p.Prime ∧ p ∣ n := by\n  ", flaw: "sorry", after: "" },
    tone: "negative",
    badge: "Uses sorry",
  },
  {
    case: "native-decide",
    title: "Checked by running a program, not by Lean",
    claims: "2³¹ − 1 is prime.",
    wrong: "The proof just runs compiled code. Lean's kernel never checks it, so the result rests on an extra assumption: that the compiler has no bugs.",
    code: { before: "theorem mersenne_31_prime :\n    Nat.Prime (2 ^ 31 - 1) := by\n  ", flaw: "native_decide", after: "" },
    tone: "warning",
    badge: "Uses an axiom",
  },
  {
    case: "off-by-one",
    title: "Proved, but not what the comment says",
    claims: "A queue of capacity c stays strictly below c.",
    wrong: "The definition says ≤ c, not < c. Lean proves the weaker statement, correctly; the promised one is false (a full queue holds exactly c).",
    code: { before: "/-- … strictly below c. -/\ndef NeverOverflows (c : ℕ)\n    (len : ℕ → ℕ) : Prop :=\n  ∀ t, len t ", flaw: "≤ c", after: "" },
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

/** Repositories whose proofs ship with a step-by-step explanation (src/data/saved): opened in the Paper view, at the commit it was written for. */
export const EXPLAINED = [
  {
    repo: "YuvalFilmus/chvatal-lean",
    ref: "ce14d99e2712a46c52f859bfc3d2f2ef4ec5afc3",
    file: "Chvatal/Main.lean",
    title: "Chvátal's conjecture",
    preview: "|𝓘| ≤ |𝓢ᵢ|",
    what: "In a downset, some star is a largest intersecting family. Two bounds on one trace, by eigenvectors and by counting.",
  },
  {
    repo: "YuvalFilmus/norine-lean",
    ref: "ebf5cfd19d1a302c4ef466ceaea58fc1107cd2bd",
    file: "Norine/CompletePolyhedralTheory.lean",
    title: "Norine's antipodal-coloring conjecture",
    preview: "∂∂ = 0",
    what: "A colouring question on the cube, settled with a Borsuk–Ulam argument on chains.",
  },
  {
    repo: "YuvalFilmus/grassmann-degree-one",
    ref: "39e1cad52229acd636a88ec992075fe27f99eb42",
    file: "GrassmannDegreeOne/MainTheorem.lean",
    title: "Degree-one functions on the Grassmann scheme",
    preview: "f : J_q(n, k) → {0, 1}",
    what: "Over every finite field, the Boolean ones are trivial once n is large.",
  },
  {
    repo: "YuvalFilmus/bsw-lean",
    ref: "83701fabdd0d38c19ba48801112aeb9328933421",
    file: "BSWLean/SizeWidth.lean",
    title: "Short proofs are narrow",
    preview: "width ≤ w(φ) + log₂ size",
    what: "The size and width relation of Ben-Sasson and Wigderson, for tree-like Resolution.",
  },
  {
    repo: "YuvalFilmus/random-order-greedy-rho4-certificate",
    ref: "9d013f817873315a84e381fe57bb3559f2f3b4de",
    file: "RandomOrderGreedy/FourParts.lean",
    title: "Random-order greedy with four parts",
    preview: "ρ(4) = 103/180",
    what: "The exact guarantee for monotone submodular maximization, with its certificate.",
  },
  {
    repo: "YuvalFilmus/Polymorphisms",
    ref: "5066d48ec98bfe48a2c7c66c9cda5072c8fa780f",
    file: "Polymorphisms/ReductionTo2.lean",
    title: "Trivial for two voters, trivial for all",
    preview: "n = 2  ⇒  every n",
    what: "Which predicates have only trivial polymorphisms, reduced to two voters.",
  },
] as const;

/** More explained repositories, named in a line under the cards. */
export const ALSO_EXPLAINED = [
  { repo: "YuvalFilmus/box-triviality", ref: "f8a17a1d09bb5500f75851f926bd889d411f1360", file: "BoxTriviality/ReductionToBinary.lean", title: "Box-triviality" },
  { repo: "laughinggas/Lean_TCS", ref: "b1b97ced4ba0c95ed73c70f72f7d014bbd9a2d67", file: "LeanTCS/Week1.lean", title: "Lean TCS, the weekly sheets" },
] as const;

export const explainedHref = (e: { repo: string; ref: string; file: string }) => `/${e.repo}?ref=${e.ref}&view=paper&file=${encodeURIComponent(e.file)}`;
