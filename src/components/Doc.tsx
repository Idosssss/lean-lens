import { Fragment, type ReactNode } from "react";
import { MathText } from "./MathText";

/**
 * Lean doc comments are Markdown with LaTeX. This renders the small part of it that
 * docstrings use (paragraphs, bullet lists, `code`, **bold**, *italic*, $math$) as React
 * elements, so no HTML from a repository ever reaches the page.
 */
export function Inline({ text: raw }: { text: string }): ReactNode {
  // Plain readings mark names as ⟦label|Name⟧; where no links are at hand, the label alone is shown.
  const text = raw.includes("⟦") ? raw.replace(/⟦([^|⟧]*)\|[^⟧]*⟧/g, "$1") : raw;
  const out: ReactNode[] = [];
  const re = /`([^`]+)`|\*\*([^*]+)\*\*|(?<![\p{L}\p{N}])\*([^*\s][^*]*?)\*(?![\p{L}\p{N}])|\[([^\]]+)\]\((https?:\/\/[^)\s]+|#[\w-]+)\)/gu;
  let last = 0;
  let k = 0;
  const plain = (s: string) => {
    if (!s) return;
    out.push(s.includes("$") ? <MathText key={k++} text={s} /> : <Fragment key={k++}>{s}</Fragment>);
  };
  for (const m of text.matchAll(re)) {
    plain(text.slice(last, m.index));
    if (m[1] !== undefined) out.push(<code key={k++}>{m[1]}</code>);
    else if (m[2] !== undefined) out.push(<strong key={k++}>{m[2]}</strong>);
    else if (m[3] !== undefined) out.push(<em key={k++}>{m[3]}</em>);
    else if (m[4] !== undefined && m[5].startsWith("#"))
      // A reference inside the page, like the paper view's "Lemma 3".
      out.push(
        <a key={k++} href={m[5]} className="paper-ref">
          {m[4]}
        </a>,
      );
    else if (m[4] !== undefined)
      out.push(
        <a key={k++} href={m[5]} target="_blank" rel="noreferrer" style={{ textDecoration: "underline", textUnderlineOffset: 2 }}>
          {m[4]}
        </a>,
      );
    last = (m.index ?? 0) + m[0].length;
  }
  plain(text.slice(last));
  return <>{out}</>;
}

export function Doc({ text, max }: { text: string; max?: number }) {
  let src = text.replace(/\r/g, "");
  if (max && src.length > max) src = src.slice(0, max).replace(/\s+\S*$/, "") + " …";
  const blocks = src.split(/\n\s*\n/);
  return (
    <div className="doc">
      {blocks.map((b, i) => {
        const lines = b.split("\n");
        if (lines.every((l) => /^\s*[*-]\s+/.test(l) || /^\s{2,}\S/.test(l)) && /^\s*[*-]\s+/.test(lines[0])) {
          const items: string[] = [];
          for (const l of lines) {
            if (/^\s*[*-]\s+/.test(l)) items.push(l.replace(/^\s*[*-]\s+/, ""));
            else items[items.length - 1] += " " + l.trim();
          }
          return (
            <ul key={i}>
              {items.map((it, j) => (
                <li key={j}>
                  <Inline text={it} />
                </li>
              ))}
            </ul>
          );
        }
        const heading = /^#{1,6}\s+(.*)$/.exec(lines[0]);
        if (heading && lines.length === 1)
          return (
            <p key={i} style={{ fontWeight: 600 }}>
              <Inline text={heading[1]} />
            </p>
          );
        return (
          <p key={i}>
            <Inline text={lines.map((l) => l.replace(/^#{1,6}\s+/, "").trim()).join(" ")} />
          </p>
        );
      })}
    </div>
  );
}
