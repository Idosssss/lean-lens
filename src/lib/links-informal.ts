import { own } from "@/lib/lean/table";
import "server-only";
import { informalSoon } from "./informal";
import { codeLinks, namespaceOfWord, type CodeLink } from "./links";
import { isName, tokenize } from "./lean/highlight";
import { scopeOf } from "./lean/names";
import type { Decl } from "./lean/parse";
import { libraryLink } from "./lean/words";
import { lookupDoc, mathlibDocs } from "./mathlib-docs";
import type { FileContext, RepoSnapshot } from "./repo";

/** The generic tooltip codeLinks gives a library name it knows nothing about. */
const GENERIC = /from Mathlib or Lean's library\. Click to look it up\.$/;

/**
 * Code links, with the best meaning we have in the tooltip of every library name:
 * - Mathlib's own docstring, mined from its source (`IsReal` → "An infinite place is real if it is
 *   defined by a real embedding."), for names our vocabulary does not cover;
 * - Mathlib's informal statement from LeanSearch for lemmas (`Finset.sum_comm` → "Commutativity of
 *   Double Sums: …"). One cached batch per page; names it does not know keep what they had.
 * `from` is the declaration the text belongs to, on a declaration's page.
 */
export async function codeLinksWithInformal(snapshot: RepoSnapshot, ctx: FileContext, text: string, extra: string[] = [], from?: Decl): Promise<Record<string, CodeLink>> {
  const links = codeLinks(snapshot, ctx, text, extra, from);

  // Docstrings: names written relative to an opened namespace or the file's own namespaces count too.
  const docs = await mathlibDocs();
  const namespaces = [...new Set([...ctx.parsed.opens, ...ctx.parsed.decls.map(scopeOf).filter(Boolean)])];
  const written = namespaceOfWord(ctx, from);
  const candidates = new Set<string>(extra);
  for (const t of tokenize(text)) if (isName(t.cls)) candidates.add(text.slice(t.start, t.end).replace(/\.+$/, ""));
  for (const word of candidates) {
    if (word.length < 3 || (own(links, word) && (links[word].kind === "repo" || !GENERIC.test(links[word].tip)))) continue;
    const hit = lookupDoc(docs, word, written(word) ?? "", namespaces);
    if (hit) links[word] = { kind: "lib", ...libraryLink(hit.full, hit.doc) };
  }

  const lib = Object.entries(links)
    .filter(([name, l]) => l.kind === "lib" && name.includes("."))
    .map(([name]) => name)
    .slice(0, 60);
  if (!lib.length) return links;
  const informal = await informalSoon(lib);
  for (const name of lib) {
    const hit = informal[name];
    if (!hit) continue;
    const text = hit.text.length > 280 ? `${hit.text.slice(0, 277).replace(/\s+\S*$/, "")} …` : hit.text;
    links[name] = { ...links[name], tip: `${hit.title ? `${hit.title}. ` : ""}${text} (Mathlib; click to look it up.)` };
  }
  return links;
}
