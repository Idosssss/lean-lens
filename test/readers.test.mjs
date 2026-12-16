// Regression tests for the rule-based readers (no AI): how a Lean file is cut into declarations, and the
// plain-words readings of statements and definitions. Each case is a shape met in a real repository
// (most from Yuval Filmus's projects) that the readers once got wrong.
//
//   npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLean, readDefinition, readStatement } from "./load-lean.mjs";

const decl = (src, i = 0) => parseLean(src).decls[i];
const body = (d) => d.source.slice(d.bodyOffset).trim();
const oneLine = (s) => s.replace(/\s+/g, " ").trim();
const statement = (src) => {
  const d = decl(src);
  return readStatement(d.kind, d.binders, d.type)?.text ?? null;
};
const definition = (src) => {
  const d = decl(src);
  return readDefinition(d.kind, d.name, d.binders, d.type, d.source.slice(d.bodyOffset))?.text ?? null;
};

// ── Cutting a file into declarations ──────────────────────────────────────────────────────────────

test("a statement line that opens with an absolute value is part of the statement", () => {
  const d = decl("lemma p {a : ℝ} :\n  |a| = |a/2| + |a/2| := by\n  sorry\n");
  assert.equal(oneLine(d.type), "|a| = |a/2| + |a/2|");
  assert.match(body(d), /^by/);
});

test("an absolute value closed lines later is still the statement", () => {
  const d = decl("theorem m (c : ℕ) :\n    |Real.log (c : ℝ) -\n        (c : ℝ) * 2| ≤\n      1 := by\n  sorry\n");
  assert.equal(oneLine(d.type), "|Real.log (c : ℝ) - (c : ℝ) * 2| ≤ 1");
});

test("cases of a definition still start its body", () => {
  for (const src of [
    "def fib : ℕ → ℕ\n  | 0 => 0\n  | 1 => 1\n  | (n+2) => fib n + fib (n+1)\n",
    "def g : ℕ → ℕ\n  | 0 | 1 => 1\n  | _ => 2\n",
    "def h : ℤ → ℤ\n  | x => |x| + 1\n",
    "theorem z : ∀ n : ℕ, n + 0 = n\n  | 0 => rfl\n  | n+1 => rfl\n",
  ]) {
    const d = decl(src);
    assert.match(body(d), /^\|/, src);
    assert.doesNotMatch(d.type, /=>/, src);
  }
});

test("constructors of an inductive type start its body", () => {
  for (const src of ["inductive C where\n  | O (i : Fin 4)\n  | S (i j : Fin 4)\n", "inductive T\n  | leaf | node (l r : T)\n", "inductive D : Type where\n  | mk (h : |x| < 1) : D\n"]) {
    assert.match(body(decl(src)), /^\|/, src);
  }
});

test("a statement that goes on at column 0 is not cut off", () => {
  const colon = decl("lemma l (x : List ℝ) (h : x = [10, 20, 30])\n: (x ++ [40, 50]).length = 5 := by\n  simp [h]\n");
  assert.equal(oneLine(colon.type), "(x ++ [40, 50]).length = 5");
  const binders = decl("theorem s\n{F X : Type*} [Field F]\n    (r : ℕ)\n    : ∃ q : ℕ, 1 ≤ q := by\n  sorry\n");
  assert.match(binders.binders, /\{F X : Type\*\}/);
  assert.equal(oneLine(binders.type), "∃ q : ℕ, 1 ≤ q");
});

test("a hypothesis written on its own line at column 0 is kept", () => {
  const src = "theorem t (a b : ℕ)\n(h : a ≤ b) : a < b + 1 := by\n  omega\n";
  assert.match(decl(src).binders, /h : a ≤ b/);
  assert.match(statement(src), /a \\le b/);
});

test("prose left outside a comment does not join the declaration above it", () => {
  const p = parseLean("def V (s : ℕ) : Prop :=\n  s > 0\n\n**T1 (soundness).** Proves that\n- Base case: here\ntheorem u : V 1 := by\n  decide\n");
  assert.doesNotMatch(p.decls[0].source, /Proves/);
  assert.equal(p.decls.at(-1).name, "u");
});

// ── Readings ──────────────────────────────────────────────────────────────────────────────────────

test("absolute values read as absolute values", () => {
  assert.match(statement("lemma p {a : ℝ} :\n  |a| = |a/2| + |a/2| := by\n  sorry\n"), /absolute value of \$a\$/);
});

test("a structure: fields with comments, defaults and their own arguments", () => {
  const text = definition("structure Predicate where\n  -- width\n  m : ℕ\n  hm : m ≥ 1 -- at least one\n  a : Fin m → ℕ\n  ha (i : Fin m) : a i ≥ 2\n");
  assert.ok(text, "no reading");
  assert.match(text, /four fields/);
  assert.match(text, /`ha`, a proof that for every/);
});

test("a field whose type goes on over several lines", () => {
  const text = definition("structure P where\n  n : ℕ\n  big : ∀ k : ℕ,\n    k ≤ n →\n      k < n + 1\n");
  assert.ok(text, "no reading");
  assert.match(text, /two fields/);
});

test("a field that is a fact for every input reads as a proof, not a family of functions", () => {
  const text = definition("structure IsBarber (b : Person) : Prop where\n  proof : ∀ p, p ≠ b → (b.shaves p ↔ ¬ p.shaves p)\n");
  assert.match(text, /a proof that for every \$p\$/);
  assert.doesNotMatch(text, /indexed family/);
});

test("a field that is a family of maps stays a family of maps", () => {
  const text = definition("structure Hom (C D : Complex) where\n  map : ∀ i, C.V i → D.V i\n");
  assert.match(text, /family of functions/);
});

test("a field the text cannot classify gets no reading rather than a guess", () => {
  // DeterministicState could be a property (then this is a fact) or a structure (then a family): unknown.
  const text = definition("class Deterministic (lts : LTS State Label) where\n  deterministic : ∀ s, lts.DeterministicState s\n");
  assert.ok(!text || !/indexed family/.test(text), text);
});

test("an inductive type whose constructors take arguments", () => {
  const text = definition("inductive Domino\n| H (lft : Point)\n| V (top : Point)\nderiving Repr\n");
  assert.match(text, /built in one of two ways/);
  assert.match(text, /`H`, from `lft`/);
});

test("an enumeration still reads as one of its values", () => {
  assert.match(definition("inductive Sign\n  | plus | minus\n  deriving DecidableEq\n"), /is one of: `plus` or `minus`/);
});

test("an absolute value in a rule does not split it", () => {
  const text = definition("inductive Small : ℝ → Prop\n  | mk (x : ℝ) : |x| < 1 → Small x\n");
  assert.ok(!text || !/two rules/.test(text), text);
});

test("a long enumeration over several lines lists every value", () => {
  const text = definition("inductive Candidate\n  | o₀ | o₁ | o₂\n  | s₀ | s₁ | s₂\n  | s₀₁ | s₀₂ | s₁₀ | s₁₂ | s₂₀ | s₂₁\n  deriving DecidableEq, Fintype\n");
  assert.match(text, /is one of: `o₀`, .*`s₂₁`/);
});
