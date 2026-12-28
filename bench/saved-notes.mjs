// Checks explanations written in advance and builds src/data/saved/*.json from them.
//   node --experimental-strip-types bench/saved-notes.mjs <notes.json> <checkout> [--out src/data/saved/name.json]
// notes.json: { repo: "owner/name", files: { "Path/File.lean": { about, decls: { "Full.name": {plainReading, proofSketch: [{step, lean}], warnings: []} } } } }
// Every quoted piece of Lean must be an exact substring of its declaration, and every formula must render.
// Each explanation is stored with a fingerprint of the declaration: when the author changes it, the old words are not shown.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import katex from "katex";
import { parseLean } from "../test/load-lean.mjs";

const [notesPath, checkout, flag, out] = process.argv.slice(2);
const notes = JSON.parse(readFileSync(notesPath, "utf8"));
const fingerprint = (source) => createHash("sha256").update(source.replace(/\s+/g, " ").trim()).digest("hex").slice(0, 16);
const problems = [];
const TOPICS = ["natural_subtraction", "division_by_zero", "coercion", "vacuous_hypothesis", "missing_hypothesis", "unusual_definition", "sorry_or_axiom", "implicit_variables", "other"];

const text = (where, s, max) => {
  if (typeof s !== "string" || !s.trim()) return problems.push(`${where}: empty text`);
  if (s.length > max) problems.push(`${where}: ${s.length} characters, at most ${max}`);
  if ((s.replace(/\\\$/g, "").match(/\$/g)?.length ?? 0) % 2) problems.push(`${where}: unbalanced $`);
  const plain = s.replace(/\$\$[\s\S]+?\$\$|\$[^$]+\$/g, "").replace(/`[^`]*`/g, "");
  if (/[∀∃∈∉⊆∪∩≤≥≠→↔∧∨ℕℤℝ𝔽∑∏]|\\[a-zA-Z]+/.test(plain)) problems.push(`${where}: mathematics outside $...$: ${plain.match(/.{0,20}(?:[∀∃∈∉⊆∪∩≤≥≠→↔∧∨ℕℤℝ𝔽∑∏]|\\[a-zA-Z]+).{0,20}/)[0]}`);
  if (/—/.test(s)) problems.push(`${where}: em dash`);
  for (const m of s.matchAll(/\$\$([\s\S]+?)\$\$|\$([^$]+)\$/g))
    try {
      katex.renderToString(m[1] ?? m[2], { throwOnError: true, strict: "ignore" });
    } catch (e) {
      problems.push(`${where}: ${e.message}`);
    }
};

const built = { repo: notes.repo, files: {} };
let n = 0;
for (const [path, file] of Object.entries(notes.files)) {
  const full = join(checkout, path);
  if (!existsSync(full)) { problems.push(`${path}: no such file`); continue; }
  const decls = new Map(parseLean(readFileSync(full, "utf8")).decls.map((d) => [d.fullName, d]));
  text(`${path} about`, file.about, 700);
  built.files[path] = { about: file.about, decls: {} };
  for (const [name, x] of Object.entries(file.decls)) {
    const at = `${path} ${name}`;
    const d = decls.get(name);
    if (!d) { problems.push(`${at}: no such declaration. Close: ${[...decls.keys()].filter((k) => k.endsWith(name.split(".").pop())).join(", ") || "none"}`); continue; }
    n++;
    text(`${at} plainReading`, x.plainReading, 600);
    if (!Array.isArray(x.proofSketch) || !Array.isArray(x.warnings)) { problems.push(`${at}: proofSketch and warnings must be arrays`); continue; }
    if (x.proofSketch.length > 12) problems.push(`${at}: more than 12 steps`);
    x.proofSketch.forEach((s, i) => {
      text(`${at} step ${i + 1}`, s.step, 700);
      if (typeof s.lean !== "string" || (s.lean && !d.source.includes(s.lean))) problems.push(`${at} step ${i + 1}: not in the source: ${s.lean}`);
      if (s.lean?.includes("\n")) problems.push(`${at} step ${i + 1}: quote one line only`);
    });
    x.warnings.forEach((w, i) => {
      text(`${at} warning ${i + 1}`, w.message, 400);
      if (!["note", "caution", "serious"].includes(w.severity) || !TOPICS.includes(w.topic)) problems.push(`${at} warning ${i + 1}: bad severity or topic (${w.severity}, ${w.topic})`);
      if (typeof w.lean !== "string" || (w.lean && !d.source.includes(w.lean))) problems.push(`${at} warning ${i + 1}: not in the source: ${w.lean}`);
    });
    built.files[path].decls[name] = { of: fingerprint(d.source), ...x };
  }
}
console.log(problems.length ? problems.join("\n") : "no problems", `\n${n} declarations, ${problems.length} problems`);
if (problems.length) process.exit(1);
if (flag === "--out") writeFileSync(out, JSON.stringify(built, null, 1) + "\n");
