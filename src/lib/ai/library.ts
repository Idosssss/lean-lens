import "server-only";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_KEY, SUPABASE_URL, authConfigured } from "@/lib/supabase/config";

/**
 * The shared library: explanations of public code, written once with some reader's own key and
 * then shown to everyone, including visitors who have no key. Only theorem and file explanations
 * go here; questions, meaning checks and notes stay private. Writing needs the server's token
 * (checked by the database function), so nobody can plant an explanation from outside.
 */

export interface SharedExplanation {
  payload: unknown;
  provider: string;
  model: string;
}

function anon() {
  return createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function readShared(kind: string, cacheKey: string): Promise<SharedExplanation | null> {
  if (!authConfigured()) return null;
  try {
    const { data } = await anon()
      .from("lean_lens_public_explanations")
      .select("payload, provider, model")
      .eq("kind", kind)
      .eq("cache_key", cacheKey)
      .maybeSingle();
    return data ?? null;
  } catch {
    return null;
  }
}

export async function publishShared(kind: string, cacheKey: string, provider: string, model: string, payload: unknown): Promise<void> {
  const token = process.env.LEAN_LENS_PUBLISH_TOKEN;
  if (!token || !authConfigured()) return;
  const { error } = await anon().rpc("lean_lens_publish", {
    token,
    p_kind: kind,
    p_cache_key: cacheKey,
    p_provider: provider,
    p_model: model,
    p_payload: payload,
  });
  if (error) console.error("Could not add the explanation to the shared library", error.message);
}
