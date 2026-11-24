import { z } from "zod";

/** Shapes of every AI answer. Client-safe: components import the types. */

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

export const FileExplanationSchema = z.object({
  summary: z.string().describe("What the file formalizes, in two or three sentences for a mathematician. LaTeX in $...$."),
  decls: z
    .array(
      z.object({
        name: z.string().describe("The declaration's full name, exactly as listed."),
        statement: z.string().describe("What it says, one or two sentences in the language of a paper. LaTeX in $...$."),
        caution: z.string().describe("One short sentence if a mathematician could misread it, else an empty string."),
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
  answer: z.string().describe("The answer, in short paragraphs. LaTeX in $...$; Lean code in `backticks`; bullet lists with '- '."),
});
export type AskAnswer = z.infer<typeof AskSchema>;
