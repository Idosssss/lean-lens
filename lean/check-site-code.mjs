// Checks that every piece of Lean code the site shows as compiled is the code Lean compiles here:
// the case studies (src/data/case-studies.ts) must appear in public/CaseStudies.lean, and the
// study's proofs (src/lib/study/items.ts) in public/Study.lean or public/CaseStudies.lean.
// Usage, from the repository root: node lean/check-site-code.mjs
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const cases = read("public/CaseStudies.lean");
const study = read("public/Study.lean");

/** The code without its `import` line, which the Lean files have once at the top. */
const body = (code) => code.replace(/^import Mathlib\s*/, "").trim();

const problems = [];
let checked = 0;

// case-studies.ts: one JSON-style object per case, with "id" and "code" string literals.
const caseSrc = read("src/data/case-studies.ts");
for (const m of caseSrc.matchAll(/"id": "([^"]+)"[\s\S]*?"code": ("(?:[^"\\]|\\.)*")/g)) {
  checked++;
  if (!cases.includes(body(JSON.parse(m[2])))) problems.push(`case study ${m[1]}: its code is not in public/CaseStudies.lean`);
}

// items.ts: inline code is a template literal; the other items take a case study's code.
const itemSrc = read("src/lib/study/items.ts");
for (const m of itemSrc.matchAll(/id: "([^"]+)",[\s\S]*?code: (`[\s\S]*?`|caseCode\("[^"]+"\))/g)) {
  if (m[2].startsWith("caseCode")) continue; // checked above, as a case study
  checked++;
  const code = body(m[2].slice(1, -1));
  if (!study.includes(code) && !cases.includes(code)) problems.push(`study item ${m[1]}: its code is not in public/Study.lean`);
}

console.log(`${checked} code samples checked`);
if (checked < 9) problems.push(`expected at least 9 code samples, found ${checked}: has the format of the source files changed?`);
for (const p of problems) console.error(p);
process.exit(problems.length ? 1 : 0);
