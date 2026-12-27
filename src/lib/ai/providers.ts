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

/** Tokens a call used, as the provider counted them. */
export interface Usage {
  input: number;
  output: number;
}
export interface Generated<T> {
  value: T;
  usage: Usage | null;
}

const used = (input: number | null | undefined, output: number | null | undefined): Usage | null => (input || output ? { input: input ?? 0, output: output ?? 0 } : null);

const OPENROUTER = "https://openrouter.ai/api/v1";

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
  if (status === 402) throw new AiError(`${name} says this key has no credit left. Add credit there, or use another key.`, 429);
  if (status === 429 && cred.provider === "openrouter")
    throw new AiError("The free models are at their limit. Try again in a minute; if today's free requests are used up, they come back tomorrow. Any other key works meanwhile.", 429);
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
export async function generate<T>(cred: Credential, prompt: Prompt, schema: z.ZodType<T>, name: string): Promise<Generated<T>> {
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

/** The JSON in a model's answer: free models sometimes wrap it in a code fence or a sentence. */
function parseAnswer<T>(text: string, schema: z.ZodType<T>): T {
  const from = text.indexOf("{");
  const to = text.lastIndexOf("}");
  if (from < 0 || to < from) throw new AiError("The answer came back in an unexpected shape; try again.", 502);
  const parsed = schema.safeParse(JSON.parse(text.slice(from, to + 1)));
  if (!parsed.success) throw new AiError("The answer came back in an unexpected shape; try again.", 502);
  return parsed.data;
}

async function generateOnce<T>(cred: Credential, prompt: Prompt, schema: z.ZodType<T>, name: string): Promise<Generated<T>> {
  const maxTokens = prompt.maxTokens ?? 4000;
  try {
    if (cred.provider === "anthropic") {
      const client = new Anthropic({ apiKey: cred.apiKey });
      const flagship = cred.model === PROVIDERS.anthropic.defaultModel;
      const response = await client.beta.messages.parse({
        model: cred.model,
        max_tokens: maxTokens,
        ...(flagship ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
        output_config: {
          ...(flagship ? { effort: (process.env.LEAN_LENS_EFFORT as "low" | "medium" | "high" | undefined) ?? "low" } : {}),
          format: betaZodOutputFormat(schema),
        },
        system: [{ type: "text", text: prompt.system, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: prompt.user }],
      });
      if (response.stop_reason === "refusal") throw new AiError("The model declined this request.", 502);
      if (response.stop_reason === "max_tokens") throw new AiError("The answer was cut off; try again.", 502);
      if (!response.parsed_output) throw new AiError("The answer came back in an unexpected shape.", 502);
      return { value: response.parsed_output as T, usage: used(response.usage.input_tokens + (response.usage.cache_read_input_tokens ?? 0) + (response.usage.cache_creation_input_tokens ?? 0), response.usage.output_tokens) };
    }

    if (cred.provider === "openai") {
      const client = new OpenAI({ apiKey: cred.apiKey });
      const ask = (little: boolean) =>
        client.responses.parse({
          model: cred.model,
          instructions: prompt.system,
          input: prompt.user,
          max_output_tokens: maxTokens,
          ...(little ? { reasoning: { effort: "low" as const } } : {}),
          text: { format: zodTextFormat(schema, name) },
        });
      let response;
      try {
        response = await ask(true);
      } catch (e) {
        // A model without a reasoning setting refuses it with 400: ask again without.
        if ((e as { status?: number })?.status !== 400) throw e;
        response = await ask(false);
      }
      if (!response.output_parsed) throw new AiError("The answer came back empty or was cut off; try again.", 502);
      return { value: response.output_parsed as T, usage: used(response.usage?.input_tokens, response.usage?.output_tokens) };
    }

    if (cred.provider === "openrouter") {
      const res = await fetch(`${OPENROUTER}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${cred.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: cred.model,
          max_tokens: maxTokens,
          messages: [
            { role: "system", content: prompt.system },
            { role: "user", content: prompt.user },
          ],
          response_format: { type: "json_schema", json_schema: { name, strict: true, schema: jsonSchemaOf(schema) } },
          // Only models that can really return this shape.
          provider: { require_parameters: true },
        }),
        signal: AbortSignal.timeout(90_000),
      });
      if (!res.ok) throw Object.assign(new Error("OpenRouter"), { status: res.status });
      const j = (await res.json()) as { choices?: { message?: { content?: string | null } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number }; error?: { code?: number } };
      if (j.error) throw Object.assign(new Error("OpenRouter"), { status: Number(j.error.code) || 502 });
      const text = j.choices?.[0]?.message?.content;
      if (!text) throw new AiError("The free model returned no answer; try again.", 502);
      return { value: parseAnswer(text, schema), usage: used(j.usage?.prompt_tokens, j.usage?.completion_tokens) };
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
    const count = response.usageMetadata;
    return { value: parseAnswer(text, schema), usage: used(count?.promptTokenCount, (count?.candidatesTokenCount ?? 0) + (count?.thoughtsTokenCount ?? 0)) };
  } catch (e) {
    if (e instanceof SyntaxError) throw new AiError("The answer was not valid JSON; try again.", 502);
    if (e instanceof DOMException && e.name === "TimeoutError") throw new AiError("The model took too long to answer; try again.", 503);
    mapError(e, cred);
  }
}

/** Models this key can use, newest first where the provider says. Doubles as the key check. */
export async function listModels(provider: Provider, apiKey: string): Promise<{ id: string; label: string }[]> {
  const cred: Credential = { provider, apiKey, model: "" };
  try {
    if (provider === "openrouter") {
      // The models list is public, so the key is checked on its own.
      const headers = { Authorization: `Bearer ${apiKey}` };
      const [key, list] = await Promise.all([fetch(`${OPENROUTER}/key`, { headers }), fetch(`${OPENROUTER}/models`, { headers })]);
      if (!key.ok) throw Object.assign(new Error("OpenRouter"), { status: key.status });
      const all = list.ok ? ((await list.json()) as { data?: { id: string; name?: string; supported_parameters?: string[] }[] }).data ?? [] : [];
      const free = all.filter((m) => /:free$/.test(m.id) && (m.supported_parameters ?? []).includes("structured_outputs"));
      return [{ id: PROVIDERS.openrouter.defaultModel, label: "Best free model available" }, ...free.map((m) => ({ id: m.id, label: m.name || m.id }))];
    }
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
    } else if (provider === "openrouter") {
      const res = await fetch(`${OPENROUTER}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model, max_tokens: 16, messages: [{ role: "user", content: ask }] }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) return { ok: false, status: res.status };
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
