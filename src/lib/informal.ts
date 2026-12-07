import "server-only";
import { cacheLife } from "next/cache";
import { after } from "next/server";

/**
 * Informal statements of Mathlib declarations, written ahead of time by LeanSearch (leansearch.net)
 * for every theorem in Mathlib. Fetched in batches, by exact name, and kept for weeks: no AI call
 * of ours, nothing spent from the reader's quota.
 */

export interface Informal {
  /** A title, e.g. "Infinitude of Prime Numbers". */
  title: string;
  /** One or two sentences with $…$ math. */
  text: string;
}

const UA = { "User-Agent": "lean-lens (https://github.com/Idosssss/lean-lens)" };
const BATCH = 20;

export function hasInformal(owner: string, repo: string): boolean {
  return owner === "leanprover-community" && repo === "mathlib4";
}

async function batch(names: string[]): Promise<Record<string, Informal> | null> {
  const res = await fetch("https://leansearch.net/search", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...UA },
    body: JSON.stringify({ query: names, num_results: 3 }),
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { result: Record<string, unknown> }[][];
  const out: Record<string, Informal> = {};
  names.forEach((name, i) => {
    const hit = (data[i] ?? []).find(({ result: r }) => (Array.isArray(r.name) ? (r.name as string[]).join(".") : r.name) === name);
    const r = hit?.result;
    if (r && typeof r.informal_description === "string") {
      out[name] = { title: typeof r.informal_name === "string" ? r.informal_name : "", text: r.informal_description };
    }
  });
  return out;
}

/** Informal statements for these exact names; names LeanSearch does not know are simply absent. */
export function informalFor(names: string[]): Promise<Record<string, Informal>> {
  // Raised when entries cached by an older version must not be served (2: empty answers cached during an outage).
  return informalAt(names, 2);
}

async function informalAt(names: string[], revision: number): Promise<Record<string, Informal>> {
  "use cache: remote";
  void revision; // only part of the cache key
  const unique = [...new Set(names)].filter((n) => n && !n.startsWith("example@")).slice(0, 120);
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += BATCH) chunks.push(unique.slice(i, i + BATCH));
  const out: Record<string, Informal> = {};
  let failed = false;
  // A few at a time, to be polite to a free service.
  for (let i = 0; i < chunks.length; i += 3) {
    const parts = await Promise.all(chunks.slice(i, i + 3).map((c) => batch(c).catch(() => null)));
    for (const p of parts) {
      if (p) Object.assign(out, p);
      else failed = true;
    }
  }
  // Kept for weeks only when LeanSearch answered every batch; after an outage, asked again soon.
  if (failed) cacheLife("minutes");
  else cacheLife("weeks");
  return out;
}

/**
 * The same, but never holding a page up for long: LeanSearch is a free outside service and can take
 * seconds. Waits at most `ms`; if the answer is not in by then the page goes on without it, and the
 * request carries on after the response so the cache is filled for the next reader.
 */
export async function informalSoon(names: string[], ms = 1200): Promise<Record<string, Informal>> {
  const pending = informalFor(names).catch(() => ({}) as Record<string, Informal>);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  const first = await Promise.race([pending, late]);
  clearTimeout(timer);
  if (first) return first;
  try {
    after(() => pending.then(() => undefined));
  } catch {
    /* outside a request (prerendering): nothing to keep alive */
  }
  return {};
}
