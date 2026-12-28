import Mathlib

/-!
The sound proofs used by the study at /study (src/lib/study/items.ts), and the answer key for the
flawed ones: for each, a theorem showing that what the code proves is not the claim shown to
participants. Every claim is true, so only the code can tell a flawed proof from a sound one.
"pinned-variable" is case 4 of CaseStudies.lean; "off-by-one" (case 6) is no longer drawn. Everything here compiles with no
warnings, and `#print axioms` lists only standard axioms; the Lean workflow checks both.
-/

namespace StudyTwoAb
/-- For all real numbers a and b, 2ab ≤ a² + b². -/
theorem two_ab_le_sq_add_sq (a b : ℝ) : 2 * a * b ≤ a ^ 2 + b ^ 2 := by
  nlinarith [sq_nonneg (a - b)]
end StudyTwoAb

namespace StudyEuclid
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
end StudyEuclid

namespace StudyOddSum
/-- The sum of the first n odd numbers, 1 + 3 + ⋯ + (2n − 1), is n². -/
theorem sum_first_odd (n : ℕ) : ∑ i ∈ Finset.range n, (2 * i + 1) = n ^ 2 := by
  induction n with
  | zero => simp
  | succ k ih =>
    rw [Finset.sum_range_succ, ih]
    ring
end StudyOddSum

namespace StudyEvenSquare
/-- The square of an even integer is even. -/
theorem even_sq (n : ℤ) (h : Even n) : Even (n ^ 2) := by
  obtain ⟨k, rfl⟩ := h
  exact ⟨2 * k ^ 2, by ring⟩
end StudyEvenSquare

namespace StudySinBounded
/-- f is bounded on ℝ. -/
def IsBounded (f : ℝ → ℝ) : Prop :=
  ∃ M, ∀ x, |f x| ≤ M

/-- The sine function is bounded on ℝ. -/
theorem sin_bounded : IsBounded Real.sin :=
  ⟨1, Real.abs_sin_le_one⟩
end StudySinBounded

/-! ## The flawed proofs: each compiles, and none proves its comment -/
namespace StudyDouble
/-- f is uniformly continuous on ℝ. -/
def IsUniformlyContinuous (f : ℝ → ℝ) : Prop :=
  ∀ x, ∀ ε > 0, ∃ δ > 0, ∀ y, |y - x| < δ → |f y - f x| < ε

/-- The function x ↦ 2x is uniformly continuous on ℝ. -/
theorem double_uniformly_continuous : IsUniformlyContinuous (fun x => 2 * x) := by
  intro x ε hε
  refine ⟨ε / 2, by positivity, fun y hy => ?_⟩
  rw [← mul_sub, abs_mul, abs_two]
  linarith
end StudyDouble

namespace StudyRationals
/-- A set S ⊆ ℝ is dense: every nonempty open interval (a, b) contains a point of S. -/
def IsDenseSet (S : Set ℝ) : Prop :=
  ∀ a b : ℝ, a < b → b < a → ∃ x ∈ S, a < x ∧ x < b

/-- The rational numbers are dense in ℝ. -/
theorem rationals_dense : IsDenseSet (Set.range ((↑) : ℚ → ℝ)) := by
  intro a b hab hba
  exact absurd (hab.trans hba) (lt_irrefl a)
end StudyRationals

namespace StudyHalves
/-- Half of n plus half of n is n. -/
theorem half_add_half (n : ℕ) : ((n / 2 : ℕ) : ℝ) + ((n / 2 : ℕ) : ℝ) ≤ n := by
  exact_mod_cast (by omega : n / 2 + n / 2 ≤ n)
end StudyHalves

namespace StudyPrimes
/-- For every n there is a prime p ≥ n that is 3 modulo 4. -/
theorem primes_three_mod_four (n : ℕ) : ∃ p, n ≤ p → p.Prime ∧ p % 4 = 3 := by
  refine ⟨3, fun _ => ⟨?_, ?_⟩⟩
  · norm_num
  · norm_num
end StudyPrimes

/-! ## Answer key for the flawed items -/
namespace StudyKey

/-- "pinned-variable" (case 4): the hypothesis `p = 5` leaves one prime, so the theorem says nothing
about the other primes `p ≡ 1 (mod 4)` that Fermat's theorem is about, such as 13. -/
theorem pinned_variable_leaves_out_primes : ∃ p : ℕ, p.Prime ∧ p % 4 = 1 ∧ p ≠ 5 :=
  ⟨13, by norm_num, by norm_num, by norm_num⟩

/-- "off-by-one" (case 6): the claim shown is that the dropping queue always holds strictly fewer
than `c` packets. It is false: once full, the queue holds exactly `c`. -/
theorem off_by_one_claim_is_false :
    ¬ ∀ (c : ℕ) (arrivals : ℕ → ℕ) (t : ℕ), min (arrivals t) c < c :=
  fun h => absurd (h 1 (fun _ => 1) 0) (by norm_num)

/-- "double-uniform": the definition is plain continuity, since `δ` may depend on `x`. -/
theorem double_uniform_is_only_continuity (f : ℝ → ℝ) :
    StudyDouble.IsUniformlyContinuous f ↔ Continuous f := by
  rw [Metric.continuous_iff]
  simp only [StudyDouble.IsUniformlyContinuous, Real.dist_eq]

/-- "dense-rationals": every set satisfies the definition, even the empty one. -/
theorem dense_rationals_holds_for_every_set (S : Set ℝ) : StudyRationals.IsDenseSet S :=
  fun a _ hab hba => absurd (hab.trans hba) (lt_irrefl a)

/-- "half-cast": the two halves in the code do not add up to `n`; for `n = 1` they add up to `0`. -/
theorem half_cast_halves_do_not_add_up :
    ¬ ∀ n : ℕ, ((n / 2 : ℕ) : ℝ) + ((n / 2 : ℕ) : ℝ) = n :=
  fun h => absurd (h 1) (by norm_num)

/-- "exists-implies": with `→` in place of `∧`, the same sentence holds for a property that only
the number `3` has, although no number from `4` on has it. -/
theorem exists_implies_says_nothing_about_large_numbers :
    (∀ n : ℕ, ∃ p, n ≤ p → p = 3) ∧ ¬ ∀ n : ℕ, ∃ p, n ≤ p ∧ p = 3 :=
  ⟨fun _ => ⟨3, fun _ => rfl⟩, fun h => by obtain ⟨p, h1, h2⟩ := h 4; omega⟩
end StudyKey

#print axioms StudyTwoAb.two_ab_le_sq_add_sq
#print axioms StudyEuclid.infinitely_many_primes
#print axioms StudyKey.pinned_variable_leaves_out_primes
#print axioms StudyKey.off_by_one_claim_is_false
#print axioms StudyOddSum.sum_first_odd
#print axioms StudyEvenSquare.even_sq
#print axioms StudySinBounded.sin_bounded
#print axioms StudyDouble.double_uniformly_continuous
#print axioms StudyRationals.rationals_dense
#print axioms StudyHalves.half_add_half
#print axioms StudyPrimes.primes_three_mod_four
#print axioms StudyKey.double_uniform_is_only_continuity
#print axioms StudyKey.dense_rationals_holds_for_every_set
#print axioms StudyKey.half_cast_halves_do_not_add_up
#print axioms StudyKey.exists_implies_says_nothing_about_large_numbers
