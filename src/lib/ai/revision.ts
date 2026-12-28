/**
 * Revision of the explanation prompts. Bump it when the prompts change in a way that makes earlier
 * answers wrong: cached prompts and saved or shared answers are keyed by it, so older ones are
 * neither reused nor served again.
 * r2 (2026-11-30): instance hypotheses, the measure behind ℙ, and local notation.
 * r3 (2026-12-27): the statement, its parts and notation come from rules; the AI adds the idea, a short proof outline and traps.
 * r4 (2026-12-28): definitions given to the AI are found in Lean's order (`Prime` in `namespace Nat` is `Nat.Prime`).
 */
export const PROMPT_REVISION = "r4";
