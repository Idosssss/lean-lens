import { firstSentence } from "./status";
import { isName, tokenize } from "./lean/highlight";
import { resolveToken, type FileContext, type RepoSnapshot } from "./repo";

export interface CodeLink {
  href: string;
  /** "repo": defined in this repository. "lib": probably from Mathlib or Lean's library. */
  kind: "repo" | "lib";
  tip: string;
}

const LIB_DOTTED = /^\p{Lu}[\p{L}\p{N}_']*\.[\p{L}\p{N}_'.]+$/u; // Nat.Prime, Finset.sum_comm
const LIB_LEMMA = /^[a-z][a-z0-9]*(_[a-zA-Z0-9']+){1,}$/; // dvd_factorial, minFac_prime

/**
 * Turn names in a piece of Lean into links: definitions from this repository open in Lean Lens,
 * other library names open the lemma search. Spelling-based, like the rest of the text checks.
 */
export function codeLinks(snapshot: RepoSnapshot, ctx: FileContext, text: string): Record<string, CodeLink> {
  const base = `/${snapshot.info.owner}/${snapshot.info.repo}?ref=${snapshot.sha}`;
  const namespaces = [...new Set(["", ...ctx.parsed.decls.map((d) => d.namespace)])];
  const docs = new Map<string, string | null>();
  for (const f of [ctx.parsed, ...ctx.imported.map((i) => i.parsed)]) for (const d of f.decls) docs.set(d.fullName, d.doc);

  const out: Record<string, CodeLink> = {};
  const seen = new Set<string>();
  for (const t of tokenize(text)) {
    if (!isName(t.cls)) continue;
    const word = text.slice(t.start, t.end).replace(/\.+$/, "");
    if (seen.has(word) || word.length < 2) continue;
    seen.add(word);

    let hit = null;
    for (const ns of namespaces) {
      hit = resolveToken(word, ns, ctx.parsed.opens, ctx.index);
      if (hit) break;
    }
    if (hit) {
      const doc = firstSentence(docs.get(hit.fullName), 120);
      out[word] = {
        kind: "repo",
        href: `${base}&file=${encodeURIComponent(hit.path)}&decl=${encodeURIComponent(hit.fullName)}`,
        tip: `${hit.kind} ${hit.fullName}, defined in this repository${doc ? `: ${doc}` : ""}. Click to open.`,
      };
    } else if (LIB_DOTTED.test(word) || (LIB_LEMMA.test(word) && word.length >= 9)) {
      out[word] = { kind: "lib", href: `/search?q=${encodeURIComponent(word)}`, tip: `${word}: from Mathlib or Lean's library. Click to look it up.` };
    }
  }
  return out;
}
