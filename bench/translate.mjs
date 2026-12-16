/**
 * The rule-based translator on real files: every theorem's statement and proof outline, as a page
 * would show them, plus what it could not read and how long it took.
 *
 *   node --experimental-strip-types bench/translate.mjs [lake-project-dir] [--out file.md] [--only Name] [--imo]
 *
 * The corpus is the site's own Lean files (public/*.lean) and, when a Lake project with Mathlib is
 * given, a few Mathlib files and the project's own sources. Nothing is compiled.
 */

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..");
const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const outFile = flag("--out") ?? join(here, "out", "translate.md");
const only = flag("--only");
const imoFlag = args.includes("--imo") && (args.splice(args.indexOf("--imo"), 1), true);
const lake = args[0] ? resolve(args[0]) : null;

// Node cannot resolve the extensionless imports; a copy with explicit ones can.
const lib = mkdtempSync(join(tmpdir(), "lean-lens-translate-"));
for (const f of readdirSync(join(repo, "src/lib/lean"))) {
  const s = readFileSync(join(repo, "src/lib/lean", f), "utf8").replace(/from "\.\/([a-z-]+)"/g, 'from "./$1.ts"')
    // The lean modules read some tables from src/data with the app's `@/` alias: point those at the files.
    .replace(/from "@\/data\/([\w-]+)\.json";/g, (_, n) => `from ${JSON.stringify(join(repo, "src/data", `${n}.json`))} with { type: "json" };`);
  writeFileSync(join(lib, f), s);
}
const { parseLean, isProposition } = await import(join(lib, "parse.ts"));
const { ruleStatement } = await import(join(lib, "latex.ts"));
const { proofOutline } = await import(join(lib, "outline.ts"));

const files = [];
for (const f of readdirSync(join(repo, "public"))) if (f.endsWith(".lean") && !/^LeanLens/.test(f)) files.push(join(repo, "public", f));
if (lake) {
  const ml = join(lake, ".lake/packages/mathlib/Mathlib");
  for (const p of ["Data/Nat/Prime/Infinite.lean", "NumberTheory/SumFourSquares.lean", "Data/Nat/Factorial/Basic.lean", "Order/Basic.lean"])
    if (existsSync(join(ml, p))) files.push(join(ml, p));
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (f.startsWith(".") || f === "lake-packages") continue;
      if (statSync(p).isDirectory()) walk(p);
      else if (f.endsWith(".lean") && !/lakefile/.test(f)) files.push(p);
    }
  };
  for (const d of readdirSync(lake)) if (/^[A-Z]/.test(d) && statSync(join(lake, d)).isDirectory()) walk(join(lake, d));
  // --imo: Mathlib's formalised olympiad solutions, the closest thing to a paper a mathematician would paste.
  const imo = join(lake, ".lake/packages/mathlib/Archive/Imo");
  if (imoFlag && existsSync(imo)) for (const f of readdirSync(imo).sort()) if (f.endsWith(".lean")) files.push(join(imo, f));
}

let md = "# Translator output\n\n";
const totals = { files: 0, theorems: 0, steps: 0, generic: 0, code: 0, misses: new Map(), bare: new Map(), ms: 0, parseMs: 0 };
for (const file of files) {
  const src = readFileSync(file, "utf8");
  const t0 = performance.now();
  const parsed = parseLean(src);
  const t1 = performance.now();
  totals.parseMs += t1 - t0;
  totals.files++;
  const decls = parsed.decls.filter((d) => isProposition(d) && (!only || d.name.includes(only)));
  if (!decls.length) continue;
  md += `## ${relative(lake ?? repo, file)}\n\n`;
  const byName = new Map(parsed.decls.map((d) => [d.name, d]));
  for (const d of decls) {
    const s0 = performance.now();
    const st = ruleStatement(d.kind, d.name, d.binders, d.type);
    const bodyLine = d.startLine + (d.source.slice(0, d.bodyOffset).match(/\n/g)?.length ?? 0);
    const steps = d.proofStyle === "none" ? [] : proofOutline(d.source.slice(d.bodyOffset), bodyLine, [], { decl: d, lookup: (n) => byName.get(n) ?? byName.get(n.replace(/^.*\./, "")) });
    totals.ms += performance.now() - s0;
    totals.theorems++;
    for (const m of st.misses) totals.misses.set(m, (totals.misses.get(m) ?? 0) + 1);
    md += `### ${d.name} (line ${d.startLine})\n\n**Statement** (confidence ${st.confidence.toFixed(2)}): ${st.statement}\n\n`;
    for (const s of steps) {
      totals.steps++;
      // Code a reader must parse: backticks outside a "(`lemma`)" reference after its phrase.
      if (/`[^`]{3,}`/.test(s.text.replace(/\((?:`[^`]*`(?:, )?)+\)/g, ""))) totals.code++;
      for (const m of s.text.matchAll(/(?<!\()`([\p{L}_][\p{L}\p{N}_'.₀-₉]*)`/gu)) totals.bare.set(m[1], (totals.bare.get(m[1]) ?? 0) + 1);
      if (/^(Introduce|State an|Apply a lemma|Conclude\.|Build the statement)/.test(s.text)) totals.generic++;
      md += `${"  ".repeat(s.depth)}- [${s.kind}] ${s.text}\n`;
    }
    md += "\n";
  }
}
const top = [...totals.misses.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40);
const summary = `Files ${totals.files}, theorems ${totals.theorems}, proof steps ${totals.steps}; steps that are generic ${totals.generic}, steps showing long code ${totals.code}.
Time: parsing ${totals.parseMs.toFixed(0)} ms, statements and outlines ${totals.ms.toFixed(0)} ms (${(totals.ms / Math.max(1, totals.theorems)).toFixed(2)} ms per theorem).
Top misses: ${top.map(([m, n]) => `${m} (${n})`).join(", ")}
Names shown without words: ${[...totals.bare.entries()].sort((a, b) => b[1] - a[1]).slice(0, 60).map(([m, n]) => `${m} (${n})`).join(", ")}`;
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, `${md}\n---\n\n${summary}\n`);
console.log(summary);
console.log(`→ ${outFile}`);
