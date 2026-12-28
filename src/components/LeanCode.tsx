"use client";

import { own } from "@/lib/lean/table";
import Link from "next/link";
import { useMemo, type ReactNode } from "react";
import { isName, segmentLines } from "@/lib/lean/highlight";
import { GLOSSARY, GLOSSARY_NAMES } from "@/lib/lean/glossary";
import type { CodeLink } from "@/lib/links";
import { CodeTip } from "./CodeTip";

export interface CodeRange {
  start: number;
  end: number;
  id: number;
}

/**
 * Lean source with line numbers. `ranges` are spans linked to pieces of mathematics; the ones in
 * `active` are drawn in the link hue. Names in `links` become links, and keywords, tactics and
 * symbols explain themselves on hover.
 */
export function LeanCode({
  source,
  firstLine,
  ranges = [],
  active = [],
  onHover,
  label,
  links,
  marked,
  onLineClick,
}: {
  source: string;
  firstLine: number;
  ranges?: CodeRange[];
  active?: number[];
  onHover?: (id: number | null) => void;
  label?: string;
  links?: Record<string, CodeLink>;
  /** Line numbers to tint, e.g. the lines a shared link points at. */
  marked?: { from: number; to: number } | null;
  /** Clicking a line number, e.g. to ask about that line. */
  onLineClick?: (line: number, text: string) => void;
}) {
  const trimmed = source.replace(/\s+$/, "");
  const lines = useMemo(() => segmentLines(trimmed, ranges), [trimmed, ranges]);
  const rawLines = useMemo(() => trimmed.split("\n"), [trimmed]);
  const activeSet = new Set(active);
  return (
    <CodeTip>
      <pre className="code" aria-label={label} onMouseLeave={() => onHover?.(null)}>
        {lines.map((segs, i) => {
          const n = firstLine + i;
          const isMarked = !!marked && n >= marked.from && n <= marked.to;
          return (
            <div className={`code-line${isMarked ? " marked" : ""}`} key={i}>
              {onLineClick ? (
                <button type="button" className="ln ln-btn" onClick={() => onLineClick(n, rawLines[i] ?? "")} aria-label={`Ask about line ${n}`}>
                  {n}
                </button>
              ) : (
                <span className="ln">{n}</span>
              )}
              <span className="lc">
                {segs.length === 0 ? " " : null}
                {segs.map((s, k) => renderSegment(s, k, activeSet, links, onHover))}
              </span>
            </div>
          );
        })}
      </pre>
    </CodeTip>
  );
}

export function renderSegment(
  s: { text: string; cls: string; marks: number[] },
  k: number,
  activeSet: Set<number>,
  links: Record<string, CodeLink> | undefined,
  onHover?: (id: number | null) => void,
): ReactNode {
  const hl = s.marks.some((m) => activeSet.has(m));
  // Code tied to a piece of mathematics is underlined faintly, and fully when that piece is pointed at.
  const cls = [s.cls !== "plain" && s.cls !== "ident" ? `tk-${s.cls}` : "", s.marks.length ? "lnk" : "", hl ? "hl" : ""].filter(Boolean).join(" ");
  const enter = s.marks.length && onHover ? () => onHover(s.marks[s.marks.length - 1]) : undefined;
  const word = s.text.replace(/\.+$/, "");
  const link = isName(s.cls) ? own(links, word) : undefined;
  if (link) {
    return (
      // No prefetch: a file has hundreds of names, and each prefetch would run a search or render a page nobody asked for.
      <Link key={k} href={link.href} prefetch={false} className={`${cls} tk-link tk-link-${link.kind}`.trim()} data-tip={link.tip} onMouseEnter={enter}>
        {s.text}
      </Link>
    );
  }
  const gloss = s.cls === "kw" || s.cls === "sym" || s.cls === "sorry" || (isName(s.cls) && GLOSSARY_NAMES.has(s.text)) || s.cls === "tactic" ? GLOSSARY[s.text] : undefined;
  return (
    <span key={k} className={[cls, gloss ? "tk-gloss" : ""].filter(Boolean).join(" ") || undefined} data-tip={gloss} onMouseEnter={enter}>
      {s.text}
    </span>
  );
}
