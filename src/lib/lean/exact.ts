import type { Decl } from "./parse";
import { irWords, readDefinition } from "./ir";
import { ruleStatement } from "./latex";
import { resolveName, scopeOf } from "./names";
import { plainStatement } from "./words";

/**
 * What a page leads with: the declaration's exact mathematical statement, with ⟦label|Name⟧ links.
 * The tree-based reading (ir.ts) comes first, since it parses types properly; the word reader and the
 * older rule translator stand in only where it has none.
 */
export interface ExactReading {
  text: string;
  uses: string[];
}

/** `from` is the declaration whose text writes the name: its namespaces decide what the name means. */
export type Lookup = (name: string, from?: Decl) => Decl | undefined;

const isTheorem = (d: Decl) => ["theorem", "lemma", "example"].includes(d.kind);
const bodyOf = (d: Decl) => d.source.slice(d.bodyOffset);

/** `theorem norineConjecture : NorineConjecture`: the proposition's own content, not its name. */
function unfolded(d: Decl, lookup?: Lookup): ExactReading | null {
  const name = d.type.trim();
  if (!lookup || d.binders.trim() || !/^[\p{L}_][\p{L}\p{N}_.'₀-₉]*$/u.test(name)) return null;
  const def = lookup(name, d);
  if (!def || !["def", "abbrev"].includes(def.kind) || def.binders.trim() || !/^\s*Prop\s*$/.test(def.type)) return null;
  const value = bodyOf(def).replace(/^\s*:=\s*/, "").trim();
  return !value || /^by\b/.test(value) ? null : irWords("theorem", "", value);
}

export function exactStatement(d: Decl, variables: string[] = [], lookup?: Lookup): ExactReading | null {
  if (!isTheorem(d)) return readDefinition(d.kind, d.fullName, d.binders, d.type ?? "", bodyOf(d), variables);
  if (!d.type.trim()) return null;
  const read = unfolded(d, lookup) ?? irWords(d.kind, d.binders, d.type, variables) ?? plainStatement(d.kind, d.binders, d.type);
  if (read) return { text: read.text, uses: read.uses };
  const rule = ruleStatement(d.kind, d.name, d.binders, d.type).statement;
  return rule ? { text: rule, uses: [] } : null;
}

/** A definition as a short "where" line: its formula or its condition, without the sentences that introduce its arguments. */
function whereLine(d: Decl): ExactReading | null {
  if (!["def", "abbrev"].includes(d.kind)) return null;
  const r = readDefinition(d.kind, d.fullName, d.binders, d.type ?? "", bodyOf(d));
  if (!r) return null;
  const said = r.text.split("\n").filter((l) => !/^(Let|Suppose|Assume) /.test(l)).join("\n").trim();
  if (/^This defines /.test(said) || said.length > 420) return null;
  const text = said.replace(/^Define (\$[\s\S]*\$)\.$/, "$1.");
  return text ? { text, uses: r.uses } : null;
}

export interface WhereEntry extends ExactReading {
  name: string;
}

/**
 * The repository's own definitions a statement rests on, each said in one line, nearest first and then
 * the definitions those use ("biasedMeasure", then "biasedWeight"), so the statement can be read
 * without opening another page. `skip` holds the ones already explained on this page.
 */
export function definitionsUsed(d: Decl, lookup: Lookup, max = 4, skip: Set<string> = new Set()): WhereEntry[] {
  const out: WhereEntry[] = [];
  const seen = new Set([d.fullName, ...skip]);
  let layer: Decl[] = [d];
  for (let depth = 0; depth < 3 && layer.length && out.length < max; depth++) {
    const next: Decl[] = [];
    for (const from of layer) {
      const names = from === d ? (isTheorem(d) ? d.signatureTokens : [...d.signatureTokens, ...d.bodyTokens]) : [...from.signatureTokens, ...from.bodyTokens];
      for (const n of names) {
        const def = lookup(n, from);
        if (!def || seen.has(def.fullName) || !["def", "abbrev"].includes(def.kind)) continue;
        // The statement already is this proposition's content.
        seen.add(def.fullName);
        next.push(def);
        if (from === d && isTheorem(d) && d.type.trim() === n) continue;
        const line = whereLine(def);
        if (line && out.length < max) out.push({ name: def.fullName, ...line });
      }
    }
    layer = next;
  }
  return out;
}

/**
 * Finds a declaration by the name a statement writes: as Lean would from where it is written, when that
 * is given; else the full name, or its last part(s), in the order given.
 */
export function lookupIn(decls: Decl[]): Lookup {
  const byFull = new Map<string, Decl>();
  const byTail = new Map<string, Decl>();
  for (const d of decls) {
    if (d.fullName.includes("@")) continue;
    if (!byFull.has(d.fullName)) byFull.set(d.fullName, d);
    const parts = d.fullName.split(".");
    for (let i = 1; i < parts.length; i++) {
      const tail = parts.slice(i).join(".");
      if (!byTail.has(tail)) byTail.set(tail, d);
    }
  }
  const get = (n: string) => byFull.get(n);
  return (n, from) => (from && resolveName(n, scopeOf(from), [], get, (d) => d.modifiers.includes("protected"))) ?? byFull.get(n) ?? byTail.get(n);
}
