import "server-only";
import { keyStorageConfigured, unseal } from "@/lib/crypto";
import { currentUser, supabaseServer, type SessionUser } from "@/lib/supabase/server";
import { PROVIDERS, isProvider, type Provider } from "./catalog";
import type { Credential } from "./providers";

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

/**
 * Which saved key answers a request. `requested` is the provider the reader picked in the
 * page's model switcher, if any.
 */
export function chooseKey(keys: StoredKey[], requested: Provider | null): StoredKey | null {
  if (requested) return keys.find((k) => k.provider === requested) ?? null;
  return keys.find((k) => k.is_default) ?? keys[0] ?? null;
}

/**
 * Whether this visitor may use the site's own Anthropic key, which the site owner pays for.
 * Everyone else's requests use their own key from their account.
 */
function maySiteKey(user: SessionUser | null): boolean {
  // TODO(human): decide who may spend the site's key.
  void user;
  return true;
}

function siteCredential(): Credential | null {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  return apiKey ? { provider: "anthropic", model: PROVIDERS.anthropic.defaultModel, apiKey, source: "site" } : null;
}

export interface Resolved {
  user: SessionUser | null;
  credential: Credential | null;
  /** Why there is no credential, in words for the reader. */
  reason: string;
}

/** The credential for this request: the visitor's own key when they have one, else the site's. */
export async function resolveCredential(requested: Provider | null): Promise<Resolved> {
  const user = await currentUser();
  if (user && keyStorageConfigured()) {
    const keys = await listKeys();
    const chosen = chooseKey(keys, requested);
    if (chosen) {
      const sb = await supabaseServer();
      const { data } = await sb
        .from("lean_lens_api_keys")
        .select("ciphertext")
        .eq("user_id", user.id)
        .eq("provider", chosen.provider)
        .single();
      if (data?.ciphertext) {
        try {
          const apiKey = unseal(data.ciphertext, user.id);
          return { user, credential: { provider: chosen.provider, model: chosen.model, apiKey, source: "user" }, reason: "" };
        } catch {
          return { user, credential: null, reason: "Your saved key could not be read. Add it again in your account." };
        }
      }
    }
    if (requested) return { user, credential: null, reason: `You have not added a ${PROVIDERS[requested].label} key.` };
  }
  const site = maySiteKey(user) ? siteCredential() : null;
  if (site) return { user, credential: site, reason: "" };
  return {
    user,
    credential: null,
    reason: user
      ? "Add a Claude, ChatGPT or Gemini key in your account to switch on AI explanations."
      : "Sign in and add your own Claude, ChatGPT or Gemini key to switch on AI explanations.",
  };
}
