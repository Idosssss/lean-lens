"use client";

import { useState } from "react";

/** A reading as LaTeX: links become their words, bullets an itemize, `code` \texttt. */
export function readingTex(text: string): string {
  const out: string[] = [];
  let list = false;
  for (const line of text.replace(/⟦([^|⟧]*)\|[^⟧]*⟧/g, "$1").replace(/`([^`]+)`/g, (_, c: string) => `\\texttt{${c.replace(/[_&%#]/g, "\\$&")}}`).split("\n")) {
    const item = line.startsWith("• ");
    if (item !== list) out.push(item ? "\\begin{itemize}" : "\\end{itemize}");
    list = item;
    out.push(item ? `  \\item ${line.slice(2)}` : line);
  }
  if (list) out.push("\\end{itemize}");
  return out.join("\n");
}

/**
 * Copies a statement as LaTeX, ready to paste into a paper: a theorem environment with the Lean
 * name in a comment, so the source can always be found again.
 */
export function CopyTex({ statement, name, kind }: { statement: string; name: string; kind: string }) {
  const [done, setDone] = useState<"idle" | "ok" | "fail">("idle");
  const env = kind === "lemma" ? "lemma" : kind === "theorem" || kind === "example" ? "theorem" : "definition";
  const tex = `% Lean: ${name}\n\\begin{${env}}\n${statement.trim()}\n\\end{${env}}\n`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(tex);
      setDone("ok");
    } catch {
      // Some browsers and embedded views refuse the clipboard API; the old way still works there.
      setDone(copyByTextarea(tex) ? "ok" : "fail");
    }
    setTimeout(() => setDone("idle"), 1600);
  };
  return (
    <button type="button" className="copy-tex" onClick={copy} title="Copy this statement as LaTeX" aria-live="polite">
      {done === "ok" ? "Copied" : done === "fail" ? "Copy failed" : "Copy LaTeX"}
    </button>
  );
}

function copyByTextarea(text: string): boolean {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}
