import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { GoogleGenAI, ThinkingLevel, type ThinkingConfig } from "@google/genai";
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";
import { PROVIDERS, type Provider } from "./catalog";

/**
 * One call shape for three model providers. Every call asks for structured output
 * validated by a zod schema, so the rest of the app never handles free-form text.
 */

export interface Credential {
  provider: Provider;
  model: string;
  apiKey: string;
}

export interface Prompt {
  system: string;
  user: string;
  maxTokens?: number;
}

/**
 * Errors keep their HTTP status inside the message (`LL:<status>:<text>`), because errors that
 * cross a `use cache` boundary lose their class. `aiErrorOf` reads it back.
 */
export class AiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(`LL:${status}:${message}`);
  }
}

export function aiErrorOf(e: unknown): { status: number; message: string } | null {
  const m = e instanceof Error ? /^LL:(\d{3}):([\s\S]*)$/.exec(e.message) : null;
  return m ? { status: Number(m[1]), message: m[2] } : null;
}

/** Statuses that mean "busy, try again": server errors, overload (Gemini 503, Anthropic 529). */
const TRANSIENT = new Set([500, 502, 503, 504, 529]);

function mapError(e: unknown, cred: Credential): never {
  if (e instanceof AiError) throw e;
  const name = PROVIDERS[cred.provider].label;
  const whose = `Your ${name} key`;
  const status = typeof (e as { status?: unknown })?.status === "number" ? (e as { status: number }).status : 0;
  if (status === 401 || status === 403) throw new AiError(`${whose} was rejected. Check it in your account.`, 401);
  if (status === 404) throw new AiError(`${name} does not offer the model "${cred.model}" to this key. Pick another model in your account.`, 400);
  if (status === 429)
    throw new AiError(
      `${whose} has reached its limit for now. Free keys allow only a few requests per minute and per day; wait a minute (or until tomorrow for the daily limit), or use a key with billing.`,
      429,
    );
  if (status === 400) throw new AiError(`${name} refused the request (400). Try another model.`, 502);
  if (TRANSIENT.has(status)) throw new AiError(`${name}'s model ${cred.model} is overloaded right now (${status}). Try again in a minute.`, 503);
  if (status) throw new AiError(`${name} answered ${status}.`, 502);
  throw e;
}

/** Little thinking for Gemini: a zero budget on 2.x Flash (Pro's minimum on 2.x Pro), a low level on newer models. */
function geminiThinking(model: string): ThinkingConfig | undefined {
  if (/^gemini-2\./.test(model)) return { thinkingBudget: /pro/.test(model) ? 128 : 0 };
  if (/^gemini-/.test(model)) return { thinkingLevel: ThinkingLevel.LOW };
  return undefined;
}

/** JSON Schema for providers that take one directly (Gemini). */
function jsonSchemaOf(schema: z.ZodType): Record<string, unknown> {
  const s = z.toJSONSchema(schema) as Record<string, unknown>;
  delete s.$schema;
  return s;
}

/**
 * One model call, retried after 1 s and 3 s when the provider is overloaded. Other failures are
 * not retried: a wrong key or a missing quota will not fix itself.
 */
export async function generate<T>(cred: Credential, prompt: Prompt, schema: z.ZodType<T>, name: string): Promise<T> {
  // One retry only: every retry is another request against the reader's quota.
  const waits = [2000];
  for (let attempt = 0; ; attempt++) {
    try {
      return await generateOnce(cred, prompt, schema, name);
    } catch (e) {
      if (aiErrorOf(e)?.status !== 503 || attempt >= waits.length) throw e;
      await new Promise((r) => setTimeout(r, waits[attempt]));
    }
  }
}

async function generateOnce<T>(cred: Credential, prompt: Prompt, schema: z.ZodType<T>, name: string): Promise<T> {
  const maxTokens = prompt.maxTokens ?? 8000;
  try {
    if (cred.provider === "anthropic") {
      const client = new Anthropic({ apiKey: cred.apiKey });
      const flagship = cred.model === PROVIDERS.anthropic.defaultModel;
      const response = await client.beta.messages.parse({
        model: cred.model,
        max_tokens: maxTokens,
        ...(flagship ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
        output_config: {
          ...(flagship ? { effort: (process.env.LEAN_LENS_EFFORT as "low" | "medium" | "high" | undefined) ?? "medium" } : {}),
          format: betaZodOutputFormat(schema),
        },
        system: [{ type: "text", text: prompt.system, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: prompt.user }],
      });
      if (response.stop_reason === "refusal") throw new AiError("The model declined this request.", 502);
      if (response.stop_reason === "max_tokens") throw new AiError("The answer was cut off; try again.", 502);
      if (!response.parsed_output) throw new AiError("The answer came back in an unexpected shape.", 502);
      return response.parsed_output as T;
    }

    if (cred.provider === "openai") {
      const client = new OpenAI({ apiKey: cred.apiKey });
      const response = await client.responses.parse({
        model: cred.model,
        instructions: prompt.system,
        input: prompt.user,
        max_output_tokens: maxTokens,
        text: { format: zodTextFormat(schema, name) },
      });
      if (!response.output_parsed) throw new AiError("The answer came back empty or was cut off; try again.", 502);
      return response.output_parsed as T;
    }

    const ai = new GoogleGenAI({ apiKey: cred.apiKey });
    const ask = (thinkingConfig?: ThinkingConfig) =>
      ai.models.generateContent({
        model: cred.model,
        contents: prompt.user,
        config: {
          systemInstruction: prompt.system,
          maxOutputTokens: maxTokens,
          responseMimeType: "application/json",
          responseJsonSchema: jsonSchemaOf(schema),
          ...(thinkingConfig ? { thinkingConfig } : {}),
        },
      });
    // Hidden "thinking" tokens count against the reader's quota; explaining code needs little of it.
    const thinking = geminiThinking(cred.model);
    let response;
    try {
      response = await ask(thinking);
    } catch (e) {
      // A model that does not take this thinking setting refuses with 400: ask again without it.
      if (!thinking || (e as { status?: number })?.status !== 400) throw e;
      response = await ask();
    }
    const text = response.text;
    if (!text) throw new AiError("Gemini returned no answer; try again.", 502);
    const parsed = schema.safeParse(JSON.parse(text));
    if (!parsed.success) throw new AiError("The answer came back in an unexpected shape.", 502);
    return parsed.data;
  } catch (e) {
    if (e instanceof SyntaxError) throw new AiError("The answer was not valid JSON; try again.", 502);
    mapError(e, cred);
  }
}

/** Models this key can use, newest first where the provider says. Doubles as the key check. */
export async function listModels(provider: Provider, apiKey: string): Promise<{ id: string; label: string }[]> {
  const cred: Credential = { provider, apiKey, model: "" };
  try {
    if (provider === "anthropic") {
      const page = await new Anthropic({ apiKey }).models.list({ limit: 100 });
      return page.data.map((m) => ({ id: m.id, label: m.display_name || m.id }));
    }
    if (provider === "openai") {
      const out: { id: string; label: string }[] = [];
      for await (const m of new OpenAI({ apiKey }).models.list()) {
        if (/^(gpt-|o\d|chatgpt-)/.test(m.id) && !/(audio|realtime|tts|transcribe|image|search|embedding|instruct)/.test(m.id)) {
          out.push({ id: m.id, label: m.id });
        }
      }
      return out.sort((a, b) => b.id.localeCompare(a.id));
    }
    const out: { id: string; label: string }[] = [];
    const pager = await new GoogleGenAI({ apiKey }).models.list();
    for await (const m of pager) {
      const id = (m.name ?? "").replace(/^models\//, "");
      if (id.startsWith("gemini") && (m.supportedActions ?? []).includes("generateContent") && !/(tts|image|embedding|live)/.test(id)) {
        out.push({ id, label: m.displayName || id });
      }
    }
    return out.sort((a, b) => b.id.localeCompare(a.id));
  } catch (e) {
    mapError(e, cred);
  }
}

/**
 * Does this model answer with this key? A one-line request, so it costs next to nothing.
 * Listing models only proves the key is valid; a model can still be listed and have no quota
 * (Gemini's Pro models on a free key, for example), so the default is chosen by asking.
 */
export async function probeModel(provider: Provider, apiKey: string, model: string): Promise<{ ok: true } | { ok: false; status: number }> {
  const ask = "Reply with the word OK.";
  try {
    if (provider === "anthropic") {
      await new Anthropic({ apiKey }).messages.create({ model, max_tokens: 16, messages: [{ role: "user", content: ask }] });
    } else if (provider === "openai") {
      await new OpenAI({ apiKey }).responses.create({ model, input: ask, max_output_tokens: 16 });
    } else {
      await new GoogleGenAI({ apiKey }).models.generateContent({ model, contents: ask, config: { maxOutputTokens: 16 } });
    }
    return { ok: true };
  } catch (e) {
    const status = typeof (e as { status?: unknown })?.status === "number" ? (e as { status: number }).status : 0;
    return { ok: false, status };
  }
}

/** Models in the order to try: those matching each preference in turn, then the rest. */
export function candidateModels(models: { id: string }[], prefer: RegExp[]): string[] {
  const out: string[] = [];
  for (const p of prefer) for (const m of models) if (p.test(m.id) && !out.includes(m.id)) out.push(m.id);
  for (const m of models) if (!out.includes(m.id)) out.push(m.id);
  return out;
}

/** The first model, in order of preference, that really answers with this key; tries at most `limit`. */
export async function firstWorkingModel(
  provider: Provider,
  apiKey: string,
  models: { id: string }[],
  opts: { exclude?: string; limit?: number } = {},
): Promise<string | null> {
  const order = candidateModels(models, PROVIDERS[provider].prefer).filter((id) => id !== opts.exclude);
  for (const id of order.slice(0, opts.limit ?? 4)) {
    const r = await probeModel(provider, apiKey, id);
    if (r.ok) return id;
    if (r.status === 401 || r.status === 403) return null; // the key itself is refused; no model will work
  }
  return null;
}
