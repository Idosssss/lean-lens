import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { resolveName } from "./lean/names";

/**
 * The first sentence of the docstring of every Mathlib definition, structure, class and inductive
 * type, by full name, mined from Mathlib itself by `scripts/mine-mathlib.mjs`. It lets a hover card
 * say what any library name means without a hand-written entry or a network call.
 *
 * About 5 MB, so it stays on the server: read from disk once per server instance, on first use.
 */
type Docs = Record<string, string>;

let loading: Promise<Docs> | null = null;

export function mathlibDocs(): Promise<Docs> {
  loading ??= readFile(path.join(process.cwd(), "src/data/mathlib-docs.json"), "utf8")
    .then((text) => (JSON.parse(text) as { docs: Docs }).docs)
    .catch(() => ({}));
  return loading;
}

/**
 * The docstring for a name as written in a file, found in Lean's order: inside the namespace it is
 * written in, then the name itself, then the other namespaces it may be relative to (`card` under
 * `open Finset` is `Finset.card`).
 */
export function lookupDoc(docs: Docs, word: string, namespace: string, others: readonly string[]): { full: string; doc: string } | null {
  const name = word.replace(/^@/, "");
  return resolveName(name, namespace, others, (full) => (Object.prototype.hasOwnProperty.call(docs, full) ? { full, doc: docs[full] } : undefined)) ?? null;
}
