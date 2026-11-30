import "server-only";
import { cacheLife } from "next/cache";
import { AiError, type Prompt } from "./ai/providers";
import { PROMPT_REVISION } from "./ai/revision";
import { analyzeDecl, loadFileContext, loadRepo, notationsInScope, variablesInScope, type FileContext } from "./repo";
import type { Decl } from "./lean/parse";

/**
 * Prompts for every AI feature. Everything here is explanation for a human reader;
 * nothing here is ever shown as a check. Trust facts come from parse.ts (text) and verified.ts (Lean).
 */

const READER_RULES = `Rules:
- Describe what the Lean code says, not what the author probably meant. If they differ, say so.
- Never claim that something is proved. Whether a proof is complete is checked elsewhere; you only explain.
- Every "lean" field must be copied character for character from the source you were given, or be an empty string.
- Write math in LaTeX between $...$ (inline) or $$...$$ (display). Standard notation: $\\mathbb{N}$, $\\forall$, $\\to$, set-builder notation. No Markdown headings.
- Inside math, escape LaTeX's special characters when you mean them literally: \\# for #, \\% for %, \\& for &, \\_ for _ outside subscripts. Write Lean operators in words or standard notation (e.g. the Rusza distance $d[X ; Y]$), not raw Lean syntax like #.
- Know the usual traps: truncated subtraction on ℕ (a - b = 0 when a < b), division by zero being 0, coercions (↑) between ℕ, ℤ, ℝ, hypotheses that can never hold or make a statement trivial, missing hypotheses a paper would state, definitions that differ from textbook ones, variables that become implicit arguments through \`variable\`, uses of sorry or axioms.
- A statement must account for every hypothesis, wherever it comes from: explicit binders, \`variable\` lines, and instance arguments in square brackets. Instances are hypotheses too: [Finite G], [Fintype α], [IsProbabilityMeasure ℙ], [Module (ZMod 2) G], [Fact p.Prime] all restrict the statement and must appear in it.
- Say which structure a notation depends on. In particular ℙ (\`volume\`) is the measure given by the \`MeasureSpace\` instance on the sample space; it is a probability measure only if an instance such as [IsProbabilityMeasure ℙ] says so. Notions such as uniformity, independence, entropy, expectation and almost-sure are relative to a measure, often an implicit one; name it. State measurability hypotheses.
- Local notation or macros (e.g. a \`macro_rules\` that turns \`^\` into real powers) change what the symbols mean; account for them.
- If a definition you need was not given to you, say what you assume it means and lower your confidence.
- Be concise.`;

const EXPLAIN_SYSTEM = `You help mathematicians read Lean 4 formalizations. You are given one declaration from a GitHub repository, with the definitions it depends on and the variables in scope.

Say, in the language of a mathematics paper, exactly what the Lean declaration states, and where a mathematician could be misled.

${READER_RULES}`;

const FILE_SYSTEM = `You help mathematicians read Lean 4 formalizations. You are given a whole Lean file. For each declaration listed, state in the language of a mathematics paper what it says, in one or two sentences, so a reader can follow the file next to its code.

${READER_RULES}`;

const CHECK_SYSTEM = `You help mathematicians check that a Lean 4 statement says what they intend. You are given the Lean declaration (with the definitions it uses) and the theorem the reader intends, written informally.

Compare them precisely, as a careful referee would. Report every difference that changes the mathematical meaning: types (ℕ vs ℤ vs ℝ), quantifier order, missing or extra hypotheses, strict vs non-strict inequalities, off-by-one ranges, junk values (division by zero, truncated subtraction), definitions that differ from the standard ones, and statements that are vacuous or trivially true. Differences in naming or notation that do not change the meaning are not differences.

${READER_RULES}`;

const ASK_SYSTEM = `You help a mathematician who does not know Lean read a Lean 4 declaration. Answer their question about it directly, in the language of mathematics, and explain any Lean syntax or tactic they ask about. When they quote a line, explain that line in context: what the goal is before it, what it does, and what remains after it, as best you can tell without running Lean (say so when you are unsure).

${READER_RULES}`;

const MAX_CONTEXT_CHARS = 24_000;

function contextFor(ctx: FileContext, decl: Decl): string {
  const analysis = analyzeDecl(ctx, decl);
  const sources = new Map<string, string>();
  for (const f of [ctx.parsed, ...ctx.imported.map((i) => i.parsed)]) for (const d of f.decls) sources.set(d.fullName, d.source);
  let context = "";
  for (const r of analysis.readFirst) {
    const src = sources.get(r.decl.fullName);
    if (!src) continue;
    const block = `-- ${r.decl.fullName} (${r.decl.path}, line ${r.decl.line})\n${src.trim()}\n\n`;
    if (context.length + block.length > MAX_CONTEXT_CHARS) break;
    context += block;
  }
  const vars = variablesInScope(ctx.parsed, decl);
  const notations = notationsInScope(ctx.parsed, decl);
  return [
    ctx.parsed.moduleDoc ? `Module documentation:\n${ctx.parsed.moduleDoc.slice(0, 2000)}` : "",
    vars.length ? `Variables in scope (they become arguments of the declaration):\n${vars.join("\n")}` : "Variables in scope: none.",
    notations.length ? `Notation and macros declared earlier in this file (they change what symbols in the declaration mean):\n${notations.join("\n")}` : "",
    ctx.parsed.opens.length ? `Open namespaces: ${ctx.parsed.opens.join(", ")}` : "",
    context ? `Definitions from this repository that it uses:\n${context}` : "It uses no definitions from this repository.",
    analysis.outside.length ? `Names from dependencies (not shown): ${analysis.outside.join(", ")}` : "",
    `The declaration (${decl.kind} ${decl.fullName}, lines ${decl.startLine}–${decl.endLine}):`,
    decl.doc ? `/-- ${decl.doc} -/` : "",
    decl.source.trim(),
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
  const { snapshot, ctx, decl } = await loadDecl(owner, repo, sha, path, declName);
  return {
    system: EXPLAIN_SYSTEM,
    user: `Repository: ${snapshot.info.owner}/${snapshot.info.repo}, file ${path}, commit ${sha.slice(0, 7)}.\n\n${contextFor(ctx, decl)}`,
  };
}

// Kept small on purpose: a whole-file explanation is the largest request a reader's key makes.
const FILE_MAX_DECLS = 60;
const FILE_MAX_CHARS = 32_000;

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
  const names = ctx.parsed.decls.slice(0, FILE_MAX_DECLS).map((d) => `- ${d.fullName} (${d.kind}, line ${d.startLine})`);
  return {
    system: FILE_SYSTEM,
    maxTokens: 10000,
    user: [
      `Repository: ${snapshot.info.owner}/${snapshot.info.repo}, file ${path}, commit ${sha.slice(0, 7)}.`,
      `Declarations to explain, in order:\n${names.join("\n")}`,
      `The file:\n${ctx.text.slice(0, FILE_MAX_CHARS)}`,
    ].join("\n\n"),
  };
}

export async function checkPrompt(owner: string, repo: string, sha: string, path: string, declName: string, intended: string): Promise<Prompt> {
  const { ctx, decl } = await loadDecl(owner, repo, sha, path, declName);
  return {
    system: CHECK_SYSTEM,
    user: `${contextFor(ctx, decl)}\n\nThe theorem the reader intends (informal):\n"""\n${intended.slice(0, 4000)}\n"""`,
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
    .slice(-6)
    .map((h) => `Reader: ${h.q.slice(0, 2000)}\nYou: ${h.a.slice(0, 3000)}`)
    .join("\n\n");
  return {
    system: ASK_SYSTEM,
    maxTokens: 8000,
    user: `${contextFor(ctx, decl)}\n\n${past ? `Conversation so far:\n${past}\n\n` : ""}The reader asks:\n"""\n${question.slice(0, 4000)}\n"""`,
  };
}
