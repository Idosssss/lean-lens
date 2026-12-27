import "server-only";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_KEY, SUPABASE_URL, authConfigured } from "@/lib/supabase/config";
import { currentUser, supabaseServer } from "@/lib/supabase/server";
import { summarize, type AnonymousAnswer, type StudySummary } from "./analysis";
import { STUDY_VERSION, type StudyResponse } from "./items";

/**
 * Study answers go to one table through two database functions (supabase/study.sql): anyone may
 * add a response, and only signed-in accounts on the researcher list may read them back. The table itself
 * is closed to the public key, so responses cannot be listed or changed from a browser.
 */

function anon() {
  return createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}

export function studyStorageConfigured(): boolean {
  return authConfigured();
}

export async function saveResponse(r: StudyResponse): Promise<boolean> {
  if (!authConfigured()) return false;
  const { error } = await anon().rpc("lean_lens_study_submit", { response_id: r.id, version: r.version, payload: r });
  return !error;
}

export type ExportResult = { ok: true; rows: StudyResponse[] } | { ok: false; status: number; error: string };

/** Every stored response, if the signed-in visitor is on the researcher list (checked in the database). */
export async function exportResponses(): Promise<ExportResult> {
  if (!authConfigured()) return { ok: false, status: 503, error: "No database is set up on this server." };
  const user = await currentUser();
  if (!user) return { ok: false, status: 401, error: "Sign in to see the results." };
  const sb = await supabaseServer();
  const { data, error } = await sb.rpc("lean_lens_study_export");
  if (error) {
    const denied = error.code === "42501" || /researcher|permission/i.test(error.message);
    return denied
      ? { ok: false, status: 403, error: `${user.email} is not on the list of study researchers.` }
      : { ok: false, status: 500, error: "Could not read the responses." };
  }
  return { ok: true, rows: ((data ?? []) as { payload: StudyResponse }[]).map((d) => d.payload) };
}

export type SummaryResult = { ok: true; summary: StudySummary } | { ok: false; status: number; error: string };

/** The summary any signed-in visitor may see: answers without participants, background or free text. */
export async function readSummary(): Promise<SummaryResult> {
  if (!authConfigured()) return { ok: false, status: 503, error: "No database is set up on this server." };
  const user = await currentUser();
  if (!user) return { ok: false, status: 401, error: "Sign in to see the results." };
  const sb = await supabaseServer();
  const { data, error } = await sb.rpc("lean_lens_study_round_summary", { round: STUDY_VERSION });
  if (error || !data) return { ok: false, status: 500, error: "Could not read the results." };
  const d = data as { participants: number; trustBefore: number | null; trustAfter: number | null; answers: AnonymousAnswer[] };
  const num = (x: unknown) => (x === null || x === undefined ? null : Number(x));
  return { ok: true, summary: summarize(Number(d.participants) || 0, { before: num(d.trustBefore), after: num(d.trustAfter) }, d.answers ?? []) };
}
