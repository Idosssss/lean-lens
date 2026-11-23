import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { cacheLife } from "next/cache";
import { z } from "zod";
import { analyzeDecl, loadFileContext, loadRepo, variablesInScope } from "./repo";

/**
 * The AI half of Lean Lens. Everything here is an explanation for a human reader;
 * nothing here is ever shown as a check. Trust facts come from parse.ts (text) and
 * verified.ts (Lean).
 */

export const ExplanationSchema = z.object({
  headline: z.string().describe("The result's name in words, at most 8 words, sentence case, no LaTeX."),
  statement: z
    .string()
    .describe(
      "The statement as it would appear in a paper, one to three sentences. Inline math in $...$, display math in $$...$$. For a definition, define the object.",
    ),
  plainReading: z.string().describe("One or two sentences in plain English for a reader who skims. No LaTeX."),
  parts: z
    .array(
      z.object({
        role: z.enum(["variable", "hypothesis", "conclusion", "field", "constructor", "value"]),
        lean: z.string().describe("An exact, contiguous substring copied from the Lean source given, at most one line."),
        math: z.string().describe("What that piece says, in mathematical language; LaTeX in $...$."),
      }),
    )
    .describe("The statement taken apart: every binder that matters, every hypothesis, then the conclusion."),
  proofSketch: z
    .array(
      z.object({
        step: z.string().describe("One step of the argument in mathematical language; LaTeX in $...$."),
        lean: z.string().describe("An exact substring of the proof that carries out this step, or an empty string."),
      }),
    )
    .describe("The proof as a mathematician would summarise it. Empty when there is no proof, or the proof is sorry."),
  notation: z
    .array(z.object({ lean: z.string(), meaning: z.string() }))
    .describe("Lean notation or library names in the statement a mathematician may not know, e.g. ↑, Finset.sum, Set.Finite."),
  warnings: z
    .array(
      z.object({
        severity: z.enum(["note", "caution", "serious"]),
        topic: z.enum([
          "natural_subtraction",
          "division_by_zero",
          "coercion",
          "vacuous_hypothesis",
          "missing_hypothesis",
          "unusual_definition",
          "sorry_or_axiom",
          "implicit_variables",
          "other",
        ]),
        message: z.string().describe("What a mathematician could misread, and why, in one or two sentences."),
        lean: z.string().describe("The exact substring the warning is about, or an empty string."),
      }),
    )
    .describe("Places where the Lean statement may not say what a mathematician expects. Empty if there are none."),
  confidence: z.enum(["high", "medium", "low"]).describe("How sure you are that the reading is right, given the context you saw."),
});

export type Explanation = z.infer<typeof ExplanationSchema>;

const SYSTEM = `You help mathematicians read Lean 4 formalizations. You are given one declaration from a GitHub repository, with the definitions it depends on and the variables in scope.

Your job is to say, in the language of a mathematics paper, exactly what the Lean declaration states, and where a mathematician could be misled.

Rules:
- Describe what the Lean code says, not what the author probably meant. If they differ, say so in a warning.
- Never claim that something is proved. Whether a proof is complete is checked elsewhere; you only explain.
- Every "lean" field must be copied character for character from the source you were given, or be an empty string.
- Write math in LaTeX between $...$ (inline) or $$...$$ (display). Use standard notation: $\\mathbb{N}$, $\\forall$, $\\to$, set-builder notation, and so on. No Markdown.
- Look for the usual traps and report them as warnings: truncated subtraction on ℕ (a - b = 0 when a < b), division by zero being 0, coercions (↑) between ℕ, ℤ, ℝ, hypotheses that can never hold or make the statement trivial, missing hypotheses a paper would state, definitions that differ from the textbook ones, variables that become implicit arguments through \`variable\`, and uses of sorry or axioms.
- If a definition the statement depends on was not given to you, say what you assume it means and lower your confidence.
- Be concise. A mathematician should be able to read the whole answer in a minute.`;

const MAX_CONTEXT_CHARS = 24_000;

/**
 * Errors cross the cache boundary as plain Errors (their class is lost), so the HTTP status
 * travels inside the message: `LL:<status>:<message>`. `explainErrorOf` reads it back.
 */
export class ExplainError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(`LL:${status}:${message}`);
  }
}

export function explainErrorOf(e: unknown): { status: number; message: string } | null {
  const m = e instanceof Error ? /^LL:(\d{3}):([\s\S]*)$/.exec(e.message) : null;
  return m ? { status: Number(m[1]), message: m[2] } : null;
}

export function aiConfigured(): boolean {
  return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

/**
 * Explain one declaration at a pinned commit. Cached remotely for good: the same commit,
 * file and declaration always get the same answer, and only the first reader pays for it.
 */
export async function explainDeclaration(owner: string, repo: string, sha: string, path: string, declName: string): Promise<Explanation> {
  "use cache: remote";
  cacheLife("max");

  const snapshot = await loadRepo(owner, repo, sha);
  const ctx = await loadFileContext(snapshot, path);
  if (!ctx) throw new ExplainError("That file is not in the repository at this commit.", 404);
  const decl = ctx.parsed.decls.find((d) => d.fullName === declName);
  if (!decl) throw new ExplainError("That declaration is not in the file.", 404);

  const analysis = analyzeDecl(ctx, decl);
  const vars = variablesInScope(ctx.parsed, decl);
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

  const user = [
    `Repository: ${snapshot.info.owner}/${snapshot.info.repo}, file ${path}, commit ${sha.slice(0, 7)}.`,
    ctx.parsed.moduleDoc ? `Module documentation:\n${ctx.parsed.moduleDoc.slice(0, 2000)}` : "",
    vars.length ? `Variables in scope (they become arguments of the declaration):\n${vars.join("\n")}` : "Variables in scope: none.",
    ctx.parsed.opens.length ? `Open namespaces: ${ctx.parsed.opens.join(", ")}` : "",
    context ? `Definitions from this repository that the statement uses:\n${context}` : "No definitions from this repository are used by the statement.",
    analysis.outside.length ? `Names from dependencies (not shown): ${analysis.outside.join(", ")}` : "",
    `The declaration to explain (${decl.kind} ${decl.fullName}, line ${decl.startLine}):`,
    decl.doc ? `/-- ${decl.doc} -/` : "",
    decl.source.trim(),
  ]
    .filter(Boolean)
    .join("\n\n");

  if (!aiConfigured()) {
    throw new ExplainError("AI explanations are switched off: the server has no ANTHROPIC_API_KEY.", 503);
  }

  const client = new Anthropic();
  try {
    const response = await client.beta.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: {
        effort: (process.env.LEAN_LENS_EFFORT as "low" | "medium" | "high" | undefined) ?? "medium",
        format: betaZodOutputFormat(ExplanationSchema),
      },
      system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: user }],
    });
    if (response.stop_reason === "refusal") throw new ExplainError("The model declined to explain this declaration.", 502);
    if (response.stop_reason === "max_tokens") throw new ExplainError("The explanation was cut off; try again.", 502);
    const parsed = response.parsed_output;
    if (!parsed) throw new ExplainError("The explanation came back in an unexpected shape.", 502);
    return parsed;
  } catch (e) {
    if (e instanceof ExplainError) throw e;
    if (e instanceof Anthropic.AuthenticationError) throw new ExplainError("The server's Anthropic API key was rejected.", 503);
    if (e instanceof Anthropic.RateLimitError) throw new ExplainError("Too many explanations at once; try again in a minute.", 429);
    if (e instanceof Anthropic.APIError) throw new ExplainError(`The AI service answered ${e.status ?? "with an error"}.`, 502);
    throw e;
  }
}
