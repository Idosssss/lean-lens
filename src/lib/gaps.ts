import "server-only";
import { createClient } from "@supabase/supabase-js";
import { after, connection } from "next/server";
import { SUPABASE_KEY, SUPABASE_URL, authConfigured } from "@/lib/supabase/config";

/**
 * What the rule-based translator could not translate, recorded so new rules go where they help
 * most. Only public code and names of Lean constants are stored; nothing about the reader.
 * Written after the response is sent, so a page never waits for it.
 */

export interface TranslationSeen {
  /** owner/repo:Declaration */
  place: string;
  misses: string[];
  /** A short piece of the Lean statement, to show what the term looked like. */
  example: string;
}

function anon() {
  return createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function recordTranslations(items: TranslationSeen[]): Promise<void> {
  const token = process.env.LEAN_LENS_PUBLISH_TOKEN;
  if (!token || !authConfigured() || !items.length) return;
  // After-response work belongs to a real request, not to prerendering.
  await connection();
  after(async () => {
    try {
      const sb = anon();
      const stats = items.slice(0, 300).map((i) => ({ place: i.place, ok: i.misses.length === 0 }));
      const misses = items
        .flatMap((i) => i.misses.map((term) => ({ term, place: i.place, example: i.example.slice(0, 300) })))
        .slice(0, 200);
      await sb.rpc("lean_lens_log_stats", { token, items: stats });
      if (misses.length) await sb.rpc("lean_lens_log_misses", { token, items: misses });
    } catch {
      /* best effort: coverage numbers are not worth failing a page for */
    }
  });
}

export interface Gap {
  term: string;
  places: number;
  example: string;
  last_seen: string;
}

export async function readCoverage(): Promise<{ statements: number; complete: number; gaps: Gap[] }> {
  if (!authConfigured()) return { statements: 0, complete: 0, gaps: [] };
  const sb = anon();
  const [cov, gaps] = await Promise.all([
    sb.from("lean_lens_translation_coverage").select("statements, complete").maybeSingle(),
    sb.from("lean_lens_translation_gaps").select("term, places, example, last_seen").order("places", { ascending: false }).limit(60),
  ]);
  return {
    statements: cov.data?.statements ?? 0,
    complete: cov.data?.complete ?? 0,
    gaps: (gaps.data ?? []) as Gap[],
  };
}
