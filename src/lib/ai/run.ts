import "server-only";
import { z } from "zod";
import { githubErrorOf } from "@/lib/github";
import { supabaseServer } from "@/lib/supabase/server";
import { PROVIDERS, isProvider } from "./catalog";
import { resolveCredential } from "./credentials";
import { AiError, aiErrorOf, generate, type Credential, type Prompt } from "./providers";

/**
 * The common path for every AI route: pick a credential, rate-limit the site's shared key,
 * reuse a saved answer when there is one, call the model, and turn failures into clear JSON.
 */

const WINDOW_MS = 60 * 60 * 1000;
const PER_HOUR = Number(process.env.LEAN_LENS_EXPLAIN_PER_HOUR ?? 40);
const hits = new Map<string, number[]>();

function siteLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > PER_HOUR;
}

export interface AiMeta {
  provider: string;
  model: string;
  source: "site" | "user";
}

export async function runAi<T>(opts: {
  request: Request;
  schema: z.ZodType<T>;
  name: string;
  /** Builds the prompt; only called when no saved answer exists. */
  prompt: () => Promise<Prompt>;
  /** When set, answers are saved per user (own key) and reused. */
  cache?: { kind: string; key: string };
  /** Answer with the site key through a shared cache instead (same prompt for everyone). */
  siteCached?: (cred: Credential) => Promise<T>;
}): Promise<Response> {
  const url = new URL(opts.request.url);
  const p = url.searchParams.get("provider");
  const { user, credential, reason } = await resolveCredential(isProvider(p) ? p : null);
  if (!credential) return Response.json({ error: reason, needsKey: true, signedIn: !!user }, { status: 503 });

  const meta: AiMeta = { provider: PROVIDERS[credential.provider].label, model: credential.model, source: credential.source };

  try {
    if (credential.source === "site") {
      const ip = opts.request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
      if (siteLimited(ip)) {
        return Response.json(
          { error: `The site's shared key allows ${PER_HOUR} answers an hour per visitor. Add your own key in your account for more.`, needsKey: true, signedIn: !!user },
          { status: 429 },
        );
      }
      const result = opts.siteCached ? await opts.siteCached(credential) : await generate(credential, await opts.prompt(), opts.schema, opts.name);
      return Response.json({ result, meta });
    }

    if (opts.cache && user) {
      const sb = await supabaseServer();
      const { data } = await sb
        .from("lean_lens_explanations")
        .select("payload")
        .eq("user_id", user.id)
        .eq("kind", opts.cache.kind)
        .eq("cache_key", opts.cache.key)
        .eq("provider", credential.provider)
        .eq("model", credential.model)
        .maybeSingle();
      const saved = data ? opts.schema.safeParse(data.payload) : null;
      if (saved?.success) return Response.json({ result: saved.data, meta, saved: true });

      const result = await generate(credential, await opts.prompt(), opts.schema, opts.name);
      await sb.from("lean_lens_explanations").upsert({
        user_id: user.id,
        kind: opts.cache.kind,
        cache_key: opts.cache.key,
        provider: credential.provider,
        model: credential.model,
        payload: result as object,
      });
      return Response.json({ result, meta });
    }

    const result = await generate(credential, await opts.prompt(), opts.schema, opts.name);
    return Response.json({ result, meta });
  } catch (e) {
    const known = aiErrorOf(e);
    if (known) return Response.json({ error: known.message, meta }, { status: known.status });
    const gh = githubErrorOf(e);
    if (gh) return Response.json({ error: gh.message }, { status: gh.kind === "not_found" ? 404 : 502 });
    console.error(`${opts.name} failed`, e);
    return Response.json({ error: "Something went wrong while asking the model." }, { status: 500 });
  }
}

export { AiError };
