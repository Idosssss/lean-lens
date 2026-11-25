import "server-only";
import liveness from "@/data/prepared/liveness.json";
import infinite from "@/data/prepared/infinite.json";
import foursquares from "@/data/prepared/foursquares.json";
import pfr from "@/data/prepared/pfr.json";
import lts from "@/data/prepared/lts.json";
import { EXAMPLES } from "@/lib/examples";

/**
 * Explanations of the built-in examples, written in advance (by Claude Opus 5.5, then checked by a
 * script: every quoted piece of Lean is an exact substring of its declaration) and shipped with the
 * site, so the examples open fully explained with no key. They are read before the shared library.
 */

export const PREPARED_BY = { provider: "Claude", model: "claude-opus-5-5", prepared: true } as const;

interface PreparedFile {
  file: unknown;
  decls: Record<string, unknown>;
}

const BY_FILE: Record<string, PreparedFile> = {
  "LeanProject/Liveness.lean": liveness,
  "Mathlib/Data/Nat/Prime/Infinite.lean": infinite,
  "Mathlib/NumberTheory/SumFourSquares.lean": foursquares,
  "PFR/Main.lean": pfr,
  "Cslib/Foundations/Semantics/LTS/Basic.lean": lts,
};

const TABLE = new Map<string, unknown>();
for (const e of EXAMPLES) {
  const p = BY_FILE[e.file];
  if (!p) continue;
  const base = `${e.owner}/${e.repo}@${e.ref}:${e.file}`;
  TABLE.set(`file|${base}`, p.file);
  for (const [name, x] of Object.entries(p.decls)) TABLE.set(`decl|${base}#${name}`, x);
}

/** The prepared answer for a cache key (`kind` "decl" or "file"), if this is a built-in example. */
export function readPrepared(kind: string, key: string): unknown | null {
  return TABLE.get(`${kind}|${key}`) ?? null;
}
