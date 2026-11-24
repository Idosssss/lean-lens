"use client";

import { useRef, useState, type ReactNode } from "react";
import { MathText } from "./MathText";

/**
 * One floating tooltip for a whole code block: any child with `data-tip` shows it on hover or focus.
 * Fixed positioning keeps it outside the code's scroll box, which would otherwise clip it.
 */
export function CodeTip({ children }: { children: ReactNode }) {
  const [tip, setTip] = useState<{ text: string; x: number; y: number; below: boolean } | null>(null);
  const current = useRef<Element | null>(null);

  const show = (target: EventTarget | null) => {
    const el = target instanceof Element ? target.closest("[data-tip]") : null;
    if (el === current.current) return;
    current.current = el;
    const text = el?.getAttribute("data-tip");
    if (!el || !text) return setTip(null);
    const r = el.getBoundingClientRect();
    const below = r.top < 120;
    setTip({ text, x: Math.min(Math.max(r.left, 12), window.innerWidth - 332), y: below ? r.bottom + 8 : r.top - 8, below });
  };

  return (
    <div
      className="tip-host"
      onMouseOver={(e) => show(e.target)}
      onFocus={(e) => show(e.target)}
      onMouseLeave={() => {
        current.current = null;
        setTip(null);
      }}
      onScroll={() => setTip(null)}
    >
      {children}
      {tip && (
        <div role="tooltip" className={`tip${tip.below ? " below" : ""}`} style={{ left: tip.x, top: tip.y }}>
          <MathText text={tip.text} />
        </div>
      )}
    </div>
  );
}
