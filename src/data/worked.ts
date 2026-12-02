/**
 * "Follow a small example" for the home page's examples: one concrete case walked through the
 * proof's steps. The words are written by Claude and say so on the page; every number is checked by
 * Lean in public/Worked.lean, and each step names the theorem there that checks it (the Lean
 * workflow fails if a named theorem is missing). Keyed by `owner/repo#declaration`.
 */

export interface WorkedStep {
  /** The step, with $…$ math. */
  text: string;
  /** Theorems in public/Worked.lean that check this step's numbers. */
  lean: string[];
}

export interface WorkedExample {
  title: string;
  steps: WorkedStep[];
}

export const WORKED_BY = "Written by Claude (Anthropic). Every number is checked by Lean in Worked.lean.";

const euclid: WorkedExample = {
  title: "Euclid's argument for n = 6",
  steps: [
    { text: "Take $n = 6$. The proof looks at $n! + 1 = 720 + 1 = 721$.", lean: ["WorkedEuclid.factorial_six"] },
    {
      text: "Its smallest prime factor is $p = 7$, because $721 = 7 \\cdot 103$.",
      lean: ["WorkedEuclid.factorial_six_add_one", "WorkedEuclid.minFac_eq", "WorkedEuclid.seven_prime"],
    },
    {
      text: "If $p$ were at most $n$, it would divide $n! = 720$, and then also $721 - 720 = 1$. Indeed $7 \\nmid 720$.",
      lean: ["WorkedEuclid.seven_not_dvd"],
    },
    { text: "So $p = 7 \\ge 6 = n$: a prime at least $n$, as the theorem says.", lean: ["WorkedEuclid.six_le_seven"] },
  ],
};

const fourSquares: WorkedExample = {
  title: "Four squares for n = 15 = 3 · 5",
  steps: [
    { text: "Write each prime factor as a sum of four squares: $3 = 1^2 + 1^2 + 1^2 + 0^2$ and $5 = 2^2 + 1^2 + 0^2 + 0^2$.", lean: ["WorkedFourSquares.three", "WorkedFourSquares.five"] },
    {
      text: "Euler's identity multiplies them: with $(a,b,c,d) = (1,1,1,0)$ and $(x,y,z,w) = (2,1,0,0)$ its four combinations are $1, 3, 2, -1$.",
      lean: ["WorkedFourSquares.combinations"],
    },
    { text: "So $15 = 1^2 + 3^2 + 2^2 + 1^2$, a sum of four squares again.", lean: ["WorkedFourSquares.fifteen"] },
  ],
};

export const WORKED: Record<string, WorkedExample> = {
  "leanprover-community/mathlib4#Nat.exists_infinite_primes": euclid,
  "leanprover-community/mathlib4#Nat.sum_four_squares": fourSquares,
  "leanprover-community/mathlib4#euler_four_squares": fourSquares,
  "leanprover-community/mathlib4#Nat.euler_four_squares": fourSquares,
};
