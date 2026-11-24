"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { PROVIDERS, isProvider, type Provider } from "@/lib/ai/catalog";
import { firstWorkingModel, listModels, probeModel } from "@/lib/ai/providers";
import { keyStorageConfigured, seal, unseal } from "@/lib/crypto";
import { isValidName } from "@/lib/github-url";
import { repoSummary } from "@/lib/summary";
import { loadRepo } from "@/lib/repo";
import { currentUser, supabaseServer } from "@/lib/supabase/server";

/**
 * Every action re-reads the session itself and acts only on the caller's own rows
 * (row-level security enforces the same in the database).
 */

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

async function me() {
  const user = await currentUser();
  if (!user) throw new Error("Sign in first.");
  return { user, sb: await supabaseServer() };
}

function fail(e: unknown): { ok: false; error: string } {
  const msg = e instanceof Error ? e.message.replace(/^LL:\d{3}:/, "") : "Something went wrong.";
  return { ok: false, error: msg };
}

/* ---------------- AI keys ---------------- */

export async function saveKey(provider: string, rawKey: string): Promise<Result<{ model: string; models: { id: string; label: string }[] }>> {
  try {
    if (!isProvider(provider)) return { ok: false, error: "Unknown provider." };
    if (!keyStorageConfigured()) return { ok: false, error: "Key storage is not set up on this server (LEAN_LENS_KEY_SECRET)." };
    const apiKey = rawKey.trim();
    if (apiKey.length < 20 || apiKey.length > 300 || /\s/.test(apiKey)) return { ok: false, error: "That does not look like an API key." };
    const { user, sb } = await me();
    // Check the key before storing it: listing models proves the key is valid, and a one-line
    // request to each candidate (Flash first for Gemini) finds a model this key can really use.
    const models = await listModels(provider, apiKey);
    if (!models.length) return { ok: false, error: `The key works, but it has no ${PROVIDERS[provider].label} chat models.` };
    const model = await firstWorkingModel(provider, apiKey, models);
    if (!model)
      return {
        ok: false,
        error: `The key is valid, but none of its ${PROVIDERS[provider].label} models answered (no quota or billing on this key?). Check it at ${new URL(PROVIDERS[provider].keyUrl).host}.`,
      };
    const { count } = await sb.from("lean_lens_api_keys").select("provider", { count: "exact", head: true }).eq("user_id", user.id);
    const { error } = await sb.from("lean_lens_api_keys").upsert({
      user_id: user.id,
      provider,
      model,
      ciphertext: seal(apiKey, user.id),
      last4: apiKey.slice(-4),
      is_default: !count,
      updated_at: new Date().toISOString(),
    });
    if (error) return { ok: false, error: "Could not save the key." };
    revalidatePath("/account");
    return { ok: true, model, models };
  } catch (e) {
    return fail(e);
  }
}

export async function modelsForKey(provider: string): Promise<Result<{ models: { id: string; label: string }[] }>> {
  try {
    if (!isProvider(provider)) return { ok: false, error: "Unknown provider." };
    const { user, sb } = await me();
    const { data } = await sb.from("lean_lens_api_keys").select("ciphertext").eq("user_id", user.id).eq("provider", provider).single();
    if (!data) return { ok: false, error: "No key saved." };
    return { ok: true, models: await listModels(provider, unseal(data.ciphertext, user.id)) };
  } catch (e) {
    return fail(e);
  }
}

export async function setKeyModel(provider: string, model: string): Promise<Result> {
  try {
    if (!isProvider(provider) || !/^[\w.\-:/]{2,100}$/.test(model)) return { ok: false, error: "Invalid model." };
    const { user, sb } = await me();
    const { data } = await sb.from("lean_lens_api_keys").select("ciphertext").eq("user_id", user.id).eq("provider", provider).single();
    if (!data) return { ok: false, error: "No key saved." };
    const probe = await probeModel(provider, unseal(data.ciphertext, user.id), model);
    if (!probe.ok)
      return {
        ok: false,
        error:
          probe.status === 429
            ? `${model} has no quota on this key (free keys often cannot use Pro models). Kept your current model.`
            : `${model} did not answer with this key${probe.status ? ` (${probe.status})` : ""}. Kept your current model.`,
      };
    await sb.from("lean_lens_api_keys").update({ model, updated_at: new Date().toISOString() }).eq("user_id", user.id).eq("provider", provider);
    revalidatePath("/account");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function setDefaultKey(provider: string): Promise<Result> {
  try {
    if (!isProvider(provider)) return { ok: false, error: "Unknown provider." };
    const { user, sb } = await me();
    await sb.from("lean_lens_api_keys").update({ is_default: false }).eq("user_id", user.id);
    await sb.from("lean_lens_api_keys").update({ is_default: true }).eq("user_id", user.id).eq("provider", provider);
    revalidatePath("/account");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteKey(provider: string): Promise<Result> {
  try {
    if (!isProvider(provider)) return { ok: false, error: "Unknown provider." };
    const { user, sb } = await me();
    await sb.from("lean_lens_api_keys").delete().eq("user_id", user.id).eq("provider", provider);
    const { data } = await sb.from("lean_lens_api_keys").select("provider, is_default").eq("user_id", user.id);
    if (data?.length && !data.some((k) => k.is_default)) {
      await sb.from("lean_lens_api_keys").update({ is_default: true }).eq("user_id", user.id).eq("provider", data[0].provider as Provider);
    }
    revalidatePath("/account");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/* ---------------- Saved items and notes ---------------- */

export interface ItemAddress {
  kind: "repo" | "file" | "decl";
  owner: string;
  repo: string;
  path?: string;
  decl?: string;
}

function validItem(a: ItemAddress): boolean {
  return (
    ["repo", "file", "decl"].includes(a.kind) &&
    isValidName(a.owner) &&
    isValidName(a.repo) &&
    (a.path ?? "").length < 400 &&
    !(a.path ?? "").includes("..") &&
    (a.decl ?? "").length < 400
  );
}

export async function getSaved(a: ItemAddress): Promise<{ saved: boolean; note: string; signedIn: boolean }> {
  const user = await currentUser();
  if (!user || !validItem(a)) return { saved: false, note: "", signedIn: !!user };
  const sb = await supabaseServer();
  const { data } = await sb
    .from("lean_lens_saved")
    .select("note")
    .eq("user_id", user.id)
    .eq("owner", a.owner)
    .eq("repo", a.repo)
    .eq("path", a.path ?? "")
    .eq("decl", a.decl ?? "")
    .maybeSingle();
  return { saved: !!data, note: data?.note ?? "", signedIn: true };
}

export async function setSaved(a: ItemAddress, saved: boolean, note?: string): Promise<Result<{ saved: boolean }>> {
  try {
    if (!validItem(a)) return { ok: false, error: "Invalid item." };
    const { user, sb } = await me();
    const where = { user_id: user.id, owner: a.owner, repo: a.repo, path: a.path ?? "", decl: a.decl ?? "" };
    if (saved) {
      const { error } = await sb
        .from("lean_lens_saved")
        .upsert(
          { ...where, kind: a.kind, ...(note !== undefined ? { note: note.slice(0, 8000) } : {}), updated_at: new Date().toISOString() },
          { onConflict: "user_id,owner,repo,path,decl" },
        );
      if (error) return { ok: false, error: "Could not save." };
    } else {
      await sb.from("lean_lens_saved").delete().match(where);
    }
    revalidatePath("/account");
    return { ok: true, saved };
  } catch (e) {
    return fail(e);
  }
}

/* ---------------- Watching a project ---------------- */

export async function watchRepo(owner: string, repo: string, watch: boolean): Promise<Result<{ watching: boolean }>> {
  try {
    if (!isValidName(owner) || !isValidName(repo)) return { ok: false, error: "Invalid repository." };
    const { user, sb } = await me();
    if (!watch) {
      await sb.from("lean_lens_watches").delete().match({ user_id: user.id, owner, repo });
    } else {
      const snapshot = await loadRepo(owner, repo);
      const summary = await repoSummary(snapshot);
      await sb.from("lean_lens_watches").upsert({
        user_id: user.id,
        owner,
        repo,
        seen_sha: snapshot.sha,
        seen_summary: summary,
        updated_at: new Date().toISOString(),
      });
    }
    revalidatePath("/account");
    return { ok: true, watching: watch };
  } catch (e) {
    return fail(e);
  }
}

export async function isWatching(owner: string, repo: string): Promise<{ watching: boolean; signedIn: boolean }> {
  const user = await currentUser();
  if (!user) return { watching: false, signedIn: false };
  const sb = await supabaseServer();
  const { data } = await sb.from("lean_lens_watches").select("repo").match({ user_id: user.id, owner, repo }).maybeSingle();
  return { watching: !!data, signedIn: true };
}

/* ---------------- Share links ---------------- */

export async function createShare(input: {
  owner: string;
  repo: string;
  sha: string;
  path: string;
  decl: string;
  note: string;
  lineFrom?: number | null;
  lineTo?: number | null;
}): Promise<Result<{ id: string }>> {
  try {
    if (!isValidName(input.owner) || !isValidName(input.repo) || !/^[0-9a-f]{40}$/.test(input.sha) || !input.path.endsWith(".lean") || input.path.includes(".."))
      return { ok: false, error: "Invalid address." };
    const { user, sb } = await me();
    const id = randomBytes(9).toString("base64url");
    const lf = Number.isInteger(input.lineFrom) && input.lineFrom! > 0 ? input.lineFrom! : null;
    const lt = Number.isInteger(input.lineTo) && input.lineTo! >= (lf ?? 0) ? input.lineTo! : lf;
    const { error } = await sb.from("lean_lens_shares").insert({
      id,
      user_id: user.id,
      owner: input.owner,
      repo: input.repo,
      sha: input.sha,
      path: input.path,
      decl: input.decl.slice(0, 400),
      line_from: lf,
      line_to: lt,
      note: input.note.slice(0, 4000),
      author_name: user.name.slice(0, 80),
    });
    if (error) return { ok: false, error: "Could not create the link." };
    revalidatePath("/account");
    return { ok: true, id };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteShare(id: string): Promise<Result> {
  try {
    const { user, sb } = await me();
    await sb.from("lean_lens_shares").delete().match({ id, user_id: user.id });
    revalidatePath("/account");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function markWatchSeen(owner: string, repo: string): Promise<Result> {
  return watchRepo(owner, repo, true).then((r) => (r.ok ? { ok: true as const } : r));
}
