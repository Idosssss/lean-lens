# Lean Lens

Read a Lean 4 repository like a math paper. Paste a GitHub link, pick a file, pick a theorem:

- **Statement**: the theorem in mathematical language (LaTeX) beside the Lean code. Point at a hypothesis and the matching Lean is highlighted.
- **Proof**: a short proof sketch beside the Lean proof, step by step.
- **Trust**: what is actually known. It covers `sorry` and `admit` (also in the lemmas a proof uses), axioms, `native_decide`, `variable`s that silently add arguments, and files that probably do not compile.
- **Read these first**: the definitions the statement depends on, followed through the repository.

## Where each fact comes from

| Source | What it gives | Shown as |
|---|---|---|
| **Lean** (a report built by `export/LeanLensExport.lean`) | the axioms each proof depends on, exactly as `#print axioms` gives them | "Proved", "Uses sorry", "Uses an axiom", marked *Lean* |
| **The text** (Lean Lens reads files, never runs them) | `sorry`/`admit`/`axiom`/`native_decide` with comments and strings ignored, names followed through imports | grey labels, marked *text* |
| **Claude** | the informal statement, proof sketch, notation and possible misreadings | always labelled as written by Claude; never changes a status |

A Lean report is used for a file only when its git blob SHA matches the file being viewed, so a stale report can never vouch for code it did not check.

## Run it

```bash
npm install
cp .env.example .env.local   # then add your ANTHROPIC_API_KEY
npm run dev
```

Without `ANTHROPIC_API_KEY` everything works except the Claude explanations, which say they are switched off.

| Variable | Needed | What it does |
|---|---|---|
| `ANTHROPIC_API_KEY` | for explanations | Claude API key |
| `GITHUB_TOKEN` | recommended in production | any token with no scopes; raises GitHub's limit from 60 to 5,000 requests an hour |
| `LEAN_LENS_EFFORT` | no | `low`, `medium` (default) or `high` |
| `LEAN_LENS_EXPLAIN_PER_HOUR` | no | per-IP limit on new explanations (default 40) |

## Deploy on Vercel

1. Push this folder to a GitHub repository.
2. Import it on vercel.com (the framework is detected as Next.js).
3. Add `ANTHROPIC_API_KEY` and `GITHUB_TOKEN` under Settings → Environment Variables.

Explanations are cached per commit with `"use cache: remote"` and at the CDN, so each declaration is explained once and then served to every reader.

## Add a Lean report to a repository

```bash
lake build
mkdir -p .lean-lens
lake env lean --run LeanLensExport.lean MyProject > .lean-lens/report.json
```

Commit `.lean-lens/report.json`. The script is in `export/` and is also served at `/LeanLensExport.lean`.

## Layout

```
src/lib/github.ts       read-only GitHub access, pinned to a commit
src/lib/lean/scan.ts    blanks out comments and strings, keeping offsets
src/lib/lean/parse.ts   declarations, statement/proof split, text checks
src/lib/repo.ts         loads a file and its in-repo imports; resolves names
src/lib/verified.ts     Lean reports and the blob-SHA match
src/lib/explain.ts      the Claude call (structured output, cached per commit)
src/components/         the screens
export/                 the Lean export script
```

## Known limits

- Text checks cannot see inside dependencies (Mathlib, CSLib); only a Lean report covers those.
- Names are resolved by spelling, not by Lean's elaborator, so "Read these first" can miss a definition reached through notation or type classes.
- Files over 1.5 MB are skipped.
