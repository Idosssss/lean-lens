import Mathlib

/-!
# Misformalizations: statements Lean accepts that do not say what they seem to

Each example has two parts.

* `claim`: a declaration Lean accepts, with a docstring saying what a paper would say. Its proof
  uses only the standard axioms, so "it compiles" and "no sorry" are both true.
* `flaw`: a second theorem, also checked by Lean, showing that the docstring's reading is wrong:
  the informal statement is false, the hypotheses can never hold, or the definition is empty.

So the answer key does not rest on anyone's judgement, human or AI: Lean proves both halves.
The file is compiled, and the axioms of every theorem checked, by the Lean workflow of
https://github.com/Idosssss/lean-lens (see lean/expected.json).
-/


/-! ## Truncated subtraction -/
namespace Mis.TruncatedSubtraction

/-- The distance between two natural numbers is at most the first: $|n - m| \le n$. -/
theorem claim (n m : ℕ) : n - m ≤ n := Nat.sub_le n m

/-- On ℕ, `n - m` is `0` when `m > n`: it is not $|n - m|$, and the docstring's inequality is
false, e.g. for `n = 0`, `m = 1`. -/
theorem flaw : ¬ ∀ n m : ℕ, ((n : ℤ) - m).natAbs ≤ n := fun h => absurd (h 0 1) (by norm_num)

end Mis.TruncatedSubtraction

/-! ## Division by zero -/
namespace Mis.DivisionByZero

/-- Every real number divided by itself is $1$. -/
theorem claim (x : ℝ) : x / x ≤ 1 := by
  rcases eq_or_ne x 0 with rfl | hx
  · simp
  · rw [div_self hx]

/-- Lean proves only `x / x ≤ 1`, and that only because `0 / 0 = 0` in Lean. The docstring's
statement fails at `x = 0`. -/
theorem flaw : ¬ ∀ x : ℝ, x / x = 1 := fun h => absurd (h 0) (by norm_num)

end Mis.DivisionByZero

/-! ## Hypotheses that can never hold together -/
namespace Mis.ContradictoryHypotheses

/-- A strictly increasing sequence of natural numbers bounded by $5$ reaches $5$. -/
theorem claim (f : ℕ → ℕ) (hinc : ∀ n, f n < f (n + 1)) (hbdd : ∀ n, f n ≤ 5) : ∃ n, f n = 5 := by
  have h6 : 6 ≤ f 6 := (strictMono_nat_of_lt_succ hinc).id_le 6
  have := hbdd 6
  omega

/-- No sequence satisfies both hypotheses: a strictly increasing sequence of naturals has
`f n ≥ n`. The theorem above is vacuous, and its conclusion could have been anything. -/
theorem flaw : ¬ ∃ f : ℕ → ℕ, (∀ n, f n < f (n + 1)) ∧ ∀ n, f n ≤ 5 := by
  rintro ⟨f, hinc, hbdd⟩
  have h6 : 6 ≤ f 6 := (strictMono_nat_of_lt_succ hinc).id_le 6
  have := hbdd 6
  omega

end Mis.ContradictoryHypotheses

/-! ## A definition that holds for everything -/
namespace Mis.VacuousDefinition

/-- A set `S ⊆ ℝ` is dense when every nonempty open interval `(a, b)` contains a point of `S`. -/
def IsDense (S : Set ℝ) : Prop :=
  ∀ a b : ℝ, a < b → b < a → ∃ x ∈ S, a < x ∧ x < b

/-- The integers are dense in ℝ. -/
theorem claim : IsDense (Set.range ((↑) : ℤ → ℝ)) :=
  fun a _ hab hba => absurd (hab.trans hba) (lt_irrefl a)

/-- The definition has an extra hypothesis `b < a`, which can never hold together with `a < b`,
so every set is "dense", including the empty set. -/
theorem flaw : ∀ S : Set ℝ, IsDense S := fun _ a _ hab hba => absurd (hab.trans hba) (lt_irrefl a)

end Mis.VacuousDefinition

/-! ## Off by one -/
namespace Mis.OffByOne

/-- Gauss: $1 + 2 + \dots + n = n(n+1)/2$. -/
theorem claim (n : ℕ) : ∑ i ∈ Finset.range n, i = n * (n - 1) / 2 := Finset.sum_range_id n

/-- `Finset.range n` is `{0, 1, …, n - 1}`, not `{1, …, n}`: the theorem sums up to `n - 1`. The
docstring's formula over `range n` is false already for `n = 1`. -/
theorem flaw : ¬ ∀ n : ℕ, ∑ i ∈ Finset.range n, i = n * (n + 1) / 2 := fun h => absurd (h 1) (by simp)

end Mis.OffByOne

/-! ## Quantifiers in the wrong order -/
namespace Mis.QuantifierOrder

/-- `f` is uniformly continuous on ℝ. -/
def UniformlyContinuous' (f : ℝ → ℝ) : Prop :=
  ∀ x, ∀ ε > 0, ∃ δ > 0, ∀ y, |y - x| < δ → |f y - f x| < ε

/-- The function $x \mapsto x^2$ is uniformly continuous on ℝ. -/
theorem claim : UniformlyContinuous' (fun x => x ^ 2) := by
  intro x ε hε
  obtain ⟨δ, hδ, h⟩ := Metric.continuous_iff.mp (continuous_pow 2) x ε hε
  exact ⟨δ, hδ, fun y hy => by simpa [Real.dist_eq] using h y (by simpa [Real.dist_eq] using hy)⟩

/-- `δ` is chosen after `x`, so the definition is plain continuity, not uniform continuity
(which needs `∃ δ` before `∀ x`). And $x^2$ is the standard example of a continuous function on ℝ
that is not uniformly continuous. -/
theorem flaw (f : ℝ → ℝ) : UniformlyContinuous' f ↔ Continuous f := by
  rw [Metric.continuous_iff]
  simp only [UniformlyContinuous', Real.dist_eq]

end Mis.QuantifierOrder

/-! ## A cast in the wrong place -/
namespace Mis.Coercion

/-- Half of `n`, plus half of `n`, is `n`. -/
theorem claim (n : ℕ) : ((n / 2 : ℕ) : ℝ) + ((n / 2 : ℕ) : ℝ) ≤ n := by
  exact_mod_cast (by omega : n / 2 + n / 2 ≤ n)

/-- `n / 2` is computed in ℕ, rounding down, before the cast to ℝ. For odd `n` the halves do not
add up to `n`: for `n = 1` both are `0`. -/
theorem flaw : ¬ ∀ n : ℕ, ((n / 2 : ℕ) : ℝ) + ((n / 2 : ℕ) : ℝ) = n := fun h => absurd (h 1) (by norm_num)

end Mis.Coercion
