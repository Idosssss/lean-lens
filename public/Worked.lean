import Mathlib

/-!
# Worked examples

The numbers in the "Follow a small example" boxes on the site, each checked by Lean. The words
around them are written by people (or marked as written by an AI); the numbers are not taken on
trust. Compiled, and the axioms of every theorem checked, by the Lean workflow of
https://github.com/Idosssss/lean-lens (see lean/expected.json and src/data/worked.ts).
-/

/-! ## Euclid: infinitely many primes, followed for `n = 6`

`Nat.exists_infinite_primes` takes a prime factor `p` of `n! + 1` and shows `n ≤ p`: if `p ≤ n`,
then `p ∣ n!`, and with `p ∣ n! + 1` that gives `p ∣ 1`. -/
namespace WorkedEuclid

theorem factorial_six : Nat.factorial 6 = 720 := by decide

theorem factorial_six_add_one : Nat.factorial 6 + 1 = 7 * 103 := by norm_num [Nat.factorial]

theorem minFac_eq : Nat.minFac (Nat.factorial 6 + 1) = 7 := by norm_num [Nat.factorial]

theorem seven_prime : Nat.Prime 7 := by norm_num

/-- The prime factor found, 7, does not divide `6!`, as the proof says it cannot when `p ≤ n`
fails; and indeed `6 ≤ 7`. -/
theorem seven_not_dvd : ¬ 7 ∣ Nat.factorial 6 := by norm_num [Nat.factorial]

theorem six_le_seven : 6 ≤ 7 := by norm_num

end WorkedEuclid

/-! ## Lagrange: four squares, followed for `n = 15 = 3 · 5`

`Nat.sum_four_squares` handles primes first and multiplies with Euler's four-square identity
(`euler_four_squares`): a product of two sums of four squares is again one. -/
namespace WorkedFourSquares

theorem three : (3 : ℕ) = 1 ^ 2 + 1 ^ 2 + 1 ^ 2 + 0 ^ 2 := by norm_num

theorem five : (5 : ℕ) = 2 ^ 2 + 1 ^ 2 + 0 ^ 2 + 0 ^ 2 := by norm_num

/-- Euler's identity with `(a, b, c, d) = (1, 1, 1, 0)` and `(x, y, z, w) = (2, 1, 0, 0)`: the four
combinations are `1, 3, 2, -1`. -/
theorem combinations :
    ((1 : ℤ) * 2 - 1 * 1 - 1 * 0 - 0 * 0, 1 * 1 + 1 * 2 + 1 * 0 - 0 * 0,
      1 * 0 - 1 * 0 + 1 * 2 + 0 * 1, 1 * 0 + 1 * 0 - 1 * 1 + 0 * 2) = (1, 3, 2, -1) := by norm_num

theorem fifteen : (15 : ℕ) = 1 ^ 2 + 3 ^ 2 + 2 ^ 2 + 1 ^ 2 := by norm_num

end WorkedFourSquares
