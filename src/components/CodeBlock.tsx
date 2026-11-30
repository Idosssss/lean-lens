"use client";

import { useState, type ReactNode } from "react";
import { leanSpans } from "./LeanSnippet";

export type CodeLang = "lean" | "shell" | "yaml";

/**
 * A titled block of code with a copy button: Lean, a terminal or a YAML file, each coloured.
 * `highlight` marks every occurrence of one word (the module name the reader has to replace).
 */
export function CodeBlock({ code, lang, title, highlight }: { code: string; lang: CodeLang; title: string; highlight?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <figure className={`codeblock codeblock-${lang}`}>
      <figcaption className="codeblock-bar">
        <span className="codeblock-title">{title}</span>
        <button
          type="button"
          className="codeblock-copy"
          aria-label={`Copy ${title}`}
          onClick={() =>
            navigator.clipboard?.writeText(code).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1600);
            })
          }
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </figcaption>
      <pre className="codeblock-body">
        <code>{colour(code, lang, highlight)}</code>
      </pre>
    </figure>
  );
}

function colour(code: string, lang: CodeLang, highlight?: string): ReactNode[] {
  const lines = code.split("\n");
  const paint = (text: string, key: string) => (lang === "lean" ? leanSpans(text, `${key}-`) : lang === "yaml" ? yamlLine(text, key) : shellLine(text, key));
  return lines.flatMap((line, i) => {
    // The word to replace is cut out first, so it is marked whatever colour its line would give it.
    const pieces = highlight ? line.split(highlight) : [line];
    const marked = pieces.flatMap((piece, j) => [
      ...(piece ? paint(piece, `${i}.${j}`) : []),
      ...(j < pieces.length - 1 ? [<mark key={`${i}m${j}`} className="codeblock-mark">{highlight}</mark>] : []),
    ]);
    return i < lines.length - 1 ? [...marked, "\n"] : marked;
  });
}

/** A terminal line: the command, its flags, strings and a trailing comment. */
function shellLine(line: string, i: string): ReactNode[] {
  const hash = line.search(/(^|\s)#/);
  const body = hash >= 0 ? line.slice(0, hash) : line;
  const comment = hash >= 0 ? line.slice(hash) : "";
  const out: ReactNode[] = [];
  body.split(/(\s+)/).forEach((w, k) => {
    if (!w) return;
    if (/^\s+$/.test(w)) out.push(w);
    else if (k === 0 || /^(&&|\|\||\||>|>>)$/.test(body.split(/(\s+)/)[k - 2] ?? "")) out.push(<span key={`${i}c${k}`} className="sh-cmd">{w}</span>);
    else if (/^-/.test(w)) out.push(<span key={`${i}f${k}`} className="sh-flag">{w}</span>);
    else if (/^["']/.test(w)) out.push(<span key={`${i}s${k}`} className="tk-string">{w}</span>);
    else if (/^(>|>>|&&|\|)$/.test(w)) out.push(<span key={`${i}o${k}`} className="sh-op">{w}</span>);
    else out.push(w);
  });
  if (comment) out.push(<span key={`${i}#`} className="tk-comment">{comment}</span>);
  return out;
}

/** A YAML line: keys, list dashes, strings, comments. */
function yamlLine(line: string, i: string): ReactNode[] {
  const t = line.trimStart();
  const indent = line.slice(0, line.length - t.length);
  if (t.startsWith("#")) return [indent, <span key={`${i}#`} className="tk-comment">{t}</span>];
  const m = /^(-\s+)?([\w.-]+)(:)(\s*)(.*)$/.exec(t);
  if (!m) return [indent, t.startsWith("- ") ? <span key={`${i}d`} className="sh-op">- </span> : "", t.startsWith("- ") ? t.slice(2) : t];
  const [, dash = "", key, colon, space, value] = m;
  return [
    indent,
    dash ? <span key={`${i}d`} className="sh-op">{dash}</span> : "",
    <span key={`${i}k`} className="yaml-key">{key}</span>,
    colon,
    space,
    value ? <span key={`${i}v`} className={/^["']/.test(value) ? "tk-string" : "yaml-val"}>{value}</span> : "",
  ];
}
