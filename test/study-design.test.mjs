// The study's design rules (src/lib/study/items.ts), checked over many seeded draws (test/study.test.mjs holds the data checks): each participant judges four
// different proofs, one sound and one flawed in each condition, two with plain code and two with Lean Lens,
// group A starting with plain code and group B with Lean Lens. Plain Node, like the readers' tests.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "lean-lens-study-"));
mkdirSync(join(dir, "data"));
mkdirSync(join(dir, "study"));
writeFileSync(join(dir, "data", "case-studies.ts"), readFileSync(join(repo, "src/data/case-studies.ts"), "utf8"));
writeFileSync(
  join(dir, "study", "items.ts"),
  readFileSync(join(repo, "src/lib/study/items.ts"), "utf8").replace('from "@/data/case-studies"', 'from "../data/case-studies.ts"'),
);
const { STUDY_ITEMS, planStudy, SOUND, FLAWED } = await import(join(dir, "study", "items.ts"));

/** A small seeded generator, so a failure can be replayed. */
function rng(seed) {
  let x = seed >>> 0;
  return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

test("every plan follows the design", () => {
  const random = rng(2026);
  for (let k = 0; k < 4000; k++) {
    const group = k % 2 ? "A" : "B";
    const plan = planStudy(group, random);
    assert.equal(plan.length, 4);
    assert.equal(new Set(plan.map((p) => p.item.id)).size, 4, "four different proofs");
    for (const c of ["plain", "lens"]) {
      const kinds = plan.filter((p) => p.condition === c).map((p) => p.item.correct).sort();
      assert.deepEqual(kinds, ["no", "yes"], `one sound and one flawed proof with ${c}`);
    }
    const first = group === "A" ? "plain" : "lens";
    assert.deepEqual(plan.map((p) => p.condition), [first, first, ...[first === "plain" ? "lens" : "plain"].flatMap((x) => [x, x])]);
    assert.ok(plan.every((p) => !p.item.retired), "retired proofs are not drawn");
  }
});

test("every proof of the pool is drawn in both conditions", () => {
  const random = rng(7);
  const seen = new Map();
  for (let k = 0; k < 2000; k++) for (const p of planStudy(k % 2 ? "A" : "B", random)) seen.set(`${p.item.id}:${p.condition}`, true);
  for (const id of [...SOUND, ...FLAWED]) for (const c of ["plain", "lens"]) assert.ok(seen.has(`${id}:${c}`), `${id} with ${c}`);
});

test("every flawed proof names the code to highlight and the Lean theorem that settles it", () => {
  for (const item of STUDY_ITEMS) {
    assert.ok(item.key.theorem && item.key.file, `${item.id}: a Lean key`);
    if (item.correct === "no") {
      assert.ok(item.culprit, `${item.id}: a culprit`);
      assert.ok(item.code.includes(item.culprit), `${item.id}: the culprit is in the code`);
    }
  }
});
