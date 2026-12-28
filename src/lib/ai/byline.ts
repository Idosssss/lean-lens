/** "Gemini" or "Claude": the provider a reader knows, not the model id; noting when Lean Lens answered with another model than the reader's. */
export function byline(
  meta: { provider?: string; model?: string; switchedFrom?: string; temporary?: boolean; shared?: boolean; prepared?: boolean; saved?: boolean; tokens?: number } | undefined,
): string {
  if (!meta?.provider) return "AI";
  const base = meta.provider;
  const cost = meta.tokens ? ` · ${meta.tokens.toLocaleString("en-US")} tokens` : "";
  if (meta.prepared) return `${base}, prepared in advance for this example`;
  if (meta.saved) return `${base}, written in advance and kept while the Lean stays the same`;
  if (meta.shared) return `${base}, for an earlier reader of this commit`;
  if (!meta.switchedFrom) return base + cost;
  return meta.temporary
    ? `${base}; ${meta.switchedFrom} was overloaded, so this answer used ${meta.model}${cost}`
    : `${base}; ${meta.switchedFrom} did not answer with your key, so your account now uses ${meta.model}${cost}`;
}
