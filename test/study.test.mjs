// The study's design and its data checks, and the recognition of AI keys: plain logic, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { repoRoot } from "./load-lean.mjs";

const dir = mkdtempSync(join(tmpdir(), "lean-lens-study-"));
const load = async (from, to, swaps = {}) => {
  let s = readFileSync(join(repoRoot, from), "utf8");
  for (const [a, b] of Object.entries(swaps)) s = s.replaceAll(`"${a}"`, `"${b}"`);
  writeFileSync(join(dir, to), s);
  return import(join(dir, to));
};
await load("src/data/case-studies.ts", "cases.ts");
const { STUDY_ITEMS, STUDY_VERSION, SOUND, FLAWED, planStudy, inRound, isTestRun } = await load("src/lib/study/items.ts", "items.ts", { "@/data/case-studies": "./cases.ts" });
const { toCsv, itemStats } = await load("src/lib/study/analysis.ts", "analysis.ts", { "./items": "./items.ts" });
const { detectProvider } = await load("src/lib/ai/catalog.ts", "catalog.ts");

const item = (id) => STUDY_ITEMS.find((i) => i.id === id);
const response = (over = {}) => ({
  id: "x", version: STUDY_VERSION, group: "A", source: "", startedAt: "s", finishedAt: "f",
  about: { role: "", field: "", lean: "", trustBefore: 3 },
  items: [{ id: "two-ab", condition: "plain", position: 1, answer: "yes", confidence: 4, reason: "", ms: 1000 }],
  after: { trustAfter: 3, easier: 3, wouldUse: 3, helped: [], missing: "" },
  ...over,
});

test("each participant judges one sound and one flawed proof in each condition, all different", () => {
  for (let k = 0; k < 400; k++) {
    const plan = planStudy(k % 2 ? "A" : "B");
    assert.equal(new Set(plan.map((p) => p.item.id)).size, 4);
    assert.equal(new Set(plan.map((p) => `${p.condition}:${p.item.correct}`)).size, 4);
    assert.ok(plan.every((p) => !p.item.retired));
  }
});

test("the retired Gauss proof is not drawn, but old answers to it still count when asked for", () => {
  assert.ok(!FLAWED.includes("gauss-range") && item("gauss-range").retired);
  assert.equal(SOUND.length + FLAWED.length, STUDY_ITEMS.filter((i) => !i.retired).length);
  assert.ok(!itemStats([response()]).some((i) => i.id === "gauss-range"));
  const old = response({ items: [{ id: "gauss-range", condition: "lens", position: 1, answer: "no", confidence: 3, reason: "", ms: 1 }] });
  assert.deepEqual(itemStats([old]).find((i) => i.id === "gauss-range").lens, { n: 1, right: 1 });
});

test("every flawed proof names a line that is in its code", () => {
  for (const i of STUDY_ITEMS.filter((x) => x.correct === "no")) assert.ok(i.code.split("\n").some((l) => l.includes(i.culprit)), i.id);
});

test("pilot and test responses stay out of the round", () => {
  assert.ok(inRound(response()) && inRound(response({ source: "faculty-jan" })) && inRound(response({ source: "testers" })));
  assert.ok(!inRound(response({ version: "2026-12-v4" })) && !inRound(response({ source: "test" })) && !inRound(response({ source: "test-ido" })));
  assert.ok(isTestRun("TEST"));
});

test("free text cannot run as a formula when the CSV is opened", () => {
  const r = response({ after: { trustAfter: 3, easier: 3, wouldUse: 3, helped: [], missing: '=HYPERLINK("http://x")' } });
  assert.ok(toCsv([r]).includes(`"'=HYPERLINK(""http://x"")"`));
});

test("a key's company is told by its prefix, and never guessed", () => {
  assert.equal(detectProvider(" sk-ant-api03-abc "), "anthropic");
  assert.equal(detectProvider("sk-or-v1-abc"), "openrouter");
  assert.equal(detectProvider("sk-proj-abc"), "openai");
  assert.equal(detectProvider("AIzaSyabc"), "google");
  assert.equal(detectProvider("something-else"), null);
});
