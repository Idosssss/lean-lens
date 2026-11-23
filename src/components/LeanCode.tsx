"use client";

import { useMemo } from "react";
import { segmentLines } from "@/lib/lean/highlight";

export interface CodeRange {
  start: number;
  end: number;
  id: number;
}

/**
 * Lean source with line numbers. `ranges` are spans linked to pieces of mathematics; the
 * ones in `active` are drawn in the link hue, which is the screen's one data colour.
 */
export function LeanCode({
  source,
  firstLine,
  ranges = [],
  active = [],
  onHover,
  label,
}: {
  source: string;
  firstLine: number;
  ranges?: CodeRange[];
  active?: number[];
  onHover?: (id: number | null) => void;
  label?: string;
}) {
  const lines = useMemo(() => segmentLines(source.replace(/\s+$/, ""), ranges), [source, ranges]);
  const activeSet = new Set(active);
  return (
    <pre className="code" aria-label={label} onMouseLeave={() => onHover?.(null)}>
      {lines.map((segs, i) => (
        <div className="code-line" key={i}>
          <span className="ln">{firstLine + i}</span>
          <span className="lc">
            {segs.length === 0 ? " " : null}
            {segs.map((s, k) => {
              const hl = s.marks.some((m) => activeSet.has(m));
              const cls = [s.cls !== "plain" ? `tk-${s.cls}` : "", hl ? "hl" : ""].filter(Boolean).join(" ");
              return (
                <span
                  key={k}
                  className={cls || undefined}
                  onMouseEnter={s.marks.length && onHover ? () => onHover(s.marks[s.marks.length - 1]) : undefined}
                >
                  {s.text}
                </span>
              );
            })}
          </span>
        </div>
      ))}
    </pre>
  );
}
