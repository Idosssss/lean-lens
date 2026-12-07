"use client";

import katex from "katex";
import { useLayoutEffect, useMemo, useRef, useState } from "react";

/**
 * Text with $inline$ and $$display$$ LaTeX, rendered with KaTeX. Models sometimes write characters
 * that are special in LaTeX (`#`, `%`, a stray `&`), which KaTeX shows as a red error. Those are
 * escaped and retried; anything still unreadable is shown quietly as its source, never in red.
 */
export function MathText({ text, className }: { text: string; className?: string }) {
  // The server already drew these formulas into the page. Drawing every one again while the page
  // hydrates changes nothing and costs ~0.1 s on a large file (more on a phone), so the first render
  // in the browser leaves the server's HTML in place. If there was none (a fresh mount), the layout
  // effect draws it before the browser paints.
  const [initial] = useState(() => (typeof window === "undefined" ? null : text));
  const html = useMemo(() => (text === initial ? "" : render(text)), [text, initial]);
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && html === "" && text && el.innerHTML === "") el.innerHTML = render(text);
  }, [html, text]);
  return <span ref={ref} className={className} dangerouslySetInnerHTML={{ __html: html }} suppressHydrationWarning />;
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

/**
 * Undo LaTeX commands mangled by decoding JSON one time too many: "\\neq" arrives as a newline and
 * "eq", "\\frac" as a form feed and "rac", "\\beta" as a backspace and "eta". Without this, the
 * formula breaks and every later $ pairs with the wrong partner (seen in LeanSearch statements).
 * Form feed, backspace and vertical tab never belong in prose, so they are restored anywhere;
 * a newline or tab only inside $...$, where a real one followed by a letter does not occur.
 */
export function restoreEscapes(text: string): string {
  const CTRL: Record<string, string> = { "\n": "\\n", "\t": "\\t", "\r": "\\r", "\f": "\\f", "\b": "\\b", "\v": "\\v" };
  let t = text.replace(/[\f\b\v](?=[a-zA-Z])/g, (c) => CTRL[c]);
  t = t.replace(/\$[^$]*\$/g, (span) => span.replace(/[\n\t\r](?=[a-zA-Z])/g, (c) => CTRL[c]));
  return t;
}

export function render(raw: string): string {
  const text = restoreEscapes(raw);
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
