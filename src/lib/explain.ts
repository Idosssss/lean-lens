import "server-only";
import { cacheLife } from "next/cache";
import { AiError, type Prompt } from "./ai/providers";
import { PROMPT_REVISION } from "./ai/revision";
import { analyzeDecl, loadFileContext, loadRepo, notationsInScope, variablesInScope, type FileContext } from "./repo";
import type { Decl } from "./lean/parse";
import { exactStatement, lookupIn } from "./lean/exact";
import { firstSentence } from "./status";
import { proofBatches } from "./lean/paper";
import { hasSaved, savedDecl, savedFile } from "./ai/saved";

/**
 * Prompts for every AI feature. Everything here is explanation for a human reader;
 * nothing here is ever shown as a check. Trust facts come from parse.ts (text) and verified.ts (Lean).
 */

const READER_RULES = `Rules:
- Say what the Lean code says, not what its author probably meant; if they differ, say so.
- Never say that something is proved: you explain, Lean checks.
- Every "lean" field is copied character for character from the source given, or is "".
- Math in LaTeX between $...$, in standard notation, never raw Lean syntax. No headings. Escape a literal #, %, & or _.
- Every hypothesis counts, also those from \`variable\` lines and [instances].
- Know the traps: a - b = 0 on ℕ when a < b, x / 0 = 0, coercions ↑, hypotheses that never hold, definitions unlike the textbook ones, local notation.
- If a definition you need is not shown, say what you assume.
- Short, plain sentences a mathematician can read once.`;

const EXPLAIN_SYSTEM = `You help mathematicians read Lean 4. The page already shows the exact statement you are given; do not restate it. Add only what it cannot say: the idea in plain words, the outline of the proof, and real traps.

${READER_RULES}`;

const FILE_SYSTEM = `You help mathematicians read Lean 4. You are given the statements of a file, without proofs. The page already shows each one exactly; for each, say in at most 20 words what it tells the reader and why it is there.

${READER_RULES}`;

const PROOFS_SYSTEM = `You write out the proofs of a Lean 4 file the way a good textbook would, for a mathematician who does not know Lean. The page already shows each exact statement above your text and the Lean code below it.

For each declaration marked EXPLAIN:
- plainReading: what it says and why it is needed. For a definition, what it captures, with a tiny example if that helps.
- proofSketch: the real argument, in order, so that the reader could redo the proof without reading Lean. Each step says what is shown and why. Say what a cited lemma states; never name a tactic, never write "by simplification" or "the rest is routine".
- Where Lean's automation hides the reason, work it out, and begin that sentence with "One way to see it:".
- An easy result gets one or two steps. Do not pad.

${READER_RULES}`;

const CHECK_SYSTEM = `You compare a Lean 4 statement with the theorem a mathematician intends, as a careful referee would. Report only differences that change the mathematical meaning: types (ℕ, ℤ, ℝ), quantifier order, missing or extra hypotheses, < against ≤, off-by-one ranges, junk values, unusual definitions, vacuous statements. Naming and notation are not differences. One or two sentences for each.

${READER_RULES}`;

const ASK_SYSTEM = `You answer a mathematician who does not know Lean. The first sentence answers the question. Then only what is needed to see why: at most four short bullets or two short paragraphs, under 150 words, unless they ask for more. Give a small concrete example when it makes the point faster. For a quoted line of a proof, say what is to be shown before it, what it does, and what remains; say so when you are unsure, since you cannot run Lean.

${READER_RULES}`;

const MAX_CONTEXT_CHARS = 9_000;
const MAX_PROOF_CHARS = 5_000;

/** A long proof keeps its opening, its end, and the lines around the one asked about. */
function trimmedSource(decl: Decl, aroundLine?: number): string {
  const body = decl.source.slice(decl.bodyOffset);
  if (body.length <= MAX_PROOF_CHARS) return decl.source.trim();
  const lines = decl.source.split("\n");
  const at = aroundLine ? aroundLine - decl.startLine : -1;
  const keep = new Set<number>();
  let room = MAX_PROOF_CHARS;
  const take = (i: number) => {
    if (i < 0 || i >= lines.length || keep.has(i) || room < lines[i].length) return;
    keep.add(i);
    room -= lines[i].length + 1;
  };
  const head = decl.source.slice(0, decl.bodyOffset).split("\n").length;
  for (let i = 0; i < head; i++) keep.add(i);
  if (at >= 0) for (let d = 0; d <= 25; d++) [at - d, at + d].forEach(take);
  for (let i = lines.length - 1; i > lines.length - 12; i--) take(i);
  for (let i = head; i < lines.length && room > 80; i++) take(i);
  const out: string[] = [];
  let gap = false;
  lines.forEach((l, i) => {
    if (keep.has(i)) out.push(l);
    else if (!gap) out.push("  -- … (lines left out)");
    gap = !keep.has(i);
  });
  return out.join("\n").trim();
}

const withoutLinks = (t: string) => t.replace(/⟦([^|⟧]*)\|[^⟧]*⟧/g, "$1");

function contextFor(ctx: FileContext, decl: Decl, opts: { proof: boolean; aroundLine?: number }): string {
  const analysis = analyzeDecl(ctx, decl);
  const all = [ctx.parsed, ...ctx.imported.map((i) => i.parsed)].flatMap((f) => f.decls);
  const sources = new Map(all.map((d) => [d.fullName, d]));
  let context = "";
  for (const r of analysis.readFirst) {
    const src = sources.get(r.decl.fullName);
    if (!src) continue;
    const block = `-- ${r.decl.fullName}\n${src.source.trim()}\n\n`;
    // One long definition must not push out the shorter ones after it.
    if (context.length + block.length <= MAX_CONTEXT_CHARS) context += block;
  }
  const vars = variablesInScope(ctx.parsed, decl);
  const notations = notationsInScope(ctx.parsed, decl);
  const exact = exactStatement(decl, vars, lookupIn(all))?.text;
  return [
    vars.length ? `Variables in scope (arguments of the declaration):\n${vars.join("\n")}` : "",
    notations.length ? `Local notation:\n${notations.join("\n")}` : "",
    context ? `Definitions it uses:\n${context.trim()}` : "",
    decl.doc ? `The author's comment: ${decl.doc.slice(0, 800)}` : "",
    exact && exact.length < 3000 ? `The statement as the page shows it (made by rules):\n${withoutLinks(exact)}` : "",
    `The declaration (${decl.kind} ${decl.fullName}, from line ${decl.startLine}):\n${opts.proof ? trimmedSource(decl, opts.aroundLine) : decl.source.slice(0, decl.bodyOffset).trim()}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

async function loadDecl(owner: string, repo: string, sha: string, path: string, declName: string) {
  const snapshot = await loadRepo(owner, repo, sha);
  const ctx = await loadFileContext(snapshot, path);
  if (!ctx) throw new AiError("That file is not in the repository at this commit.", 404);
  const decl = ctx.parsed.decls.find((d) => d.fullName === declName);
  if (!decl) throw new AiError("That declaration is not in the file.", 404);
  return { snapshot, ctx, decl };
}

/**
 * The prompt depends only on GitHub content at a pinned commit and on the prompt revision (part of
 * the cache key), so it is cached for good.
 */
export function declPrompt(owner: string, repo: string, sha: string, path: string, declName: string): Promise<Prompt> {
  return declPromptAt(owner, repo, sha, path, declName, PROMPT_REVISION);
}

async function declPromptAt(owner: string, repo: string, sha: string, path: string, declName: string, revision: string): Promise<Prompt> {
  "use cache: remote";
  cacheLife("max");
  void revision; // only part of the cache key
  const { ctx, decl } = await loadDecl(owner, repo, sha, path, declName);
  return {
    system: EXPLAIN_SYSTEM,
    user: contextFor(ctx, decl, { proof: true }),
  };
}

// Kept small on purpose: a whole-file explanation is the largest request a reader's key makes.
const FILE_MAX_DECLS = 60;
const FILE_MAX_CHARS = 14_000;

export function filePrompt(owner: string, repo: string, sha: string, path: string): Promise<Prompt> {
  return filePromptAt(owner, repo, sha, path, PROMPT_REVISION);
}

async function filePromptAt(owner: string, repo: string, sha: string, path: string, revision: string): Promise<Prompt> {
  "use cache: remote";
  cacheLife("max");
  void revision; // only part of the cache key
  const snapshot = await loadRepo(owner, repo, sha);
  const ctx = await loadFileContext(snapshot, path);
  if (!ctx) throw new AiError("That file is not in the repository at this commit.", 404);
  const lookup = lookupIn([ctx.parsed, ...ctx.imported.map((i) => i.parsed)].flatMap((f) => f.decls));
  // Statements only, already in mathematics: shorter than the Lean, and the proofs would cost the most and add nothing here.
  const items: string[] = [];
  let room = FILE_MAX_CHARS;
  for (const d of ctx.parsed.decls.slice(0, FILE_MAX_DECLS)) {
    const exact = exactStatement(d, [], lookup)?.text;
    const said = exact ? withoutLinks(exact).replace(/\n/g, " ") : d.signature.replace(/\s+/g, " ").trim();
    const item = `- ${d.fullName} (${d.kind}): ${said.slice(0, 700)}${d.doc ? ` [author: ${firstSentence(d.doc, 160)}]` : ""}`;
    if (item.length > room) break;
    room -= item.length;
    items.push(item);
  }
  return {
    system: FILE_SYSTEM,
    maxTokens: 6000,
    user: [`File ${path}.`, ctx.parsed.moduleDoc ? `Its introduction: ${ctx.parsed.moduleDoc.slice(0, 1200)}` : "", items.join("\n")].filter(Boolean).join("\n\n"),
  };
}

/** The declarations the Paper view shows, without those explained in advance. */
export function toExplain(owner: string, repo: string, path: string, decls: Decl[]): Decl[] {
  return paperDecls(decls).filter((d) => !savedDecl(owner, repo, path, d));
}

/** Examples are left out of long files. */
export const paperDecls = (decls: Decl[]) => decls.filter((d) => d.kind !== "example" || decls.length < 30);

const PROOFS_BACKGROUND_CHARS = 5_000;

/** One group of the file's proofs, named by its first declaration. */
export function proofsPrompt(owner: string, repo: string, sha: string, path: string, first: string): Promise<Prompt> {
  return proofsPromptAt(owner, repo, sha, path, first, PROMPT_REVISION);
}

async function proofsPromptAt(owner: string, repo: string, sha: string, path: string, first: string, revision: string): Promise<Prompt> {
  "use cache: remote";
  cacheLife("max");
  void revision; // only part of the cache key
  const { ctx } = await loadDecl(owner, repo, sha, path, first);
  const batch = proofBatches(toExplain(owner, repo, path, ctx.parsed.decls)).find((b) => b[0].fullName === first);
  if (!batch) throw new AiError("That group of results is not in the file.", 404);
  const all = [...ctx.parsed.decls, ...ctx.imported.flatMap((i) => i.parsed.decls)];
  const lookup = lookupIn(all);
  const inBatch = new Set(batch.map((d) => d.fullName));

  // What these proofs mention: definitions with their code, lemmas by what they state.
  const used = new Set(batch.flatMap((d) => [...d.signatureTokens, ...d.bodyTokens]));
  const background: string[] = [];
  let room = PROOFS_BACKGROUND_CHARS;
  for (const d of all) {
    const short = d.fullName.split(".").pop()!;
    if (inBatch.has(d.fullName) || !(used.has(d.name) || used.has(d.fullName) || used.has(short))) continue;
    const isProp = d.kind === "theorem" || d.kind === "lemma";
    const exact = isProp ? exactStatement(d, [], lookup)?.text : null;
    const item = `- ${d.fullName}: ${exact ? withoutLinks(exact).replace(/\n/g, " ") : (isProp ? d.signature : d.source).replace(/\s+/g, " ").trim()}`.slice(0, 700);
    if (item.length > room) continue;
    room -= item.length;
    background.push(item);
  }
  const vars = variablesInScope(ctx.parsed, batch[0]);
  const items = batch.map((d) => {
    const exact = exactStatement(d, variablesInScope(ctx.parsed, d), lookup)?.text;
    return [
      `EXPLAIN ${d.fullName} (${d.kind})`,
      d.doc ? `The author's comment: ${d.doc.slice(0, 800)}` : "",
      exact && exact.length < 2000 ? `As the page states it: ${withoutLinks(exact).replace(/\n/g, " ")}` : "",
      trimmedSource(d),
    ]
      .filter(Boolean)
      .join("\n");
  });
  return {
    system: PROOFS_SYSTEM,
    maxTokens: 8000,
    user: [
      `File ${path} of ${owner}/${repo}.`,
      ctx.parsed.moduleDoc ? `Its introduction: ${ctx.parsed.moduleDoc.slice(0, 1200)}` : "",
      vars.length ? `Variables in scope:\n${vars.join("\n")}` : "",
      background.length ? `What the proofs mention:\n${background.join("\n")}` : "",
      ...items,
    ]
      .filter(Boolean)
      .join("\n\n"),
  };
}

/** The saved explanations, when this file or declaration has them. */
export async function savedForDecl(owner: string, repo: string, sha: string, path: string, declName: string) {
  if (!hasSaved(owner, repo, path)) return null;
  const { decl } = await loadDecl(owner, repo, sha, path, declName);
  return savedDecl(owner, repo, path, decl);
}

export async function savedForFile(owner: string, repo: string, sha: string, path: string) {
  if (!hasSaved(owner, repo, path)) return null;
  const ctx = await loadFileContext(await loadRepo(owner, repo, sha), path);
  return ctx ? savedFile(owner, repo, path, ctx.parsed.decls) : null;
}

export async function checkPrompt(owner: string, repo: string, sha: string, path: string, declName: string, intended: string): Promise<Prompt> {
  const { ctx, decl } = await loadDecl(owner, repo, sha, path, declName);
  return {
    system: CHECK_SYSTEM,
    maxTokens: 3000,
    user: `${contextFor(ctx, decl, { proof: false })}\n\nThe theorem the reader intends (informal):\n"""\n${intended.slice(0, 4000)}\n"""`,
  };
}

export async function askPrompt(
  owner: string,
  repo: string,
  sha: string,
  path: string,
  declName: string,
  question: string,
  history: { q: string; a: string }[],
): Promise<Prompt> {
  const { ctx, decl } = await loadDecl(owner, repo, sha, path, declName);
  const past = history
    .slice(-3)
    .map((h) => `Reader: ${h.q.slice(0, 500)}\nYou: ${h.a.slice(0, 1200)}`)
    .join("\n\n");
  return {
    system: ASK_SYSTEM,
    maxTokens: 3000,
    user: `${contextFor(ctx, decl, { proof: true, aroundLine: Number(/^Line (\d+)/.exec(question)?.[1]) || undefined })}\n\n${past ? `Conversation so far:\n${past}\n\n` : ""}The reader asks:\n"""\n${question.slice(0, 4000)}\n"""`,
  };
}
