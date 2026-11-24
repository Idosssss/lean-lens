import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { GoogleGenAI } from "@google/genai";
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
  /** "site": the server's own key (shared, rate-limited). "user": the visitor's key from their account. */
  source: "site" | "user";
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

function mapError(e: unknown, cred: Credential): never {
  if (e instanceof AiError) throw e;
  const name = PROVIDERS[cred.provider].label;
  const whose = cred.source === "user" ? `Your ${name} key` : `The site's ${name} key`;
  const status = typeof (e as { status?: unknown })?.status === "number" ? (e as { status: number }).status : 0;
  if (status === 401 || status === 403) throw new AiError(`${whose} was rejected. Check it in your account.`, cred.source === "user" ? 401 : 503);
  if (status === 404) throw new AiError(`${name} does not offer the model "${cred.model}" to this key. Pick another model in your account.`, 400);
  if (status === 429) throw new AiError(`${name} says the key is over its rate limit or quota. Try again in a minute.`, 429);
  if (status === 400) throw new AiError(`${name} refused the request (400). Try another model.`, 502);
  if (status) throw new AiError(`${name} answered ${status}.`, 502);
  throw e;
}

/** JSON Schema for providers that take one directly (Gemini). */
function jsonSchemaOf(schema: z.ZodType): Record<string, unknown> {
  const s = z.toJSONSchema(schema) as Record<string, unknown>;
  delete s.$schema;
  return s;
}

export async function generate<T>(cred: Credential, prompt: Prompt, schema: z.ZodType<T>, name: string): Promise<T> {
  const maxTokens = prompt.maxTokens ?? 16000;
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
    const response = await ai.models.generateContent({
      model: cred.model,
      contents: prompt.user,
      config: {
        systemInstruction: prompt.system,
        maxOutputTokens: maxTokens,
        responseMimeType: "application/json",
        responseJsonSchema: jsonSchemaOf(schema),
      },
    });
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
  const cred: Credential = { provider, apiKey, model: "", source: "user" };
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

/** The model to preselect: the catalog's preference if this key has it, else the first chat model. */
export function pickDefaultModel(provider: Provider, models: { id: string }[]): string | null {
  for (const pattern of PROVIDERS[provider].prefer) {
    const hit = models.find((m) => pattern.test(m.id));
    if (hit) return hit.id;
  }
  return models[0]?.id ?? null;
}
