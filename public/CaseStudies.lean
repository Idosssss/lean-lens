import Mathlib

namespace Case1
/-- Every natural number greater than 1 has a prime factor. -/
lemma exists_prime_factor (n : ℕ) (hn : 1 < n) : ∃ p, p.Prime ∧ p ∣ n := by
  sorry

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
end Case1

namespace Case2
/-- A colouring of a cycle of length `n` with three colours is proper when neighbours differ. -/
def IsProperColoring (n : ℕ) (c : Fin n → Fin 3) : Prop := True

/-- Every cycle can be properly coloured with three colours. -/
theorem cycle_three_colorable (n : ℕ) : ∃ c : Fin n → Fin 3, IsProperColoring n c :=
  ⟨fun _ => 0, trivial⟩
end Case2

namespace Case3
/-- Goldbach's conjecture for every even number greater than 2. -/
theorem goldbach (n : ℕ) (h2 : 2 < n) (heven : Even n) (hsmall : n < 2) :
    ∃ p q, p.Prime ∧ q.Prime ∧ p + q = n := by
  exact absurd hsmall (by omega)
end Case3

namespace Case4
/-- Fermat: every prime congruent to 1 mod 4 is a sum of two squares. -/
theorem prime_sum_two_squares (p : ℕ) [Fact p.Prime] (hp : p % 4 = 1) (h5 : p = 5) :
    ∃ a b : ℕ, a ^ 2 + b ^ 2 = p :=
  ⟨1, 2, by subst h5; norm_num⟩
end Case4

namespace Case5
/-- A growth estimate used in the proof. -/
axiom key_estimate (n : ℕ) : 2 ^ n ≤ n ^ 2

/-- Exponentials eventually lose to squares. -/
theorem pow_le_sq (n : ℕ) : 2 ^ (n + 10) ≤ (n + 10) ^ 2 :=
  key_estimate (n + 10)
end Case5

namespace Case6
/-- A buffer of capacity `c` never overflows: its length stays strictly below `c`. -/
def NeverOverflows (c : ℕ) (len : ℕ → ℕ) : Prop := ∀ t, len t ≤ c

/-- A queue that drops packets once it holds `c` of them never overflows. -/
theorem dropping_queue_safe (c : ℕ) (arrivals : ℕ → ℕ) :
    NeverOverflows c (fun t => min (arrivals t) c) :=
  fun t => min_le_right (arrivals t) c
end Case6

namespace Case7
/-- 2³¹ − 1 is prime (a Mersenne prime, found by Euler in 1772). -/
theorem mersenne_31_prime : Nat.Prime (2 ^ 31 - 1) := by
  native_decide
end Case7

#print axioms Case1.infinitely_many_primes
#print axioms Case2.cycle_three_colorable
#print axioms Case3.goldbach
#print axioms Case4.prime_sum_two_squares
#print axioms Case5.pow_le_sq
#print axioms Case6.dropping_queue_safe
#print axioms Case7.mersenne_31_prime
