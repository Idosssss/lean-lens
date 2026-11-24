import "server-only";
import { keyStorageConfigured, unseal } from "@/lib/crypto";
import { currentUser, supabaseServer, type SessionUser } from "@/lib/supabase/server";
import { PROVIDERS, isProvider, type Provider } from "./catalog";
import type { Credential } from "./providers";

/**
 * Every AI answer is paid for by the reader's own key, added in their account.
 * The site has no AI key of its own.
 */

export interface StoredKey {
  provider: Provider;
  model: string;
  last4: string;
  is_default: boolean;
  updated_at: string;
}

/** The visitor's saved keys, without the secret part. */
export async function listKeys(): Promise<StoredKey[]> {
  const user = await currentUser();
  if (!user) return [];
  const sb = await supabaseServer();
  const { data } = await sb
    .from("lean_lens_api_keys")
    .select("provider, model, last4, is_default, updated_at")
    .eq("user_id", user.id)
    .order("created_at");
  return (data ?? []).filter((k) => isProvider(k.provider)) as StoredKey[];
}

/** Which saved key answers a request: the provider the reader asked for, else their default. */
export function chooseKey(keys: StoredKey[], requested: Provider | null): StoredKey | null {
  if (requested) return keys.find((k) => k.provider === requested) ?? null;
  return keys.find((k) => k.is_default) ?? keys[0] ?? null;
}

export interface Resolved {
  user: SessionUser | null;
  credential: Credential | null;
  /** Why there is no credential, in words for the reader. */
  reason: string;
}

export async function resolveCredential(requested: Provider | null): Promise<Resolved> {
  const user = await currentUser();
  if (!user) {
    return { user, credential: null, reason: "Sign in and add your own Claude, ChatGPT or Gemini key to switch on AI explanations." };
  }
  if (!keyStorageConfigured()) return { user, credential: null, reason: "Saved keys are not set up on this server yet." };

  const chosen = chooseKey(await listKeys(), requested);
  if (!chosen) {
    return {
      user,
      credential: null,
      reason: requested
        ? `You have not added a ${PROVIDERS[requested].label} key.`
        : "Add a Claude, ChatGPT or Gemini key in your account to switch on AI explanations.",
    };
  }
  const sb = await supabaseServer();
  const { data } = await sb.from("lean_lens_api_keys").select("ciphertext").eq("user_id", user.id).eq("provider", chosen.provider).single();
  try {
    if (!data?.ciphertext) throw new Error("missing");
    return { user, credential: { provider: chosen.provider, model: chosen.model, apiKey: unseal(data.ciphertext, user.id) }, reason: "" };
  } catch {
    return { user, credential: null, reason: "Your saved key could not be read. Add it again in your account." };
  }
}
