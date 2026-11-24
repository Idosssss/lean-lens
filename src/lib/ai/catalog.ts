/** Client-safe facts about each AI provider. */

export type Provider = "anthropic" | "openai" | "google";
export const PROVIDER_IDS: Provider[] = ["anthropic", "openai", "google"];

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
    prefer: [/^gemini-[\d.]+-pro$/, /^gemini-.*pro/, /^gemini-[\d.]+-flash$/],
    keyHint: "AIza…",
    keyUrl: "https://aistudio.google.com/apikey",
  },
};

export function isProvider(v: unknown): v is Provider {
  return v === "anthropic" || v === "openai" || v === "google";
}
