"use client";

import katex from "katex";
import { useMemo } from "react";

/**
 * Text with $inline$ and $$display$$ LaTeX, rendered with KaTeX. Models sometimes write characters
 * that are special in LaTeX (`#`, `%`, a stray `&`), which KaTeX shows as a red error. Those are
 * escaped and retried; anything still unreadable is shown quietly as its source, never in red.
 */
export function MathText({ text, className }: { text: string; className?: string }) {
  const html = useMemo(() => render(text), [text]);
  return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Escape LaTeX's special characters when they are meant literally (not already escaped). */
export function repairTex(tex: string): string {
  let t = tex.replace(/(^|[^\\])#/g, "$1\\#").replace(/(^|[^\\])%/g, "$1\\%");
  // `&` only means something inside aligned/matrix environments.
  if (!/\\begin\{/.test(t)) t = t.replace(/(^|[^\\])&/g, "$1\\&");
  return t;
}

function tryKatex(tex: string, display: boolean): string | null {
  try {
    return katex.renderToString(tex, { displayMode: display, throwOnError: true, strict: "ignore", trust: false, output: "htmlAndMathml" });
  } catch {
    return null;
  }
}

/** Plain text between formulas: escaped, with `backticks` shown as code, as models often write Lean names. */
function textHtml(s: string): string {
  return escapeHtml(s).replace(/`([^`\n]+)`/g, '<code class="tx-code">$1</code>');
}

export function render(text: string): string {
  const out: string[] = [];
  const re = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$|\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    const i = m.index ?? 0;
    out.push(textHtml(text.slice(last, i)));
    const display = m[1] !== undefined || m[4] !== undefined;
    const tex = m[1] ?? m[2] ?? m[3] ?? m[4] ?? "";
    // A bare % would silently comment out the rest of the formula, so it is escaped up front.
    const first = tex.replace(/(^|[^\\])%/g, "$1\\%");
    out.push(tryKatex(first, display) ?? tryKatex(repairTex(tex), display) ?? `<code class="tex-fallback">${escapeHtml(tex)}</code>`);
    last = i + m[0].length;
  }
  out.push(textHtml(text.slice(last)));
  return out.join("");
}
