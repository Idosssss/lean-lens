import "server-only";
import { z } from "zod";
import { getRawFile } from "./github";

/**
 * Notes people write about a repository's theorems, kept in the repository itself at
 * `.lean-lens/notes.json`: the idea of a proof, the role a lemma plays, why a hypothesis is needed, a
 * small example. They are shown with their author's name, never as checked facts: Lean checks the
 * proof, people explain it. Read at the commit being shown, so a note travels with its code.
 *
 * {
 *   "version": 1,
 *   "notes": {
 *     "Nat.exists_infinite_primes": {
 *       "author": "Ada Lovelace",
 *       "idea": "Build a number no prime up to n divides: n! + 1.",
 *       "role": "…", "example": "…",
 *       "hypotheses": { "hn": "Without it, n = 1 has no prime factor." }
 *     }
 *   }
 * }
 */

export const NOTES_PATH = ".lean-lens/notes.json";

const text = (max: number) => z.string().trim().min(1).max(max);

const DeclNotesSchema = z.object({
  author: text(80),
  idea: text(1200).optional(),
  role: text(600).optional(),
  example: text(1200).optional(),
  hypotheses: z.record(z.string().max(80), text(600)).optional(),
});
export type DeclNotes = z.infer<typeof DeclNotesSchema>;

const NotesFileSchema = z.object({
  version: z.literal(1),
  notes: z.record(z.string().max(300), DeclNotesSchema),
});

/** The repository's notes at this commit; empty when there are none or the file is malformed. */
export async function repoNotes(owner: string, repo: string, sha: string): Promise<Record<string, DeclNotes>> {
  const raw = await getRawFile(owner, repo, sha, NOTES_PATH).catch(() => null);
  if (!raw) return {};
  try {
    const parsed = NotesFileSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data.notes : {};
  } catch {
    return {};
  }
}
