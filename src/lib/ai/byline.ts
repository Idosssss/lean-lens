/** "Gemini (gemini-2.5-flash)", noting when Lean Lens answered with another model than the reader's. */
export function byline(
  meta: { provider?: string; model?: string; switchedFrom?: string; temporary?: boolean; shared?: boolean; prepared?: boolean } | undefined,
): string {
  if (!meta?.provider) return "AI";
  const base = meta.model ? `${meta.provider} (${meta.model})` : meta.provider;
  if (meta.prepared) return `${base}, prepared in advance for this example`;
  if (meta.shared) return `${base}, for an earlier reader of this commit`;
  if (!meta.switchedFrom) return base;
  return meta.temporary
    ? `${base}; ${meta.switchedFrom} was overloaded, so this answer used ${meta.model}`
    : `${base}; ${meta.switchedFrom} did not answer with your key, so your account now uses ${meta.model}`;
}
