/**
 * Seven autoformalized proofs that compile but do not prove what they claim, one per failure mode.
 * Each was checked with Lean and Mathlib (all seven are in public/CaseStudies.lean, with
 * `#print axioms`); `lean` says what Lean reports, `catch` what a reader needs to see.
 * Generated from that file, so the code here is exactly the code Lean checked.
 */
export interface CaseStudy {
  id: string;
  title: string;
  mode: string;
  lean: string;
  catch: string;
  code: string;
}

export const CASE_STUDIES: CaseStudy[] = [
  {
    "id": "hidden-sorry",
    "title": "An unfinished helper",
    "mode": "sorry in a lemma",
    "lean": "Lean accepts the file with a warning on the lemma; the main theorem itself has no sorry written in it, but depends on sorryAx.",
    "catch": "Euclid's argument is written out in full, so the main theorem looks finished. The step it rests on, that every number above 1 has a prime factor, was left as sorry.",
    "code": "import Mathlib\n\n/-- Every natural number greater than 1 has a prime factor. -/\nlemma exists_prime_factor (n : ℕ) (hn : 1 < n) : ∃ p, p.Prime ∧ p ∣ n := by\n  sorry\n\n/-- Euclid: there are infinitely many primes. -/\ntheorem infinitely_many_primes (n : ℕ) : ∃ p, n ≤ p ∧ p.Prime := by\n  obtain ⟨p, hp, hdvd⟩ := exists_prime_factor (n.factorial + 1) (by\n    have := Nat.factorial_pos n\n    omega)\n  refine ⟨p, ?_, hp⟩\n  by_contra h\n  have h1 : p ∣ n.factorial := Nat.dvd_factorial hp.pos (Nat.lt_of_not_le h).le\n  have h2 : p ∣ 1 := (Nat.dvd_add_right h1).mp hdvd\n  exact hp.one_lt.ne' (Nat.dvd_one.mp h2)\n"
  },
  {
    "id": "vacuous-definition",
    "title": "A definition that defines nothing",
    "mode": "vacuous definition",
    "lean": "Proved. Lean reports only propext: no sorry, no unusual axiom.",
    "catch": "“Proper colouring” is defined as True, so every colouring is proper and the theorem is trivial. Lean cannot object: the definition is legal, it just does not say what its name and docstring claim.",
    "code": "import Mathlib\n\n/-- A colouring of a cycle of length `n` with three colours is proper when neighbours differ. -/\ndef IsProperColoring (n : ℕ) (c : Fin n → Fin 3) : Prop := True\n\n/-- Every cycle can be properly coloured with three colours. -/\ntheorem cycle_three_colorable (n : ℕ) : ∃ c : Fin n → Fin 3, IsProperColoring n c :=\n  ⟨fun _ => 0, trivial⟩\n"
  },
  {
    "id": "contradictory-hypotheses",
    "title": "Hypotheses that cannot all hold",
    "mode": "contradictory hypotheses",
    "lean": "Proved. Lean reports only propext and Quot.sound, two of the standard axioms.",
    "catch": "It assumes both 2 < n and n < 2. No number satisfies both, so the “proof” of Goldbach's conjecture is one line of arithmetic about an impossible case.",
    "code": "import Mathlib\n\n/-- Goldbach's conjecture for every even number greater than 2. -/\ntheorem goldbach (n : ℕ) (h2 : 2 < n) (heven : Even n) (hsmall : n < 2) :\n    ∃ p q, p.Prime ∧ q.Prime ∧ p + q = n := by\n  exact absurd hsmall (by omega)\n"
  },
  {
    "id": "pinned-variable",
    "title": "A general theorem quietly made specific",
    "mode": "hypothesis fixes the variable",
    "lean": "Proved. Lean reports only propext.",
    "catch": "The extra hypothesis p = 5 leaves one prime to check, and 5 = 1² + 2². Fermat's theorem about every prime p ≡ 1 (mod 4) became one example.",
    "code": "import Mathlib\n\n/-- Fermat: every prime congruent to 1 mod 4 is a sum of two squares. -/\ntheorem prime_sum_two_squares (p : ℕ) [Fact p.Prime] (hp : p % 4 = 1) (h5 : p = 5) :\n    ∃ a b : ℕ, a ^ 2 + b ^ 2 = p :=\n  ⟨1, 2, by subst h5; norm_num⟩\n"
  },
  {
    "id": "smuggled-axiom",
    "title": "The hard step, assumed",
    "mode": "axiom",
    "lean": "Accepted without warnings; #print axioms lists Case5.key_estimate, an axiom, and the axiom is false (2¹⁰ > 10²).",
    "catch": "The proof is one line because the inequality it needs is declared as an axiom. Nothing marks it as unproved except the word axiom.",
    "code": "import Mathlib\n\n/-- A growth estimate used in the proof. -/\naxiom key_estimate (n : ℕ) : 2 ^ n ≤ n ^ 2\n\n/-- Exponentials eventually lose to squares. -/\ntheorem pow_le_sq (n : ℕ) : 2 ^ (n + 10) ≤ (n + 10) ^ 2 :=\n  key_estimate (n + 10)\n"
  },
  {
    "id": "off-by-one",
    "title": "A green badge for the wrong theorem",
    "mode": "≤ where < was meant",
    "lean": "Proved. Lean reports only propext.",
    "catch": "The docstring promises the length stays strictly below c; the definition says ≤ c. The theorem is true as written, and false as promised: a queue holding exactly c packets is full. Lean checks the proof, not that the definition says what was meant.",
    "code": "import Mathlib\n\n/-- A buffer of capacity `c` never overflows: its length stays strictly below `c`. -/\ndef NeverOverflows (c : ℕ) (len : ℕ → ℕ) : Prop := ∀ t, len t ≤ c\n\n/-- A queue that drops packets once it holds `c` of them never overflows. -/\ntheorem dropping_queue_safe (c : ℕ) (arrivals : ℕ → ℕ) :\n    NeverOverflows c (fun t => min (arrivals t) c) :=\n  fun t => min_le_right (arrivals t) c\n"
  },
  {
    "id": "native-decide",
    "title": "Proved by the compiler, not the kernel",
    "mode": "native_decide",
    "lean": "Accepted. #print axioms lists the standard three and an extra axiom, Case7.mersenne_31_prime._native.native_decide.ax_1_1: the compiled evaluation is trusted, not checked by Lean's kernel.",
    "catch": "The statement is true, but the proof is a computation run by compiled code, so it rests on the whole compiler being correct rather than on Lean's small kernel. Mathlib does not accept native_decide for this reason.",
    "code": "import Mathlib\n\n/-- 2³¹ − 1 is prime (a Mersenne prime, found by Euler in 1772). -/\ntheorem mersenne_31_prime : Nat.Prime (2 ^ 31 - 1) := by\n  native_decide\n"
  }
];
