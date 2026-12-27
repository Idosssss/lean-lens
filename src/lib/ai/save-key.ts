import "server-only";
import { keyStorageConfigured, seal } from "@/lib/crypto";
import { supabaseServer } from "@/lib/supabase/server";
import { PROVIDERS, type Provider } from "./catalog";
import { firstWorkingModel, listModels } from "./providers";

/** Checks a key with its company, picks a model that answers, and saves the key encrypted for this reader. */
export async function storeKey(
  userId: string,
  provider: Provider,
  apiKey: string,
): Promise<{ ok: true; model: string; models: { id: string; label: string }[] } | { ok: false; error: string }> {
  if (!keyStorageConfigured()) return { ok: false, error: "Key storage is not set up on this server (LEAN_LENS_KEY_SECRET)." };
  // Listing models proves the key is valid; a one-line request then finds a model this key can really use.
  const models = await listModels(provider, apiKey);
  if (!models.length) return { ok: false, error: `The key works, but it has no ${PROVIDERS[provider].label} chat models.` };
  // The free router picks a model itself, so testing it would only spend one of the day's free requests.
  const model = provider === "openrouter" ? PROVIDERS.openrouter.defaultModel : await firstWorkingModel(provider, apiKey, models);
  if (!model)
    return {
      ok: false,
      error: `The key is valid, but none of its ${PROVIDERS[provider].label} models answered (no quota or billing on this key?). Check it at ${new URL(PROVIDERS[provider].keyUrl).host}.`,
    };
  const sb = await supabaseServer();
  // The key just added is the one to use: a reader adds it because they want it.
  await sb.from("lean_lens_api_keys").update({ is_default: false }).eq("user_id", userId);
  const { error } = await sb.from("lean_lens_api_keys").upsert({
    user_id: userId,
    provider,
    model,
    ciphertext: seal(apiKey, userId),
    last4: apiKey.slice(-4),
    is_default: true,
    updated_at: new Date().toISOString(),
  });
  return error ? { ok: false, error: "Could not save the key." } : { ok: true, model, models };
}
