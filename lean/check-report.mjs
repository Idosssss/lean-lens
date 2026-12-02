// Compares Lean's report on lean/ (written by export/LeanLensExport.lean) with expected.json.
// Usage: node check-report.mjs report.json expected.json
import { readFileSync, appendFileSync } from "node:fs";

const [reportPath, expectedPath] = process.argv.slice(2);
const report = JSON.parse(readFileSync(reportPath, "utf8"));
const expected = JSON.parse(readFileSync(expectedPath, "utf8"));
const STANDARD = new Set(["propext", "Classical.choice", "Quot.sound"]);

const decls = new Map();
for (const f of report.files) for (const d of f.decls) decls.set(d.name, d);

const rows = [];
let failed = 0;
for (const [name, want] of Object.entries(expected)) {
  if (name.startsWith("_")) continue;
  const d = decls.get(name);
  const problems = [];
  if (!d) problems.push("not in the report");
  else {
    if (want.axioms === "standard" && !d.axioms.every((a) => STANDARD.has(a))) problems.push(`expected only the standard axioms`);
    for (const a of want.include ?? []) if (!d.axioms.includes(a)) problems.push(`expected axiom ${a}`);
    if (want.includeMatching && !d.axioms.some((a) => new RegExp(want.includeMatching).test(a))) problems.push(`expected an axiom matching /${want.includeMatching}/`);
    if ("sorry" in want && d.sorry !== want.sorry) problems.push(`expected sorry = ${want.sorry}`);
    if ("sorryHere" in want && d.sorryHere !== want.sorryHere) problems.push(`expected sorryHere = ${want.sorryHere}`);
    if (!("contradiction" in d)) problems.push("the report has no vacuity fields: is the export tool current?");
    for (const h of want.unusedIncludes ?? []) if (!(d.unusedHypotheses ?? []).includes(h)) problems.push(`expected ${h} to be reported unused`);
    for (const h of want.unusedExcludes ?? []) if ((d.unusedHypotheses ?? []).includes(h)) problems.push(`${h} is used, but reported unused`);
    if (want.vacuous && !d.contradiction) problems.push("expected Lean to find the hypotheses contradictory");
    if ("trivial" in want && (d.triviality?.verdict ?? null) !== want.trivial) problems.push(`expected triviality ${want.trivial}, got ${d.triviality?.verdict ?? null}`);
  }
  if (problems.length) failed++;
  rows.push(`| ${problems.length ? "❌" : "✅"} | \`${name}\` | ${d ? d.axioms.map((a) => `\`${a}\``).join(", ") || "none" : "–"} | ${problems.join("; ")} |`);
}

// No false alarms: a vacuity flag on any declaration expected.json does not mark is a failure.
for (const d of decls.values()) {
  const want = expected[d.name] ?? {};
  if (d.contradiction && !want.vacuous) {
    failed++;
    rows.push(`| ❌ | \`${d.name}\` | | unexpected: hypotheses found contradictory (${d.contradiction}) |`);
  }
  if (d.triviality && want.trivial !== d.triviality.verdict) {
    failed++;
    rows.push(`| ❌ | \`${d.name}\` | | unexpected: predicate holds ${d.triviality.verdict === "always" ? "for every input" : "for no input"} (${d.triviality.tactic}) |`);
  }
}

const summary = [
  `### Lean verdicts on the site's examples`,
  ``,
  `Lean ${report.leanVersion}, commit \`${String(report.commit).slice(0, 7)}\``,
  ``,
  `| | Declaration | Axioms | Problem |`,
  `|---|---|---|---|`,
  ...rows,
  ``,
].join("\n");
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
if (failed) {
  console.error(`${failed} declaration(s) do not match expected.json`);
  process.exit(1);
}
