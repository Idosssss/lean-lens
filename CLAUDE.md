@AGENTS.md

# Lean Lens: context for working on this repository

Lean Lens is a website that lets a mathematician read a Lean 4 repository like a paper: each theorem in
mathematical language beside its Lean code, with a plain account of what Lean has checked and what it has
not. Live at https://lean-lens.vercel.app. It is the course project of Ido Tal and Dor Gilad for the
Technion course 2360124 (Lean, taught by Yuval and Ashvni).

## The goal (judge every change against it)

A mathematician with no Lean background should reach the same verdict on a formalization that a Lean
expert would. That breaks into:

1. **Readable.** Statement in mathematics beside the Lean, every piece of the statement linked to the code
   that says it.
2. **Honest about what was checked.** Every fact says where it came from (see "Trust model"). Only Lean
   can make something green.
3. **About the statement, not only the proof.** Point the reader at the definitions and hidden
   assumptions a theorem depends on, and at statements that may not mean what they seem to.
4. **AI only explains.** It does the explaining for people: proofs step by step, answers to questions. It never decides a label, and every Lean
   fragment it points at is checked against the real source before it is shown.

Next step in the project plan: sessions with mathematicians who judge short formalizations (some with
planted flaws) on the site, then improve the site from what they get wrong. We find the mathematicians
ourselves.

## Trust model (do not weaken this)

| Source | Gives | Labels |
|---|---|---|
| **Lean**: a report `.lean-lens/report.json` in the repository, made by `export/LeanLensExport.lean`, or bundled in `src/data/verified/` | axioms of every declaration (as `#print axioms`), what it uses, instance arguments, and each file's git blob SHA | "Proved" (green), "Uses sorry", "Uses an axiom", marked *from Lean* |
| **The text**: files are read, never run (`src/lib/lean/scan.ts`, `parse.ts`) | `sorry`/`admit`/`axiom`/`native_decide` outside comments and strings, followed through the repository up to 4 levels | "Contains sorry", "No sorry in text" (grey, never green), marked *from the text* |
| **AI**: the reader's own Claude, ChatGPT or Gemini key | informal statement, proof sketch, meaning check, answers | always bylined with the model; never changes a label |

- A Lean report is used for a file only when its recorded SHA equals the SHA of the file shown.
- Only `propext`, `Classical.choice`, `Quot.sound` count as standard axioms. Wording lives in
  `src/lib/status.ts` and `src/components/Legend.tsx`; keep them consistent.
- Known gaps: a report could be hand-edited (the committer is shown on the repository page); the SHA covers
  the file, not Lean/Mathlib versions; the workflow offered to other repositories on `/report` has not yet
  run on any user's repository. Bundled reports cover the home page's examples at their pinned commits:
  CSLib's LTS file, Mathlib's Euclid and four-squares files, and PFR's Main, written by the "Bundled Lean
  reports" workflow (`.github/workflows/lean-reports.yml`, targets in `lean/bundled-reports.json`; it
  commits them to the branch). `idosssss/lean_project`'s report is older than its pinned commit, and that
  repository pins no toolchain or dependency versions, so it is not in the workflow. (The site's *own*
  Lean files are compiled and re-checked in CI; see below.)
- **Vacuity, from Lean.** The export and `#audit` try a few bounded tactics (`contradiction`, `omega`,
  `simp_all`, `linarith`, `norm_num`) to derive `False` from a theorem's hypotheses, and to prove a
  predicate true for every input or for none. A result is kept only if the kernel accepts the proof, so a
  "Vacuous" / "Always true" label is itself a theorem; no label means only that these tactics found
  nothing. The report fields are `contradiction`, `triviality` and `statementUses`.
- **Unused hypotheses, from Lean.** For a theorem with a complete proof, the export and `#audit` list the
  hypotheses its (beta-reduced) proof term never mentions (`unusedHypotheses`). A flag is certain; no flag
  is not: a tactic like `subst` can carry a hypothesis through the term without any step using it (Case 4,
  the pinned variable, is such a miss).

## The Lean side

- `export/LeanLensExport.lean`: compiles a project's environment and prints the report the site reads.
  This is the Lean piece the site depends on. Run: `lake env lean --run LeanLensExport.lean MyProject > .lean-lens/report.json`.
  Its `main` is `unsafe` because it loads the project's extensions (`loadExts := true`) so the vacuity
  checks can parse and run tactics; `LEAN_LENS_DEBUG=1` prints why each tactic failed.
- `export/LeanLensAudit.lean`: an `#audit Name` command with the same analysis for one theorem, shown in
  the editor's infoview. The site never runs it; `/report` and `/paste` only link to it. It shares the
  constant walk (`usedThroughAux`) with the export, so the two must stay in agreement.
- Copies of both are served from `public/` (keep `export/` and `public/` identical).
- Must compile on Lean v4.36.0 (CI) and v4.37.0-rc1 (Ido's local `lean_project`). Axioms Lean generates itself (one per `native_decide`, named like
  `X._native.native_decide.ax_1_1`) have internal names and must be kept, not walked through.
- `public/CaseStudies.lean` and `src/data/case-studies.ts`: small formalizations Lean accepts but that are
  misleading (hidden sorry, `native_decide`, off-by-one, vacuous definitions…). Every case must compile.
  They feed `/paste` and the "Spot the flaw" cards (`FLAWS` in `src/lib/examples.ts`).
- `public/Misformalizations.lean`: the library of misformalizations. Each has a `claim` (accepted by Lean,
  standard axioms only) and a `flaw` theorem that *proves* the informal reading wrong, so the answer key
  rests on Lean, not on anyone's judgement. `public/Study.lean`: the study's sound proofs and Lean answer key.
- **Lean CI** (`.github/workflows/lean.yml`, Lean project in `lean/`, Lean and Mathlib v4.36.0): the modules
  in `lean/LeanLensChecks/` are symlinks into `public/`, so the files visitors download are the files
  compiled. CI checks `export/` and `public/` copies are identical, that the code the site shows matches
  (`lean/check-site-code.mjs`), writes a report with the export tool, compares every verdict with
  `lean/expected.json` (`check-report.mjs`), runs `#audit` on the case studies, and re-checks proofs with
  `leanchecker`. Add every new theorem the site shows to `expected.json`.

## Stack and commands

- **Next.js 16.4 (App Router), React 19.3, TypeScript.** This is not the Next.js of most training data:
  read `node_modules/next/dist/docs/` before using an API (see AGENTS.md). Uses Cache Components and
  `"use cache: remote"`.
- `npm install`, `npm run dev -- --port 3217`, `npm run build`, `npm run lint`, `npm test`. Run lint, test and
  build before calling something done. `npm test` (`test/readers.test.mjs`, also run by the "Readers"
  workflow) holds the shapes the rule-based readers once got wrong; add a case when you fix a reading.
- Lint is strict: no `setState` inside effects, no reading refs during render (use
  `useSyncExternalStore` for browser state).
- KaTeX for mathematics (`src/components/MathText.tsx`, `src/lib/lean/latex.ts`). Inline code in text uses
  backticks → `<code class="tx-code">`.
- Env vars (names only; see `.env.example` and README): `NEXT_PUBLIC_SUPABASE_URL`,
  `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `LEAN_LENS_KEY_SECRET`, `LEAN_LENS_PUBLISH_TOKEN`,
  `GITHUB_TOKEN`. Never print, log or commit their values.
- Without `GITHUB_TOKEN` locally, GitHub allows 60 requests an hour and the site shows "GitHub is busy".
  Production on Vercel has a token. Pushing to `main` deploys to Vercel.
- Supabase is a project shared with other apps. Lean Lens tables are all prefixed `lean_lens_`, with
  row-level security. Never touch tables without that prefix.

## Map of the code

- `src/app/page.tsx`: home (hero, pencil sketch, examples, Spot the flaw, trust flow, CS examples).
- `src/app/[owner]/[repo]/page.tsx`: repository, file and theorem views (`?path=…&decl=…`).
- `src/app/paste`, `report`, `accuracy`, `about`, `search`, `translator`, `account`, `s/[id]` (shares).
- `src/app/api/*`: `explain`, `explain-file`, `ask`, `check`, `search`, `index`.
- `src/components/`: `RepoViews.tsx` (theorem page, verdict bar, trust card), `FileReader.tsx`,
  `DeclReader.tsx`, `LeanCode.tsx` (highlighting, linked ranges, hover tips), `HeroSketch.tsx`,
  `PasteAudit.tsx`, `Shell.tsx`, `Tour.tsx`.
- `src/lib/`: `github.ts` (fetching, SHAs), `repo.ts`, `verified.ts` (Lean reports, bundled list),
  `status.ts` (labels), `examples.ts` (pinned examples and FLAWS), `lean/` (parse, scan, latex,
  glossary, paste-audit), `ai/` (providers, prepared explanations, bylines).
- `src/data/saved/*.json`: explanations written by Claude for whole repositories (Yuval Filmus's, the weekly Lean TCS
  sheets), shown without a key. Each entry carries a fingerprint of its declaration and disappears when the Lean changes.
  Build with `bench/saved-notes.mjs`, import the file in `src/lib/ai/saved.ts`. Exercises left as `sorry` get hints, never
  the solution.
- `src/lib/lean/table.ts`: dictionaries looked up by Lean names must be a `table` (or read with `own`), because plain
  objects also answer to `constructor`.
- `npm run demo` (after a build): keeps GitHub's answers in `.demo/` and uses them when GitHub fails.
- `src/data/prepared/*.json`: AI explanations prepared in advance for the built-in examples, keyed by
  `owner/repo@sha:path#decl`. They are tied to each example's pinned commit (`ref` in `examples.ts`);
  moving a pin means regenerating them.
- **Why, not only what** (theorem page): the proof outline classifies each tactic (`stepKind` in
  `src/lib/lean/outline.ts`) as a mathematical step, plumbing (folded as "technical steps, checked by
  Lean"), automation (tagged), or missing; a zoom shows the idea, the steps, or every step. The idea is an
  author's note if there is one, else the AI sketch, bylined. Authors' notes live in the repository at
  `.lean-lens/notes.json` (`src/lib/notes.ts`; format on `/report#notes-h`) and are always shown with their
  author: never write notes in a person's name. "Follow a small example" (`src/data/worked.ts`) walks one
  case through a proof; its words are bylined Claude and every number is a theorem in `public/Worked.lean`
  (CI checks the names). The file map tab opens with "The shape of this file": main results, key lemmas
  and supporting lemmas, sorted by rules (uses and amount of argument), not by meaning.
- `src/lib/lean/traps.ts` and `src/components/GuidedCheck.tsx`: "Compare with what you expected" on the
  theorem page, without AI: the statement's parts (rules), what it does not show, the usual traps
  (truncated subtraction, division by zero, `range`, casts, `<` vs `≤`, quantifier order, junk values), and
  Lean's vacuity findings; the reader marks each point and gets a summary. The AI meaning check remains
  below it for readers with a key.
- `src/lib/lean/hidden.ts`: hidden assumptions (`variable` blocks, instance arguments, local notation)
  found by Lean's own scoping rules. Explanations must account for all of them (the PFR measure ℙ was the
  example Ashvni caught). `src/lib/ai/revision.ts` versions saved explanations by prompt revision.
- **Study** at `/study` (`src/components/study/`, `src/lib/study/`, `supabase/study.sql`): each participant
  gets two sound and two flawed proofs drawn from a pool (`STUDY_ITEMS`, version `2026-12-v7`; every claim is true, so only the code gives a flaw away; retired items stay in the list for old responses), one of each
  per condition; each item names the Lean theorem that settles it (`key`) and, if flawed, the piece of code
  to highlight (`culprit`). Change the items or the Lean Lens condition only between rounds of sessions,
  and bump `STUDY_VERSION`; the results count only the current version. `/study?src=test` runs it and stores nothing. The results page shows 95% Wilson intervals and, for researchers, a paired sign
  test. Anyone may
  submit; full results only for accounts in `lean_lens_study_researchers`; a shuffled summary for any
  signed-in visitor. Researchers are added in the Supabase SQL editor by Google address; never commit
  email addresses to this public repository.
- `bench/benchmark.mjs`: text reading vs compiled report, shown on `/accuracy`.
- The README describes the features, the Lean CI and the study as of 2026-12-02 ("private notes" there are the notes on saved items in a reader's account, which exist).

## Design (the user cares a lot about this)

- Spacious and focused, never cramped. Medium rounded corners: not pills, not square.
- "Liquid glass": frosted surfaces over a soft colour field and graph paper. Buttons are bordered,
  light blue, shaded and tactile (`.btn-primary`, `.btn-secondary`, `.btn-line`), never bare text links
  styled as buttons. The home tour link is the exception: blue text.
- Keep the playful effects: pencil sketch, sparkles, marker, stamp, hand-drawn box, squiggle, doodles,
  graph paper. Don't reuse one effect in two places.
- Code never scrolls sideways; it wraps. Nothing overflows at 375 px wide. Check phone and desktop widths.
- All styling is in `src/app/globals.css` (large, with later blocks overriding earlier ones; search
  before adding).

## Working rules

- Commit or push only when asked. Pushing to `main` deploys to production.
- Don't delete files or database rows without explicit approval.
- Don't add things that won't be on the site.
- The site has no AI key of its own: only the reader's key, or the prepared explanations.
- Ido and Dor may work at the same time from different checkouts: pull before starting, keep changes to the
  files your task needs, and say which files you touched.
- The repository is public: never commit secrets, tokens or personal email addresses.
