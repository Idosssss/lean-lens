import type { Decl } from "./lean/parse";
import { plainDefinition } from "./lean/words";
import { readStatement } from "./lean/ir";

export interface CardReading {
  /** The sentence a reader starts with: the author's doc comment, or the rules' plain reading. */
  words: string | null;
  source: "doc" | "rules" | null;
  /** Names the statement uses, to link and explain. */
  uses: string[];
}

/** A doc comment's first paragraph, as text the card can show (Markdown links kept as their words). */
function docLead(doc: string): string {
  const para = doc.split(/\n\s*\n/)[0].replace(/\s+/g, " ").trim();
  const text = para.replace(/\[([^\]]+)\]\((?!https?:)[^)]*\)/g, "$1");
  return text.length > 360 ? `${text.slice(0, 357).replace(/\s+\S*$/, "")} …` : text;
}

/** What a card says in words about a declaration, before any formula. */
export function cardReading(d: Decl): CardReading {
  const isTheorem = ["theorem", "lemma", "example"].includes(d.kind);
  const plain = isTheorem
    ? d.type
      ? readStatement(d.kind, d.binders, d.type)
      : null
    : plainDefinition(d.kind, d.name, d.binders, d.type ?? "", d.source.slice(d.bodyOffset));
  const uses = plain?.uses ?? [];
  // The author's own words come first; Mathlib's doc comments are written for readers.
  if (d.doc && d.doc.trim().length >= 12) return { words: docLead(d.doc), source: "doc", uses };
  if (plain) return { words: plain.text, source: "rules", uses };
  return { words: null, source: null, uses };
}
