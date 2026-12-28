# Lean Lens

Read a Lean 4 repository like a math paper. Paste a GitHub link and Lean Lens shows each theorem in mathematical language beside its Lean code, with a plain account of what Lean has checked and what it has not. It is built so a mathematician who does not know Lean can judge a formalization the way an expert would.

## What you can do

**Read**
- **Whole file, side by side.** The mathematics on the left, the full Lean file on the right. Each result's card sits level with its code; a line joins them, and pointing at either side highlights both. On a phone, each card sits above its code.
- **One theorem.** The statement in LaTeX beside the Lean, piece by piece (point at a hypothesis to find it in the code), then a proof sketch beside the proof.
- **Paper.** A whole file as a mathematics paper: definitions, then each result stated in LaTeX with its proof written out in words (induction cases, the facts each step uses, the lemmas cited), and a margin note wherever Lean's trust differs from what the text shows.
- **Map.** Which declarations in a file use which, coloured by status.
- **Copy LaTeX.** Any translated statement copies as a `theorem` (or `definition`) environment, ready for a paper.
- **Keyboard.** `⌘K` jumps to any file or theorem, `[` and `]` step through a file's results, `j` and `k` move between declarations while reading a file (the sidebar marks the one on screen), `?` lists every shortcut.
- **Names and symbols explain themselves.** Names link to their definitions (in the repository or a Mathlib search); about 90 tactics and symbols (`omega`, `have`, `↑`, `∑`…) show a plain-language meaning on hover.

**Judge**
- **Trust labels** from three sources, always marked: Lean itself (when the repository ships a report), the text (sorry, axioms, `native_decide`, also in the lemmas a proof uses), and AI (explanations only, never a label).
- **Compare with what you expected** (no AI): go through the statement point by point (its parts, the assumptions it does not show, the usual traps such as truncated subtraction or `range`) and get a summary of what differs.
- **Does it say what you mean?** Write the theorem as you would in a paper; the AI lists every difference from the Lean statement (types, quantifiers, missing hypotheses, junk values).
- **Why, not only what.** A proof zooms from its idea to its mathematical steps (technical ones folded, automation tagged) to every line; authors can explain their proofs in `.lean-lens/notes.json`, shown with their name; some examples can be followed on a small case, every number checked by Lean.
- **Ask about any line.** Click a line number to ask what it does.

**Find**
- **Find a lemma** from plain language (LeanSearch) or a Lean name or pattern (Loogle), each result with an informal statement and a link to read it with explanations. Names Mathlib generates with `@[to_additive]` open the declaration they come from. When LeanSearch is down, a question in words falls back to Loogle name matches, and says so.

**Keep** (with Google sign-in)
- Save repositories, files and theorems, with private notes.
- Share a theorem: a link with your note and the lines you mean.
- Watch a project and see what changed since you last looked (fewer sorries, new results).
- **Walk through a proof**: one step at a time beside its Lean, with the lines lit and a question box for the step on view.
- **Explained in advance**: Yuval Filmus's repositories and the weekly Lean TCS sheets come with explanations written by Claude; no key needed.
- **Demo without GitHub**: `npm run build`, `npm run demo` (port 3217), then `npm run demo:warm` once while online.
- Use free AI in one click (through your own free OpenRouter account), or paste a Claude, ChatGPT or Gemini key; the site recognises whose key it is.

## Where each fact comes from

| Source | What it gives | Shown as |
|---|---|---|
| **Lean** (a report built by `export/LeanLensExport.lean`) | the axioms each proof depends on, exactly as `#print axioms` gives them; hypotheses Lean proves contradictory and definitions it proves true for every input (kernel-checked); hypotheses a proof never uses | "Proved", "Uses sorry", "Uses an axiom", "Vacuous", "Always true", marked *Lean* |
| **The text** (Lean Lens reads files, never runs them) | `sorry`/`admit`/`axiom`/`native_decide` with comments and strings ignored, names followed through imports | grey labels, marked *text* |
| **AI** (Claude, ChatGPT, Gemini or a free model) | the idea in plain words, proof outlines, meaning checks, answers | always labelled with the model that wrote it; never changes a status |

A Lean report is used for a file only when its git blob SHA matches the file being viewed, so a stale report can never vouch for code it did not check.

## Run it

```bash
npm install
cp .env.example .env.local   # then fill it in, see below
npm run dev
```

The site has no AI key of its own: every AI answer uses the reader's own account. "Use free AI" connects their OpenRouter account (OAuth with PKCE, `src/app/api/ai/`), whose free models have a daily limit; or they paste a Claude, ChatGPT or Gemini key. Run `supabase/ai-keys.sql` once so the database accepts OpenRouter keys. Prompts are kept small: the statement, its parts and its notation come from rules, so the AI is asked only for what they cannot say. When a key is saved, Lean Lens sends each candidate model a one-line request (Flash first for Gemini, since free keys often have no quota for Pro) and keeps the first that answers; if that model later stops answering, it switches to another that does and tells the reader. Without a key everything works except the AI features, which say so and offer sign-in. Without Supabase settings, sign-in and saving are switched off.

| Variable | Needed | What it does |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | for accounts | the Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | for accounts | its publishable key (public by design) |
| `LEAN_LENS_KEY_SECRET` | for saved AI keys | 32 random bytes, base64 (`openssl rand -base64 32`). Encrypts users' keys. One value per Supabase project, shared by every deployment that uses it; changing it makes every saved key unreadable |
| `LEAN_LENS_PUBLISH_TOKEN` | for the shared library | lets the server add explanations of public code to `lean_lens_public_explanations`; the database keeps only its SHA-256 (`lean_lens_settings`) |
| `GITHUB_TOKEN` | recommended in production | any token with no scopes; raises GitHub's limit from 60 to 5,000 requests an hour |
| `LEAN_LENS_EFFORT` | no | `low`, `medium` (default) or `high`, for Claude Opus |

### Supabase

The tables are prefixed `lean_lens_` and every row is readable only by its owner (row-level security): `api_keys`, `saved`, `explanations`, `watches`, `shares`, plus the function `lean_lens_get_share`, which opens one share by id without allowing shares to be listed.

1. Enable the Google provider under Authentication → Sign In / Providers.
2. Under Authentication → URL Configuration, add every address the site runs on to the Redirect URLs, e.g. `http://localhost:3217/**` and `https://<your-app>.vercel.app/**`.

### Check the layout

```bash
npm run audit:layout -- http://localhost:3000   # or the live site's address
```

Opens every page in headless Chrome at 1280, 820 and 375px, with motion on, then opens the search palette,
the menu, the file drawer, code tooltips, the tour and the examples, and lists any text out of its box,
control out of its frame, text on top of text, or overlay in the wrong place (exit code 1 if there is one).
`--shots DIR` saves screenshots; `--pages home,theorem` limits it. The "Layout" workflow runs it on the live
site after every production deploy. It needs Node 22 and Chrome, nothing else.

## Deploy on Vercel

1. Import the repository on vercel.com (the framework is detected as Next.js).
2. Add the variables above under Settings → Environment Variables. Use the same `LEAN_LENS_KEY_SECRET` everywhere that shares the Supabase project (local and production here), or keys saved in one place cannot be read in the other.
3. Add the Vercel address to Supabase's Redirect URLs.

Explanations of public code made with any reader's key are also added to a shared library (first answer wins, written only by the server), so later readers of the same commit, including visitors with no key, see them at once. The home page's examples are pinned to commits so the library keeps matching them. Prompts are built from GitHub content at a pinned commit and cached with `"use cache: remote"`. Answers are saved to the reader's account, so they are not billed twice for the same answer.

## Add a Lean report to a repository

```bash
lake build
mkdir -p .lean-lens
lake env lean --run LeanLensExport.lean MyProject > .lean-lens/report.json
```

Commit `.lean-lens/report.json`. The script is in `export/` and is also served at `/LeanLensExport.lean`; `/report` has a GitHub workflow that rebuilds it on every push.

## Lean CI for the site's own Lean

Every Lean file the site serves (`public/*.lean`: the case studies, the misformalizations with Lean proofs of their flaws, the study's answer key, the worked examples) is compiled against Mathlib by `.github/workflows/lean.yml` through the Lake project in `lean/`, re-checked with `leanchecker`, and its verdicts compared with `lean/expected.json`. CI also checks that the code the site shows is exactly the code it compiles. `.github/workflows/lean-reports.yml` builds the home page's examples at their pinned commits and commits their reports to `src/data/verified/`.

## Hosting on Vercel's free plan

The free (Hobby) plan pauses the site when a monthly allowance runs out, most easily the 4 hours of server CPU time: each repository page is rendered on request. To save it:

- `robots.txt` keeps crawlers out of repository pages, except the front pages of the examples; link previews still work.
- Link preview images are kept by the CDN instead of being drawn on every request.
- `vercel.json` runs `scripts/skip-build.sh`: only `main` is built, and only when something the site serves changed. Put `[preview]` in a commit message to build another branch.
- The Layout workflow checks a build of its own, not the live site.

## The faculty study (`/study`)

A 12-minute study for mathematicians: four short Lean proofs, two sound and two flawed, drawn at random from a pool of nine, and for each the question "does this code prove the claim, exactly as stated?". Every answer is settled by Lean: the sound proofs are compiled, and each flawed one comes with a theorem proving its flaw. After each answer the flawed line is highlighted. Every participant reads two proofs as plain code and two with Lean Lens; which half gets which is assigned at random, so both conditions are compared on every proof. Before and after, a few questions on their role, their familiarity with Lean and how much they trust a Lean proof. Nothing identifying is asked, and nothing is kept unless they finish.

- The proofs and the questions are in `src/lib/study/items.ts`. The flawed proofs are case studies from `public/CaseStudies.lean`; the sound ones are in `public/Study.lean` (check them with `lake env lean Study.lean`).
- Answers are stored through database functions; run `supabase/study.sql` in the Supabase SQL editor, then add the researchers' accounts to `lean_lens_study_researchers` as its header explains (never commit addresses here). Rerun it after pulling a change to the file. Each finished response is also kept in the browser it was given in, so an in-person session loses nothing if the server cannot store it.
- Send out `/study?src=<tag>` (for example `/study?src=faculty-jan`): the tag tells sessions apart in the results. `/study?src=test` runs the whole study and stores nothing, for trying it first.
- The results count only the current round (`STUDY_VERSION`); researchers can include the earlier pilot responses with a checkbox. Answers that could not be sent stay in the participant's browser and are sent again on their next visit.
- `/study/results` shows researchers the comparison, the answers by proof, what helped and the open answers, and exports CSV (one row per judged proof) or JSON. Any other signed-in visitor sees a summary with no individual response.

## Layout

```
src/lib/github.ts         read-only GitHub access, pinned to a commit
src/lib/lean/             comment/string masking, declaration parser, tokenizer, glossary
src/lib/repo.ts           loads a file and its in-repo imports; resolves names
src/lib/links.ts          names in code → definitions or a library search
src/lib/verified.ts       Lean reports and the blob-SHA match
src/lib/explain.ts        prompts for every AI feature
src/lib/ai/               providers (Claude, ChatGPT, Gemini, OpenRouter), credentials, the shared route path
src/lib/search.ts         LeanSearch and Loogle
src/lib/crypto.ts         AES-256-GCM for users' keys
src/lib/supabase/         clients for the browser and the server
src/app/actions.ts        server actions: keys, saving, notes, watching, sharing
src/components/           the screens (FileReader, DeclReader, DepMap, KeyManager…)
src/lib/study/            the study at /study: proofs, questions, storage, summary numbers
export/                   the Lean export script and the #audit command
lean/                     Lake project and checks for the Lean CI
public/*.lean             the Lean files the site serves, compiled by CI
```

## Known limits

- Text checks cannot see inside dependencies (Mathlib, CSLib); only a Lean report covers those.
- Names are resolved by spelling, not by Lean's elaborator, so a link or "Read these first" can miss a definition reached through notation or type classes.
- AI answers are explanations, not proofs; the meaning check is a careful second reading, and Lean is the final word.
- Watching shows changes when you open your account; there are no emails. Repositories with more than 300 Lean files are summarised by file count only.
- Files over 1.5 MB are skipped.
