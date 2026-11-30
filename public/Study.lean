import Mathlib

/-!
The two sound proofs used by the study at /study (src/lib/study/items.ts), and the answer key for
the two flawed ones, which are cases 4 and 6 of CaseStudies.lean: for each, a theorem proving that
the code does not prove the claim shown to participants. Everything here compiles with no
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

end StudyKey

#print axioms StudyTwoAb.two_ab_le_sq_add_sq
#print axioms StudyEuclid.infinitely_many_primes
#print axioms StudyKey.pinned_variable_leaves_out_primes
#print axioms StudyKey.off_by_one_claim_is_false
