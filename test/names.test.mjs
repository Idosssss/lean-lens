// Which declaration a name means. The case that went wrong: `Prime` in Mathlib's `namespace Nat` is
// `Nat.Prime`, and the page explained the `Prime` of a general ring, marked "checked against Lean".
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { definitionsUsed, loadServer, lookupIn, matchesLean, parseLean, repoRoot, resolveName, scopeOf } from "./load-lean.mjs";

const RING = parseLean(`
def IsUnit [Monoid M] (a : M) : Prop :=
  ∃ u : Mˣ, u = a

def Prime (p : M) : Prop :=
  p ≠ 0 ∧ ¬IsUnit p ∧ ∀ a b, p ∣ a * b → p ∣ a ∨ p ∣ b
`);
const NAT = parseLean(`
namespace Nat

def Prime (p : ℕ) : Prop :=
  Irreducible p

protected def Even (n : ℕ) : Prop :=
  n % 2 = 0

end Nat
`);
const EUCLID = parseLean(`
open Nat

namespace Nat

theorem exists_infinite_primes (n : ℕ) : ∃ p, n ≤ p ∧ Prime p := by
  sorry

theorem ring_prime (p : ℕ) : _root_.Prime p := by
  sorry

end Nat

theorem outside (p : ℤ) : Prime p := by
  sorry

theorem Nat.dotted (p : ℕ) : Prime p := by
  sorry
`);
const all = [...EUCLID.decls, ...RING.decls, ...NAT.decls]; // the ring's Prime comes first, as in Mathlib's imports
const named = (n) => EUCLID.decls.find((d) => d.fullName === n);

const { analyzeDecl } = await loadServer("repo.ts");
const index = new Map(
  all.map((d) => [d.fullName, { ...d, path: "x.lean", line: d.startLine, isDefinition: d.kind === "def", namespace: scopeOf(d), isProtected: d.modifiers.includes("protected"), hasSorry: false }]),
);
const audited = (n) => analyzeDecl({ index, parsed: EUCLID }, named(n)).readFirst.map((r) => r.decl.fullName);

test("the definitions to audit are the ones Lean would use", () => {
  assert.deepEqual(audited("Nat.exists_infinite_primes"), ["Nat.Prime"]);
  assert.deepEqual(audited("Nat.ring_prime"), ["Prime", "IsUnit"]);
});

test("outside the namespace the general definition is still found", () => {
  assert.deepEqual(audited("outside"), ["Prime", "IsUnit"]);
});

test("a dotted declaration name opens its namespace", () => {
  assert.deepEqual(audited("Nat.dotted"), ["Nat.Prime"]);
});

test("the 'where' lines explain the same definition", () => {
  const where = (n) => definitionsUsed(named(n), lookupIn(all)).map((w) => w.name);
  assert.equal(where("Nat.exists_infinite_primes").includes("Prime"), false);
  assert.equal(lookupIn(all)("Prime", named("Nat.exists_infinite_primes")).fullName, "Nat.Prime");
  assert.equal(where("outside")[0], "Prime");
});

test("the innermost namespace wins, then the outer ones, then the name itself, then what is open", () => {
  const names = new Set(["f", "A.f", "A.B.f", "g", "A.g", "h", "O.h", "O.k"]);
  const find = (n, ns, opens = []) => resolveName(n, ns, opens, (x) => (names.has(x) ? x : undefined));
  assert.equal(find("f", "A.B"), "A.B.f");
  assert.equal(find("g", "A.B"), "A.g");
  assert.equal(find("h", "A.B", ["O"]), "h");
  assert.equal(find("k", "A.B", ["O"]), "O.k");
  assert.equal(find("_root_.f", "A.B"), "f");
  assert.equal(find("missing", "A.B", ["O"]), undefined);
});

test("a protected name is not meant by its last part alone", () => {
  const find = lookupIn([...parseLean("def Even (n : M) : Prop := ∃ r, n = r + r\n").decls, ...all]);
  assert.equal(find("Even", named("Nat.exists_infinite_primes")).fullName, "Even");
  assert.equal(find("Nat.Even", named("Nat.exists_infinite_primes")).fullName, "Nat.Even");
});

test("a hover card's docstring is that of the name in its namespace", async () => {
  const { lookupDoc } = await loadServer("mathlib-docs.ts");
  const docs = { Prime: "ring", "Nat.Prime": "nat", "Finset.card": "size" };
  assert.equal(lookupDoc(docs, "Prime", "Nat", ["Nat"]).full, "Nat.Prime");
  assert.equal(lookupDoc(docs, "Prime", "", ["Nat"]).full, "Prime");
  assert.equal(lookupDoc(docs, "card", "", ["Finset"]).full, "Finset.card");
  assert.equal(lookupDoc(docs, "nothing", "Nat", []), null);
});

test("'matches Lean's list' is said only when it does", () => {
  assert.equal(matchesLean(["LTS"], ["LTS", "LTS.Tr"], ["LTS", "LTS.Tr"]), true);
  assert.equal(matchesLean(["Prime"], ["Prime"], ["Nat.Prime"]), false); // Lean names another definition
  assert.equal(matchesLean(["LTS"], ["LTS"], ["LTS", "LTS.Tr"]), false); // Lean lists one the page does not show
  assert.equal(matchesLean(["Nat.Prime"], ["Nat.Prime"], []), false); // the report does not cover its module
  assert.equal(matchesLean([], [], []), false);
  assert.equal(matchesLean([], [], undefined), false);
});

test("the bundled Mathlib report does not vouch for Euclid's definitions", () => {
  const report = JSON.parse(readFileSync(join(repoRoot, "src/data/verified/leanprover-community__mathlib4.json"), "utf8"));
  const d = report.files.flatMap((f) => f.decls).find((x) => x.name === "Nat.exists_infinite_primes");
  assert.match(d.type, /Nat\.Prime p/); // what the page must explain
  assert.equal(matchesLean(["Nat.Prime"], ["Nat.Prime"], d.statementUses), false);
});
