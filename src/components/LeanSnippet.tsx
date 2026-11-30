import type { ReactNode } from "react";
import { tokenize } from "@/lib/lean/highlight";

/**
 * Lean coloured the same way as every code view on the site (the `tk-*` classes), for short
 * pieces shown outside a full code view: a flawed line, a search result, an AI suggestion.
 * Works in server and client components alike: it only splits text into spans.
 */
export function leanSpans(code: string, keyPrefix = ""): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0;
  for (const t of tokenize(code)) {
    if (t.start > at) out.push(code.slice(at, t.start));
    const cls = t.cls === "plain" || t.cls === "ident" ? undefined : `tk-${t.cls}`;
    out.push(
      cls ? (
        <span key={`${keyPrefix}${t.start}`} className={cls}>
          {code.slice(t.start, t.end)}
        </span>
      ) : (
        code.slice(t.start, t.end)
      ),
    );
    at = t.end;
  }
  if (at < code.length) out.push(code.slice(at));
  return out;
}

/** Inline (`<code>`) or as a block (`<pre>`), coloured. */
export function LeanSnippet({ code, block, className }: { code: string; block?: boolean; className?: string }) {
  if (block) {
    return (
      <pre className={["lean-snippet", "lean-snippet-block", className].filter(Boolean).join(" ")}>
        <code>{leanSpans(code)}</code>
      </pre>
    );
  }
  return <code className={["lean-snippet", className].filter(Boolean).join(" ")}>{leanSpans(code)}</code>;
}
