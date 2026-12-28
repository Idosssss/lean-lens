import { z } from "zod";

/** Shapes of every AI answer. Client-safe: components import the types. */

const TOPICS = [
  "natural_subtraction",
  "division_by_zero",
  "coercion",
  "vacuous_hypothesis",
  "missing_hypothesis",
  "unusual_definition",
  "sorry_or_axiom",
  "implicit_variables",
  "other",
] as const;

/**
 * What the AI adds to a declaration. The statement, its parts and its notation come from rules, so the
 * model is not asked for them: output tokens are the dearest, and the rules cannot misread.
 */
export const ExplanationSchema = z.object({
  plainReading: z.string().describe("What the result means and why one would care, in one or two plain sentences. No formula longer than a symbol."),
  proofSketch: z
    .array(
      z.object({
        step: z.string().describe("One step of the argument, one sentence; LaTeX in $...$."),
        lean: z.string().describe("A short exact substring of the proof that carries it out, or an empty string."),
      }),
    )
    .describe("The idea of the proof in at most 5 steps. Empty when there is no proof, or it is sorry."),
  warnings: z
    .array(
      z.object({
        severity: z.enum(["note", "caution", "serious"]),
        topic: z.enum(TOPICS),
        message: z.string().describe("What a mathematician could misread, and why, in one sentence."),
        lean: z.string().describe("The exact substring it is about, or an empty string."),
      }),
    )
    .describe("At most 3 places where the statement does not say what a mathematician expects. Usually empty."),
});
export type Explanation = z.infer<typeof ExplanationSchema>;

/** The Paper view: every proof of a file written out, a few results at a time. */
export const ProofsSchema = z.object({
  results: z
    .array(
      z.object({
        name: z.string().describe("The declaration's full name, exactly as listed."),
        plainReading: z.string().describe("What it says and why it is needed, in one to three plain sentences. LaTeX in $...$."),
        proofSketch: z
          .array(
            z.object({
              step: z.string().describe("What is shown at this point and why it holds, one to three sentences. LaTeX in $...$."),
              lean: z.string().describe("A short exact piece of one line of the proof where this happens, or an empty string."),
            }),
          )
          .describe("The whole argument in order, at most 10 steps; one or two for an easy result. Empty for a definition or a proof left as sorry."),
        warnings: z
          .array(z.object({ severity: z.enum(["note", "caution", "serious"]), topic: z.enum(TOPICS), message: z.string(), lean: z.string() }))
          .describe("Places where the Lean says something a mathematician would not expect. Almost always empty."),
      }),
    )
    .describe("One entry per declaration marked EXPLAIN, in the same order."),
});
export type Proofs = z.infer<typeof ProofsSchema>;

export const FileExplanationSchema = z.object({
  summary: z.string().describe("What the file formalizes, in at most two sentences. LaTeX in $...$."),
  decls: z
    .array(
      z.object({
        name: z.string().describe("The declaration's full name, exactly as listed."),
        statement: z.string().describe("What it tells the reader, at most 20 words. LaTeX in $...$."),
        caution: z.string().describe("One short sentence if a mathematician could misread it; almost always an empty string."),
      }),
    )
    .describe("One entry per declaration listed, in the same order."),
});
export type FileExplanation = z.infer<typeof FileExplanationSchema>;

export const CheckSchema = z.object({
  verdict: z.enum(["matches", "differs", "unclear"]).describe("Whether the Lean statement says what the reader intends."),
  summary: z.string().describe("One or two sentences: the overall answer. LaTeX in $...$."),
  differences: z
    .array(
      z.object({
        severity: z.enum(["serious", "caution", "note"]),
        aspect: z.string().describe("A short label, e.g. 'Type of n', 'Missing hypothesis', 'Strict inequality'."),
        intended: z.string().describe("What the reader's version says on this point. LaTeX in $...$."),
        lean: z.string().describe("The exact Lean substring involved, or an empty string."),
        explanation: z.string().describe("Why this changes the meaning, with a small example if it helps. LaTeX in $...$."),
      }),
    )
    .describe("Every difference that changes the meaning. Empty when the statements match."),
  suggestion: z.string().describe("If they differ, how the Lean statement could be changed to match, as Lean code; else an empty string."),
  confidence: z.enum(["high", "medium", "low"]),
});
export type CheckResult = z.infer<typeof CheckSchema>;

export const AskSchema = z.object({
  answer: z.string().describe("The answer, its first sentence answering the question directly. LaTeX in $...$; Lean code in `backticks`; bullets with '- '."),
});
export type AskAnswer = z.infer<typeof AskSchema>;
