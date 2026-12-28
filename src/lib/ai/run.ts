import "server-only";
import { z } from "zod";
import { githubErrorOf } from "@/lib/github";
import { supabaseServer, type SessionUser } from "@/lib/supabase/server";
import { PROVIDERS, isProvider } from "./catalog";
import { resolveCredential } from "./credentials";
import { aiErrorOf, firstWorkingModel, generate, listModels, type Credential, type Generated, type Prompt } from "./providers";
import { publishShared, readShared } from "./library";
import { SAVED_BY } from "./saved";
import { PREPARED_BY, readPrepared } from "./prepared";
import { PROMPT_REVISION } from "./revision";

/**
 * The common path for every AI route: the reader's own key, a saved answer when there is one,
 * the model call, and failures turned into clear JSON. If the reader's model stops answering
 * (no quota, withdrawn), another model that works with their key is found, saved, and used.
 */

export interface AiMeta {
  provider: string;
  model: string;
  /** Set when the saved model failed and Lean Lens switched to one that works. */
  switchedFrom?: string;
  /** Tokens this answer used (not set for saved answers, which cost nothing). */
  tokens?: number;
  /** True when the switch was only for this answer (the saved model was overloaded, not broken). */
  temporary?: boolean;
  /** True when the answer comes from the shared library (written earlier, with another reader's key). */
  shared?: boolean;
  /** True for the built-in examples, whose explanations ship with the site. */
  prepared?: boolean;
}

/** Errors worth trying another model for: quota (429), overloaded after retries (503), and "model not offered to this key". */
const MODEL_PROBLEM = new Set([400, 429, 502, 503]);

async function generateWithFallback<T>(
  user: SessionUser,
  cred: Credential,
  prompt: Prompt,
  schema: z.ZodType<T>,
  name: string,
): Promise<{ result: Generated<T>; model: string; switchedFrom?: string; temporary?: boolean }> {
  try {
    return { result: await generate(cred, prompt, schema, name), model: cred.model };
  } catch (e) {
    const known = aiErrorOf(e);
    if (!known || !MODEL_PROBLEM.has(known.status)) throw e;
    const models = await listModels(cred.provider, cred.apiKey).catch(() => []);
    // At most two test requests: each one counts against the reader's quota.
    const working = await firstWorkingModel(cred.provider, cred.apiKey, models, { exclude: cred.model, limit: 2 });
    if (!working) throw e;
    // Overload is temporary, so keep the reader's choice and only answer this request with the other model.
    if (known.status === 503) {
      const result = await generate({ ...cred, model: working }, prompt, schema, name);
      return { result, model: working, switchedFrom: cred.model, temporary: true };
    }
    const sb = await supabaseServer();
    await sb
      .from("lean_lens_api_keys")
      .update({ model: working, updated_at: new Date().toISOString() })
      .eq("user_id", user.id)
      .eq("provider", cred.provider);
    const result = await generate({ ...cred, model: working }, prompt, schema, name);
    return { result, model: working, switchedFrom: cred.model };
  }
}

export async function runAi<T>(opts: {
  request: Request;
  schema: z.ZodType<T>;
  name: string;
  /** Builds the prompt; only called when no saved answer exists. */
  prompt: () => Promise<Prompt>;
  /** When set, answers are saved to the reader's account and reused. */
  cache?: { kind: string; key: string };
  /** An explanation shipped with the site for this very declaration, read before anything else. */
  ready?: () => Promise<T | null>;
}): Promise<Response> {
  const sp = new URL(opts.request.url).searchParams;
  // Built-in examples ship with their explanations: nobody needs a key, nobody is billed.
  if (opts.cache) {
    const ready = opts.schema.safeParse(readPrepared(opts.cache.kind, opts.cache.key));
    if (ready.success) return Response.json({ result: ready.data, meta: PREPARED_BY, saved: true });
  }
  if (opts.ready) {
    const shipped = await opts.ready().catch(() => null);
    if (shipped) return Response.json({ result: shipped, meta: SAVED_BY, saved: true });
  }
  // Saved and shared answers are keyed by the prompt revision, so answers to an older prompt are written again.
  const stored = opts.cache ? { kind: opts.cache.kind, key: `${opts.cache.key}|${PROMPT_REVISION}` } : null;
  const p = sp.get("provider");
  // ?cached=1: answer only from saved or shared explanations, never spend a request.
  const cachedOnly = sp.get("cached") === "1";
  const { user, credential, reason } = await resolveCredential(isProvider(p) ? p : null);

  // The shared library answers anyone, key or not, for explanations of public code.
  const fromLibrary = async () => {
    if (!stored) return null;
    const hit = await readShared(stored.kind, stored.key);
    const parsed = hit ? opts.schema.safeParse(hit.payload) : null;
    if (!hit || !parsed?.success) return null;
    const label = isProvider(hit.provider) ? PROVIDERS[hit.provider].label : hit.provider;
    return Response.json({ result: parsed.data, meta: { provider: label, model: hit.model, shared: true }, saved: true });
  };

  if (!credential || !user) {
    const shared = await fromLibrary();
    if (shared) return shared;
    // No key is not a server failure: a cached-only look that finds nothing is a normal answer (200),
    // and a real request without a key is unauthorised (401). Both carry needsKey for the page.
    return Response.json({ error: reason, needsKey: true, signedIn: !!user }, { status: cachedOnly ? 200 : 401 });
  }

  const label = PROVIDERS[credential.provider].label;
  try {
    const sb = await supabaseServer();
    if (stored) {
      const { data } = await sb
        .from("lean_lens_explanations")
        .select("payload")
        .eq("user_id", user.id)
        .eq("kind", stored.kind)
        .eq("cache_key", stored.key)
        .eq("provider", credential.provider)
        .eq("model", credential.model)
        .maybeSingle();
      const saved = data ? opts.schema.safeParse(data.payload) : null;
      if (saved?.success) return Response.json({ result: saved.data, meta: { provider: label, model: credential.model }, saved: true });
      // Someone already explained this commit: reuse it rather than bill the reader again.
      const shared = await fromLibrary();
      if (shared) return shared;
    }
    if (cachedOnly) return Response.json({ none: true, meta: { provider: label, model: credential.model } });

    const out = await generateWithFallback(user, credential, await opts.prompt(), opts.schema, opts.name);
    const usage = out.result.usage;
    if (stored) {
      await sb.from("lean_lens_explanations").upsert({
        user_id: user.id,
        kind: stored.kind,
        cache_key: stored.key,
        provider: credential.provider,
        model: out.model,
        payload: out.result.value as object,
      });
      await publishShared(stored.kind, stored.key, credential.provider, out.model, out.result.value);
    }
    const meta: AiMeta = {
      provider: label,
      model: out.model,
      ...(usage ? { tokens: usage.input + usage.output } : {}),
      ...(out.switchedFrom ? { switchedFrom: out.switchedFrom, temporary: !!out.temporary } : {}),
    };
    return Response.json({ result: out.result.value, meta });
  } catch (e) {
    const known = aiErrorOf(e);
    if (known) return Response.json({ error: known.message, meta: { provider: label, model: credential.model } }, { status: known.status });
    const gh = githubErrorOf(e);
    if (gh) return Response.json({ error: gh.message }, { status: gh.kind === "not_found" ? 404 : 502 });
    console.error(`${opts.name} failed`, e);
    return Response.json({ error: "Something went wrong while asking the model." }, { status: 500 });
  }
}
