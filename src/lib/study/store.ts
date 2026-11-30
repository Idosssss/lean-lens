import "server-only";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_KEY, SUPABASE_URL, authConfigured } from "@/lib/supabase/config";
import type { StudyResponse } from "./items";

/**
 * Study answers go to one table through two database functions (supabase/study.sql): anyone may
 * add a response, and only someone holding the study token may read them back. The table itself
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

export async function exportResponses(token: string): Promise<ExportResult> {
  if (!authConfigured()) return { ok: false, status: 503, error: "No database is set up on this server; only answers saved on this device are shown." };
  const { data, error } = await anon().rpc("lean_lens_study_export", { token });
  if (error) {
    const denied = /token/i.test(error.message);
    return { ok: false, status: denied ? 403 : 500, error: denied ? "That is not the study token." : "Could not read the responses." };
  }
  return { ok: true, rows: ((data ?? []) as { payload: StudyResponse }[]).map((d) => d.payload) };
}
