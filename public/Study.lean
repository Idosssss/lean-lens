import Mathlib

/-!
The two sound proofs used by the study at /study (src/lib/study/items.ts). The two flawed ones are
cases 4 and 6 of CaseStudies.lean. Check with `lake env lean Study.lean`: both should compile with
no warnings, and `#print axioms` should list only propext, Classical.choice and Quot.sound.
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

#print axioms StudyTwoAb.two_ab_le_sq_add_sq
#print axioms StudyEuclid.infinitely_many_primes
