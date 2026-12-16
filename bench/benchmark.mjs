/**
 * Text scan versus compiled environment: how much does reading Lean as text miss?
 *
 * For each target it runs both of Lean Lens's readers on the same source:
 *   - the compiled one: export/LeanLensExport.lean inside a Lake project that has the target built;
 *   - the text one: src/lib/lean/parse.ts, which is what every page uses without a report.
 * and compares them declaration by declaration. The result is src/data/benchmark.json, shown on
 * the site at /accuracy.
 *
 *   node --experimental-strip-types bench/benchmark.mjs <lake-project-dir>
 *
 * The Lake project must have the targets built (here: a project depending on CSLib, which brings
 * Mathlib with its prebuilt cache). Exports are cached in bench/out/.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..");
const lake = resolve(process.argv[2] ?? "");
if (!existsSync(join(lake, "lakefile.toml")) && !existsSync(join(lake, "lakefile.lean"))) {
  console.error("usage: node --experimental-strip-types bench/benchmark.mjs <lake-project-dir>");
  process.exit(1);
}

// Node cannot resolve the parser's extensionless imports; a copy with explicit ones can.
const lib = mkdtempSync(join(tmpdir(), "lean-lens-bench-"));
for (const f of readdirSync(join(repo, "src/lib/lean"))) {
  const s = readFileSync(join(repo, "src/lib/lean", f), "utf8").replace(/from "\.\/([a-z-]+)"/g, 'from "./$1.ts"')
    // The lean modules read some tables from src/data with the app's `@/` alias: point those at the files.
    .replace(/from "@\/data\/([\w-]+)\.json";/g, (_, n) => `from ${JSON.stringify(join(repo, "src/data", `${n}.json`))} with { type: "json" };`);
  writeFileSync(join(lib, f), s);
}
const { parseLean } = await import(join(lib, "parse.ts"));

const pkg = (name) => join(lake, ".lake/packages", name);
const TARGETS = [
  { label: "Course project (lean_project)", module: "LeanProject", src: lake, why: "a project in progress, with sorry" },
  { label: "CSLib (all of it)", module: "Cslib", src: pkg("cslib"), why: "a whole library: 300+ files, cross-file dependencies" },
  { label: "Mathlib · Nat.Prime.Infinite", module: "Mathlib.Data.Nat.Prime.Infinite", src: pkg("mathlib"), why: "a short classical proof" },
  { label: "Mathlib · Nat.Prime.Basic", module: "Mathlib.Data.Nat.Prime.Basic", src: pkg("mathlib"), why: "many small lemmas" },
  { label: "Mathlib · SumFourSquares", module: "Mathlib.NumberTheory.SumFourSquares", src: pkg("mathlib"), why: "a long proof built from lemmas" },
  { label: "Mathlib · Algebra.Group.Basic", module: "Mathlib.Algebra.Group.Basic", src: pkg("mathlib"), why: "@[to_additive] writes half the lemmas" },
  { label: "Mathlib · Order.Basic", module: "Mathlib.Order.Basic", src: pkg("mathlib"), why: "section variables everywhere" },
  { label: "Mathlib · Topology.Basic", module: "Mathlib.Topology.Basic", src: pkg("mathlib"), why: "instance arguments from variable lines" },
  { label: "Mathlib · SimpleGraph.Basic", module: "Mathlib.Combinatorics.SimpleGraph.Basic", src: pkg("mathlib"), why: "structures and generated lemmas" },
  { label: "Mathlib · Finset.Card", module: "Mathlib.Data.Finset.Card", src: pkg("mathlib"), why: "a large file of combinatorics" },
];

const out = join(here, "out");
mkdirSync(out, { recursive: true });
const STANDARD = ["propext", "Classical.choice", "Quot.sound"];

function exportOf(module) {
  const cache = join(out, `${module}.json`);
  if (!existsSync(cache)) {
    console.error(`exporting ${module} …`);
    const json = execFileSync("lake", ["env", "lean", "--run", join(repo, "export/LeanLensExport.lean"), module], {
      cwd: lake,
      maxBuffer: 1 << 30,
      encoding: "utf8",
    });
    writeFileSync(cache, json);
  }
  return JSON.parse(readFileSync(cache, "utf8"));
}

/** In-file name following, as the site does for a file without a report. */
function textDependsOnSorry(decls) {
  const byKey = new Map();
  for (const d of decls) {
    byKey.set(d.fullName, d);
    if (!byKey.has(d.name)) byKey.set(d.name, d);
  }
  const written = (d) => d.flags.some((f) => f.kind === "sorry" || f.kind === "admit");
  const memo = new Map();
  const visit = (d, stack) => {
    if (memo.has(d)) return memo.get(d);
    if (stack.has(d)) return false;
    stack.add(d);
    let r = written(d);
    for (const t of [...d.signatureTokens, ...d.bodyTokens]) {
      if (r) break;
      const u = byKey.get(t);
      if (u && u !== d) r = visit(u, stack);
    }
    stack.delete(d);
    memo.set(d, r);
    return r;
  };
  return (d) => visit(d, new Set());
}

const results = [];
for (const t of TARGETS) {
  const report = exportOf(t.module);
  const compiled = new Map();
  for (const f of report.files) for (const d of f.decls) if (d.kind !== "recursor") compiled.set(d.name, { ...d, path: f.path });

  const text = new Map();
  const sources = new Map();
  let lines = 0;
  for (const f of report.files) {
    const p = join(t.src, f.path);
    if (!existsSync(p)) continue;
    const src = readFileSync(p, "utf8");
    sources.set(f.path, src);
    lines += src.split("\n").length;
    const parsed = parseLean(src);
    const deps = textDependsOnSorry(parsed.decls);
    for (const d of parsed.decls) {
      if (d.kind === "example") continue;
      text.set(d.fullName, { d, path: f.path, dependsText: deps(d), variables: parsed.variables });
    }
  }

  // Pair by name; then pair what is left by place, which catches anonymous instances
  // (`instance : Foo α` is `instance@L12` to the text and `instFooα` to Lean).
  const pair = new Map(); // compiled name → text key
  for (const n of compiled.keys()) if (text.has(n)) pair.set(n, n);
  const pairedText = new Set(pair.values());
  for (const [k, t] of text) {
    if (pairedText.has(k)) continue;
    const hit = [...compiled.values()].find(
      (c) => !pair.has(c.name) && c.path === t.path && c.line >= t.d.startLine && c.line <= t.d.startLine + 3,
    );
    if (hit) {
      pair.set(hit.name, k);
      pairedText.add(k);
    }
  }
  const matched = [...pair.keys()];
  const compiledOnlyNames = [...compiled.keys()].filter((n) => !pair.has(n));
  const textOnly = [...text.keys()].filter((k) => !pairedText.has(k));

  // Why Lean has a declaration the text does not show.
  const writtenLines = new Set(matched.map((n) => `${compiled.get(n).path}:${compiled.get(n).line}`));
  const why = { copied: [], alias: [], syntax: [], field: [], other: [] };
  const structures = new Set([...text.values()].filter((t) => t.d.kind === "structure" || t.d.kind === "class").map((t) => t.d.fullName));
  // A copy made by @[to_additive] / @[to_dual] carries the line of the attribute, just above the original's name.
  const nearWritten = (c) => [0, 1, 2].some((k) => writtenLines.has(`${c.path}:${c.line + k}`));
  for (const n of compiledOnlyNames) {
    const c = compiled.get(n);
    const shortName = n.replace(/^.*\./, "");
    const src = sources.get(c.path) ?? "";
    const esc = shortName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (/«|\.Parser\.|^aesop_|[?!]$/.test(n) || /^(syntax|macro|notation|infix|prefix|postfix|elab|declare_syntax_cat)\b/m.test(src.split("\n")[c.line - 1] ?? "")) why.syntax.push(n);
    else if (new RegExp(`\\balias\\b[^\\n]*\\b${esc}\\b`).test(src)) why.alias.push(n);
    else if (structures.has(n.replace(/\.[^.]+$/, ""))) why.field.push(n);
    else if (nearWritten(c)) why.copied.push(n);
    else why.other.push(n);
  }

  let sorryAgree = 0, sorryHereC = 0, sorryHereT = 0;
  let dependsC = 0, dependsTextLocal = 0, dependsTextFollow = 0;
  const missedSorry = [];
  let instC = 0, instT = 0, declsMissingInst = 0;
  const missedInst = [];
  for (const n of matched) {
    const c = compiled.get(n);
    const { d, dependsText } = text.get(pair.get(n));
    const writtenT = d.flags.some((f) => f.kind === "sorry" || f.kind === "admit");
    if (c.sorryHere) sorryHereC++;
    if (writtenT) sorryHereT++;
    if (c.sorryHere === writtenT) sorryAgree++;
    if (c.sorry) {
      dependsC++;
      if (writtenT) dependsTextLocal++;
      if (dependsText) dependsTextFollow++;
      else if (missedSorry.length < 4) missedSorry.push({ name: n, path: c.path, line: c.line });
    }
    const ci = (c.instances ?? []).length;
    const ti = [...d.binders.matchAll(/\[([^[\]]+)\]/g)].length;
    instC += ci;
    instT += Math.min(ti, ci);
    if (ci > ti) {
      declsMissingInst++;
      if (missedInst.length < 4) missedInst.push({ name: n, path: c.path, line: c.line, compiled: c.instances, text: ti });
    }
  }
  const customAxioms = new Set();
  for (const c of compiled.values()) for (const a of c.axioms) if (a !== "sorryAx" && !STANDARD.includes(a)) customAxioms.add(a);
  const privateCount = [...compiled.values()].filter((c) => c.private).length;

  results.push({
    label: t.label,
    module: t.module,
    why: t.why,
    files: report.files.length,
    lines,
    compiled: compiled.size,
    text: text.size,
    matched: matched.length,
    compiledOnly: {
      count: compiledOnlyNames.length,
      examples: compiledOnlyNames.slice(0, 5),
      copied: { count: why.copied.length, examples: why.copied.slice(0, 4) },
      alias: { count: why.alias.length, examples: why.alias.slice(0, 4) },
      syntax: { count: why.syntax.length, examples: why.syntax.slice(0, 4) },
      field: { count: why.field.length, examples: why.field.slice(0, 4) },
      other: { count: why.other.length, examples: why.other.slice(0, 6) },
    },
    textOnly: { count: textOnly.length, examples: textOnly.slice(0, 5) },
    private: privateCount,
    sorry: {
      writtenCompiled: sorryHereC,
      writtenText: sorryHereT,
      writtenAgree: sorryAgree,
      dependsCompiled: dependsC,
      dependsFoundByTextLocal: dependsTextLocal,
      dependsFoundByTextFollowing: dependsTextFollow,
      missedExamples: missedSorry,
    },
    instances: { compiled: instC, textFound: instT, declsMissing: declsMissingInst, examples: missedInst },
    customAxioms: [...customAxioms],
  });
  console.error(`${t.label}: ${compiled.size} compiled, ${text.size} text, ${matched.length} matched`);
}

const manifest = JSON.parse(readFileSync(join(lake, "lake-manifest.json"), "utf8"));
const rev = (n) => manifest.packages.find((p) => p.name === n)?.rev ?? "";
const data = {
  generated: new Date().toISOString().slice(0, 10),
  leanVersion: readFileSync(join(lake, "lean-toolchain"), "utf8").trim(),
  mathlib: rev("mathlib"),
  cslib: rev("cslib"),
  targets: results,
};
writeFileSync(join(repo, "src/data/benchmark.json"), JSON.stringify(data, null, 2) + "\n");
console.error("wrote src/data/benchmark.json");
