import { firstSentence } from "./status";
import { isName, tokenize } from "./lean/highlight";
import { refQuery, resolveToken, type FileContext, type RepoSnapshot } from "./repo";
import { definitionText, ruleStatement } from "./lean/latex";
import { libraryLink, mathlibDocsUrl, nameInfo } from "./lean/words";
import { readDefinition, readStatement } from "./lean/ir";
import { scopeOf } from "./lean/names";
import type { Decl } from "./lean/parse";

export { mathlibDocsUrl };

/** What a declaration of this repository says, for its hover card: its doc, or a plain reading, or its formula. */
function repoMeaning(d: Decl | undefined): string {
  if (!d) return "";
  const doc = firstSentence(d.doc, 160);
  if (doc) return doc;
  const body = d.source.slice(d.bodyOffset);
  const plain = ["theorem", "lemma"].includes(d.kind) ? readStatement(d.kind, d.binders, d.type) : readDefinition(d.kind, d.fullName, d.binders, d.type ?? "", body);
  // A hover card is one paragraph: a displayed formula (\n$$…$$) is set inline there.
  if (plain) return plain.text.replace(/⟦([^|⟧]*)\|[^⟧]*⟧/g, "$1").replace(/\n?\$\$([\s\S]+?)\$\$/g, " $$$1$").replace(/\n• /g, " • ").replace(/\n/g, " ");
  const rule = d.kind === "def" || d.kind === "abbrev" ? definitionText(d.kind, d.name, d.binders, body) : ruleStatement(d.kind, d.name, d.binders, d.type).statement;
  return rule.length < 220 && !/\\texttt/.test(rule) ? rule : "";
}

export interface CodeLink {
  href: string;
  /** "repo": defined in this repository. "lib": probably from Mathlib or Lean's library. */
  kind: "repo" | "lib";
  tip: string;
}

const LIB_DOTTED = /^\p{Lu}[\p{L}\p{N}_']*\.[\p{L}\p{N}_'.]+$/u; // Nat.Prime, Finset.sum_comm
/** "a def", "an inductive". */
const an = (kind: string) => `${/^[aeiou]/.test(kind) ? "an" : "a"} ${kind}`;
const LIB_LEMMA = /^[a-z][a-z0-9]*(_[a-zA-Z0-9']+){1,}$/; // dvd_factorial, minFac_prime

/**
 * The namespace each name of a file is written in, since `Prime` means `Nat.Prime` inside `namespace
 * Nat`. On a declaration's page that is the declaration's own; on a file's page, where a name has one
 * link, that of the first declaration to write it. Null for a name no declaration writes.
 */
export function namespaceOfWord(ctx: FileContext, from?: Decl): (word: string) => string | null {
  if (from) {
    const own = scopeOf(from);
    return () => own;
  }
  const first = new Map<string, string>();
  for (const d of ctx.parsed.decls) for (const t of [...d.signatureTokens, ...d.bodyTokens]) if (!first.has(t)) first.set(t, scopeOf(d));
  return (word) => first.get(word) ?? null;
}

/**
 * Turn names in a piece of Lean into links: definitions from this repository open in Lean Lens,
 * other library names open the lemma search. Spelling-based, like the rest of the text checks.
 */
export function codeLinks(snapshot: RepoSnapshot, ctx: FileContext, text: string, extra: string[] = [], from?: Decl): Record<string, CodeLink> {
  const base = `/${snapshot.info.owner}/${snapshot.info.repo}?${refQuery(snapshot)}`;
  const all = ["", ...ctx.parsed.decls.map(scopeOf)];
  const written = namespaceOfWord(ctx, from);
  // Where the name is written first; the file's other namespaces only if it means nothing there.
  const namespacesFor = (word: string) => {
    const ns = written(word);
    return new Set(ns === null ? all : [ns, ...all]);
  };
  const decls = new Map<string, Decl>();
  for (const f of [ctx.parsed, ...ctx.imported.map((i) => i.parsed)]) for (const d of f.decls) decls.set(d.fullName, d);

  const out: Record<string, CodeLink> = {};
  const seen = new Set<string>();
  // Names in the code, then names the plain readings mention (C, X, d: short ones too, since the
  // readings already know they are not variables).
  const words: string[] = [];
  for (const t of tokenize(text)) {
    if (!isName(t.cls)) continue;
    const word = text.slice(t.start, t.end).replace(/\.+$/, "");
    if (word.length >= 2) words.push(word);
  }
  words.push(...extra);
  for (const word of words) {
    if (seen.has(word)) continue;
    seen.add(word);

    const namespaces = namespacesFor(word);
    let hit = null;
    for (const ns of namespaces) {
      hit = resolveToken(word, ns, ctx.parsed.opens, ctx.index);
      if (hit) break;
    }
    if (hit) {
      const meaning = repoMeaning(decls.get(hit.fullName));
      out[word] = {
        kind: "repo",
        href: `${base}&file=${encodeURIComponent(hit.path)}&decl=${encodeURIComponent(hit.fullName)}`,
        tip: `\`${hit.fullName}\`, ${an(hit.kind)} in this repository (${hit.path.replace(/^.*\//, "")}, line ${hit.line})${meaning ? `. ${meaning.replace(/\.$/, "")}` : ""}. Click to open it.`,
      };
      continue;
    }
    // Event.arrive: a case (or field) of a type defined in this repository, which the index lists by type only.
    const dot = word.lastIndexOf(".");
    if (dot > 0) {
      let owner = null;
      for (const ns of namespaces) {
        owner = resolveToken(word.slice(0, dot), ns, ctx.parsed.opens, ctx.index);
        if (owner) break;
      }
      if (owner && /^(inductive|structure|class)$/.test(owner.kind)) {
        const part = word.slice(dot + 1);
        out[word] = {
          kind: "repo",
          href: `${base}&file=${encodeURIComponent(owner.path)}&decl=${encodeURIComponent(owner.fullName)}`,
          tip: `\`${part}\`, ${owner.kind === "inductive" ? "one of the cases" : "a part"} of \`${owner.fullName}\`, ${an(owner.kind)} in this repository (${owner.path.replace(/^.*\//, "")}, line ${owner.line}). Click to open it.`,
        };
        continue;
      }
    }
    const known = nameInfo(word);
    if (known) {
      out[word] = { kind: "lib", ...libraryLink(known.full, known.gloss) };
    } else if (LIB_DOTTED.test(word) || (LIB_LEMMA.test(word) && word.length >= 9)) {
      out[word] = { kind: "lib", href: `/search?q=${encodeURIComponent(word)}`, tip: `${word}: from Mathlib or Lean's library. Click to look it up.` };
    }
  }
  return out;
}
