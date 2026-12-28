// The explanations shipped with the site (src/data/saved): their shape, and that the home page points at files that have them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { nameInfo, parseLean, readDefinition, readStatement, repoRoot } from "./load-lean.mjs";

const dir = join(repoRoot, "src/data/saved");
const names = readdirSync(dir).filter((f) => f.endsWith(".json"));
const repos = names.map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));

test("every saved explanation is complete and tied to its declaration", () => {
  for (const r of repos)
    for (const [path, f] of Object.entries(r.files)) {
      assert.ok(f.about.length > 20, `${r.repo} ${path}: about`);
      for (const [name, d] of Object.entries(f.decls)) {
        assert.match(d.of, /^[0-9a-f]{16}$/, `${path} ${name}: fingerprint`);
        assert.ok(d.plainReading, `${path} ${name}: plain reading`);
        for (const text of [d.plainReading, ...d.proofSketch.map((s) => s.step), ...d.warnings.map((w) => w.message)])
          assert.equal((text.match(/(?<!\\)\$/g) ?? []).length % 2, 0, `${path} ${name}: unclosed math`);
      }
    }
});

test("every file of saved explanations is loaded, one per repository", () => {
  const src = readFileSync(join(repoRoot, "src/lib/ai/saved.ts"), "utf8");
  for (const f of names) assert.ok(src.includes(`@/data/saved/${f}"`), `${f} is not imported by saved.ts`);
  assert.equal(new Set(repos.map((r) => r.repo.toLowerCase())).size, repos.length);
});

test("the home page opens files that have explanations", () => {
  const src = readFileSync(join(repoRoot, "src/lib/examples.ts"), "utf8").split("export const EXPLAINED")[1];
  const cards = [...src.matchAll(/repo: "([^"]+)"[\s\S]*?file: "([^"]+)"/g)];
  assert.ok(cards.length >= 1);
  for (const [, repo, file] of cards) assert.ok(repos.find((r) => r.repo === repo)?.files[file], `${repo} ${file}`);
});

test("a Lean name that JavaScript objects inherit is not found, rather than a function", () => {
  for (const n of ["constructor", "toString", "valueOf", "hasOwnProperty"]) assert.equal(nameInfo(n), null, n);
});

test("the image of ℚ in ℝ reads as ℚ, not as the range of ι", () => {
  const d = parseLean("theorem t : Dense (Set.range ((↑) : ℚ → ℝ)) := by simp").decls[0];
  const { text } = readStatement(d.kind, d.binders, d.type);
  assert.ok(!text.includes("iota"), text);
  assert.match(text, /mathbb\{?.?Q|ℚ|rational/i);
});

test("a list called h is a list, not an assumption", () => {
  const d = parseLean("def conning (α : Type) (h : List α) (a : α) : List α := List.cons a h").decls[0];
  const { text } = readDefinition(d.kind, d.fullName, d.binders, d.type ?? "", d.source.slice(d.bodyOffset));
  assert.ok(!text.includes("Suppose"), text);
  assert.match(text, /Let \$h\$ be a (word|list)/);
});

test("every simple version belongs to a saved explanation and has no symbols", () => {
  const simple = JSON.parse(readFileSync(join(repoRoot, "src/data/simple.json"), "utf8"));
  for (const [repo, words] of Object.entries(simple)) {
    const known = new Set(Object.values(repos.find((r) => r.repo === repo)?.files ?? {}).flatMap((f) => Object.keys(f.decls)));
    for (const path of Object.keys(words.files)) assert.ok(repos.find((r) => r.repo === repo).files[path], `${repo} ${path}: no such file`);
    for (const [name, text] of [...Object.entries(words.decls), ...Object.entries(words.files)]) {
      assert.ok(name in words.files || known.has(name), `${repo} ${name}: no such explanation`);
      assert.ok(!/[$`\\]/.test(text) && text.length < 330, `${repo} ${name}: keep it short and free of symbols`);
    }
  }
});
