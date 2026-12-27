// The exact statements pages lead with, and the results an author's README names.
import assert from "node:assert/strict";
import test from "node:test";
import { definitionsUsed, exactStatement, irWords, lookupIn, parseLean, readmeResults } from "./load-lean.mjs";

const CHVATAL = `
def IsDownset (D : Finset (Finset α)) : Prop :=
  ∀ A ∈ D, ∀ B, B ⊆ A → B ∈ D

def star (D : Finset (Finset α)) (i : α) : Finset (Finset α) :=
  D.filter (i ∈ ·)

theorem exists_star [Nonempty α] (D : Finset (Finset α)) (hD : IsDownset D) :
    ∃ i : α, star D i ⊆ D := by
  sorry
`;
const read = (binders, type) => irWords("theorem", binders, type)?.text ?? "";

test("a function on finite sets is a function, not a finite subset", () => {
  const text = read("(h : Finset α → ℝ)", "0 ≤ h ∅");
  assert.match(text, /h \\colon .*\\to \\mathbb\{R\}/);
  assert.doesNotMatch(text, /subset/);
});

test("a family of finite sets is named as one", () => {
  assert.match(read("(D : Finset (Finset α))", "D ⊆ D"), /finite family of finite subsets of \$\\alpha\$/);
});

test("simple hypotheses share one sentence", () => {
  assert.match(read("{a b c : ℝ} (ha : 0 < a) (hb : 0 < b) (hc : 0 < c)", "0 < a * b * c"), /Suppose that \$a, b, c > 0\$\./);
});

test("a lower and an upper bound become a chain", () => {
  assert.match(read("(p : ℝ) (h0 : 0 ≤ p) (h1 : p ≤ 1)", "p * p ≤ p"), /\$0 \\le p \\le 1\$/);
});

test("signs and powers keep their brackets", () => {
  assert.match(read("(x : ℝ)", "(-x) ^ 2 = x ^ 2"), /\\left\(-x\\right\)\^\{2\}/);
  assert.match(read("(a b : ℝ)", "a - (-b) = a + b"), /a - \\left\(-b\\right\)/);
});

test("a sum over a condition writes the condition under the sum", () => {
  assert.match(read("(s : Finset ℕ) (f : ℕ → ℕ)", "∑ x ∈ s, (if x < 3 then f x else 0) ≤ 5"), /\\sum_\{x \\in s,\\ x < 3\} f\(x\)/);
});

test("a statement explains the repository's definitions it uses", () => {
  const { decls } = parseLean(CHVATAL);
  const lookup = lookupIn(decls);
  const theorem = decls.find((d) => d.name === "exists_star");
  assert.match(exactStatement(theorem, [], lookup).text, /there is \$i \\in \\alpha\$ such that/);
  const where = definitionsUsed(theorem, lookup);
  assert.deepEqual(where.map((w) => w.name).sort(), ["IsDownset", "star"]);
  assert.match(where.find((w) => w.name === "star").text, /^\$\\mathrm\{star\}\(D, i\) = \\\{ x \\in D \\mid i \\in x \\\}\$\.$/);
});

test("a theorem that is one named proposition is stated in full", () => {
  const { decls } = parseLean("def Conj : Prop :=\n  ∀ n : ℕ, 2 ≤ n → n < n * n\n\ntheorem conj : Conj := by\n  sorry\n");
  assert.match(exactStatement(decls[1], [], lookupIn(decls)).text, /n < n/);
});

test("README tables, lists and sentences name results with their numbers", () => {
  const found = readmeResults(
    [
      "The main result is `Chvatal.exists_maximum_star` in [Main](Chvatal/Main.lean).",
      "",
      "- Theorem 1.3 is found in `ReductionTo2.lean` under the name `trivial_iff_trivial_for_2`.",
      "- `Chvatal.star_intersecting`: every star is intersecting.",
      "",
      "| Result | Lean | File |",
      "| --- | --- | --- |",
      "| Theorem B.1: a bound | [omega_le](A/B.lean#L16) | x |",
    ].join("\n"),
  );
  const by = Object.fromEntries(found.map((r) => [r.name, r]));
  assert.equal(by["Chvatal.exists_maximum_star"].label, "Main result");
  assert.equal(by["trivial_iff_trivial_for_2"].label, "Theorem 1.3");
  assert.deepEqual(by["trivial_iff_trivial_for_2"].files, ["ReductionTo2.lean"]);
  assert.equal(by["Chvatal.star_intersecting"].remark, "Every star is intersecting.");
  assert.equal(by["omega_le"].label, "Theorem B.1");
  assert.equal(by["omega_le"].remark, "A bound");
});

test("division of whole numbers rounds down; division of reals does not", () => {
  const said = (src) => exactStatement(parseLean(src).decls[0], [], () => undefined).text;
  assert.match(said("theorem a (n : ℕ) : ((n / 2 : ℕ) : ℝ) + 1 ≤ n := x"), /lfloor \\frac\{n\}\{2\}/);
  assert.match(said("theorem b : ∀ k : ℕ, k / 3 ≤ k := x"), /lfloor \\frac\{k\}\{3\}/);
  assert.match(said("theorem c (s : Finset ℕ) : s.card / 2 ≤ 7 := x"), /lfloor/);
  // One real number in the comparison makes all of it real; so does (n : ℝ).
  assert.doesNotMatch(said("theorem d (n : ℕ) (x : ℝ) : n / 2 ≤ x := x"), /lfloor/);
  assert.doesNotMatch(said("theorem e (n : ℕ) : (n : ℝ) / 2 ≤ n := x"), /lfloor/);
  // The conversion settles it even where the reading leaves the conversion out.
  assert.doesNotMatch(said("theorem h (T : Set ℝ) : {r : ℝ | ∃ n : ℕ, 1 ≤ n ∧ r = (f T : ℝ) ^ (1 / (n : ℝ))}.Nonempty := x"), /lfloor/);
  // A type that is not known stays as it is written, and n(n − 1)/2 is exact.
  assert.doesNotMatch(said("theorem f (n : ℕ) (g : ℕ → ℝ) : g n / 2 ≤ g n := x"), /lfloor/);
  assert.doesNotMatch(said("theorem g (n : ℕ) : 0 ≤ n * (n - 1) / 2 := x"), /lfloor/);
});

test("Mˣ is the units of M", () => {
  const d = parseLean("theorem a (M : Type) [Monoid M] (a : M) : ∃ u : Mˣ, ↑u = a := x").decls[0];
  assert.match(exactStatement(d, [], () => undefined).text, /there is a unit \$u\$ of \$M\$/);
});
