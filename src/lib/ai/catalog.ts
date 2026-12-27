/** Client-safe facts about each AI provider. */

export type Provider = "anthropic" | "openai" | "google" | "openrouter";
export const PROVIDER_IDS: Provider[] = ["openrouter", "google", "anthropic", "openai"];

export const PROVIDERS: Record<
  Provider,
  { label: string; company: string; defaultModel: string; prefer: RegExp[]; keyHint: string; keyUrl: string }
> = {
  anthropic: {
    label: "Claude",
    company: "Anthropic",
    defaultModel: "claude-opus-5-5",
    prefer: [/^claude-opus-5-5$/, /^claude-opus/, /^claude-sonnet/],
    keyHint: "sk-ant-…",
    keyUrl: "https://console.anthropic.com/settings/keys",
  },
  openai: {
    label: "ChatGPT",
    company: "OpenAI",
    defaultModel: "",
    // Prefer the newest general model the key has; the list is sorted newest first.
    prefer: [/^gpt-\d+(\.\d+)?$/, /^gpt-/],
    keyHint: "sk-…",
    keyUrl: "https://platform.openai.com/api-keys",
  },
  google: {
    label: "Gemini",
    company: "Google",
    defaultModel: "",
    // Flash first: it works on free keys, where the Pro models often have no quota.
    // Readers with a paid key can switch to Pro in their account.
    prefer: [/^gemini-[\d.]+-flash$/, /^gemini-[\d.]+-flash-lite$/, /^gemini-[\d.]+-pro$/, /^gemini-/],
    keyHint: "AIza…",
    keyUrl: "https://aistudio.google.com/apikey",
  },
  openrouter: {
    label: "Free AI",
    company: "OpenRouter",
    // A router over the free models of the day: it picks one that can return the shape we ask for.
    defaultModel: "openrouter/free",
    prefer: [/^openrouter\/free$/, /:free$/],
    keyHint: "sk-or-…",
    keyUrl: "https://openrouter.ai/settings/keys",
  },
};

/** The company a key comes from, by its prefix; null when it cannot be told, so the reader is asked. A key is never tried with a guess. */
export function detectProvider(key: string): Provider | null {
  const k = key.trim();
  if (/^sk-ant-/.test(k)) return "anthropic";
  if (/^sk-or-/.test(k)) return "openrouter";
  if (/^sk-/.test(k)) return "openai";
  if (/^AIza/.test(k)) return "google";
  return null;
}

export function isProvider(v: unknown): v is Provider {
  return typeof v === "string" && (PROVIDER_IDS as string[]).includes(v);
}
