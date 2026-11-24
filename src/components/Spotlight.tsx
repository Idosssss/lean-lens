"use client";

import type { ReactNode } from "react";

/**
 * A soft light that follows the pointer across a card. It only sets two CSS variables; the glow
 * itself is CSS (`.spotlight::before`), so there is no re-render while the mouse moves.
 */
export function Spotlight({ children, className = "", as: Tag = "div" }: { children: ReactNode; className?: string; as?: "div" | "section" }) {
  return (
    <Tag
      className={`spotlight ${className}`}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
        e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
      }}
    >
      {children}
    </Tag>
  );
}
