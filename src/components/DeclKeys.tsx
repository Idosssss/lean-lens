"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Keyboard steps between the declarations of a file: [ for the previous one, ] for the next.
 * Ignored while typing, and when a modifier is held so browser shortcuts still work.
 */
export function DeclKeys({ prev, next }: { prev: string | null; next: string | null }) {
  const router = useRouter();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      const to = e.key === "[" ? prev : e.key === "]" ? next : null;
      if (!to) return;
      e.preventDefault();
      router.push(to);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prev, next, router]);
  return null;
}
