import "server-only";
import { cacheLife } from "next/cache";

/**
 * Finding a library result from mathematics: LeanSearch answers questions in plain language
 * (and returns an informal statement for each hit); Loogle answers Lean patterns and names.
 */

export interface LemmaHit {
  name: string;
  kind: string;
  type: string;
  module: string;
  informalName: string | null;
  informal: string | null;
  doc: string | null;
  source: "LeanSearch" | "Loogle";
}

export interface SearchResult {
  hits: LemmaHit[];
  errors: string[];
  /** Set when LeanSearch did not answer and these are Loogle's name matches for the query's words. */
  fallback?: string;
}

const UA = { "User-Agent": "lean-lens (https://github.com/Idosssss/lean-lens)" };

async function leanSearch(q: string): Promise<LemmaHit[]> {
  const res = await fetch("https://leansearch.net/search", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...UA },
    body: JSON.stringify({ query: [q], num_results: 12 }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`LeanSearch answered ${res.status}`);
  const data = (await res.json()) as { result: Record<string, unknown> }[][];
  return (data[0] ?? []).map(({ result: r }) => ({
    name: Array.isArray(r.name) ? (r.name as string[]).join(".") : String(r.name ?? ""),
    kind: String(r.kind ?? ""),
    type: String(r.type ?? r.signature ?? ""),
    module: Array.isArray(r.module_name) ? (r.module_name as string[]).join(".") : String(r.module_name ?? ""),
    informalName: typeof r.informal_name === "string" ? r.informal_name : null,
    informal: typeof r.informal_description === "string" ? r.informal_description : null,
    doc: typeof r.docstring === "string" ? r.docstring : null,
    source: "LeanSearch" as const,
  }));
}

async function loogle(q: string): Promise<LemmaHit[]> {
  const res = await fetch(`https://loogle.lean-lang.org/json?q=${encodeURIComponent(q)}`, { headers: UA, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Loogle answered ${res.status}`);
  const data = (await res.json()) as { hits?: { name: string; type: string; module: string; doc: string | null }[]; error?: string };
  if (data.error) throw new Error(`Loogle: ${data.error.split("\n")[0]}`);
  return (data.hits ?? []).slice(0, 12).map((h) => ({
    name: h.name,
    kind: "",
    type: h.type.trim(),
    module: h.module,
    informalName: null,
    informal: null,
    doc: h.doc,
    source: "Loogle" as const,
  }));
}

const STOP = new Set(
  "a an the of is are be there that this for every each all any some and or not no in on at to with by from as if then such many much one two its it which where whose has have than".split(" "),
);

/**
 * The words of a plain question as Loogle name fragments, for when LeanSearch is down: Mathlib
 * names are made of words ("Nat.infinite_setOf_prime"), so "infinitely many primes" becomes
 * `"infinite", "prime"`. Crude stemming, longest words first, at most three.
 */
export function nameFragments(q: string): string[] {
  const words = q
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length > 2 && !STOP.has(w))
    .map((w) => w.replace(/ies$/, "y").replace(/ly$/, "").replace(/([^siu])s$/, "$1"));
  return [...new Set(words)].sort((a, b) => b.length - a.length).slice(0, 3);
}

async function loogleByWords(q: string): Promise<LemmaHit[]> {
  const parts = nameFragments(q);
  // Fewer fragments when all of them together match nothing.
  for (let n = parts.length; n >= 1; n--) {
    const hits = await loogle(parts.slice(0, n).map((p) => `"${p}"`).join(", "));
    if (hits.length) return hits;
  }
  return [];
}

/** Lean-looking queries (a name, a pattern with _ or →) also go to Loogle. */
export function looksLikeLean(q: string): boolean {
  return /^[\p{L}_][\p{L}\p{N}_.']*$/u.test(q.trim()) || /[→∀∃_⊢↑∣]|\?\w/.test(q);
}

export function searchLemmas(q: string): Promise<SearchResult> {
  // Raised when entries cached by an older version must not be served (2: failures cached for days).
  return searchAt(q, 2);
}

async function searchAt(q: string, revision: number): Promise<SearchResult> {
  "use cache: remote";
  void revision; // only part of the cache key
  const errors: string[] = [];
  const jobs: Promise<LemmaHit[]>[] = [leanSearch(q).catch((e) => (errors.push(String(e.message ?? e)), []))];
  if (looksLikeLean(q)) jobs.unshift(loogle(q).catch((e) => (errors.push(String(e.message ?? e)), [])));
  const lists = await Promise.all(jobs);
  let fallback: string | undefined;
  if (lists.every((l) => l.length === 0) && errors.some((e) => e.startsWith("LeanSearch")) && !looksLikeLean(q) && nameFragments(q).length) {
    const more = await loogleByWords(q).catch(() => []);
    if (more.length) {
      lists.push(more);
      fallback = nameFragments(q).join(", ");
    }
  }
  const seen = new Set<string>();
  const hits: LemmaHit[] = [];
  for (const list of lists)
    for (const h of list) {
      if (!h.name || seen.has(h.name)) continue;
      seen.add(h.name);
      hits.push(h);
    }
  // A service that failed must not leave its empty answer cached for days: try again in a minute.
  if (errors.length) cacheLife("minutes");
  else cacheLife("days");
  return { hits, errors, fallback };
}

/** Where to read a hit: Mathlib modules open in Lean Lens; anything else opens the official docs. */
export function hitLinks(h: LemmaHit): { read: string | null; docs: string } {
  const docs = `https://leanprover-community.github.io/mathlib4_docs/find/?pattern=${encodeURIComponent(h.name)}#doc`;
  if (!h.module.startsWith("Mathlib.")) return { read: null, docs };
  const file = `${h.module.replace(/\./g, "/")}.lean`;
  return { read: `/leanprover-community/mathlib4?file=${encodeURIComponent(file)}&decl=${encodeURIComponent(h.name)}`, docs };
}
