"use client";

import { useEffect } from "react";

/** Cards that get the pointer light (effects.css, "The pointer light"). */
const LIT = ".card, .home-card, .home-list, .case-chip, .trust-step";
/** Cards that also lean toward the pointer (effects.css, "Cards lift and lean"). */
const TILT = ".home-card, .case-chip, .trust-step";
/** The most a card leans, in degrees. Small on purpose: it should feel alive, not swing. */
const MAX_TILT = 3;

/**
 * One listener for the whole site that places the pointer light and the lean. It only writes CSS
 * variables on the card under the pointer (never React state), so nothing re-renders while the
 * mouse moves, and it works for cards that appear after a navigation without registering them.
 * Does nothing on touch screens or when the system asks for reduced motion.
 */
export function FX() {
  useEffect(() => {
    if (!matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let lit: HTMLElement | null = null;
    let tilted: HTMLElement | null = null;
    let frame = 0;
    let last: PointerEvent | null = null;

    const reset = (el: HTMLElement | null, tilt: boolean) => {
      if (!el) return;
      if (tilt) {
        el.style.removeProperty("--rx");
        el.style.removeProperty("--ry");
      } else {
        el.style.removeProperty("--mx");
        el.style.removeProperty("--my");
      }
    };

    const paint = () => {
      frame = 0;
      const e = last;
      if (!e) return;
      const target = e.target instanceof Element ? e.target : null;
      const card = (target?.closest(LIT) as HTMLElement | null) ?? null;
      if (card !== lit) {
        reset(lit, false);
        lit = card;
      }
      if (card) {
        const r = card.getBoundingClientRect();
        card.style.setProperty("--mx", `${e.clientX - r.left}px`);
        card.style.setProperty("--my", `${e.clientY - r.top}px`);
      }
      if (still) return;
      const lean = (target?.closest(TILT) as HTMLElement | null) ?? null;
      if (lean !== tilted) {
        reset(tilted, true);
        tilted = lean;
      }
      if (lean) {
        const r = lean.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        lean.style.setProperty("--ry", `${(x * 2 * MAX_TILT).toFixed(2)}deg`);
        lean.style.setProperty("--rx", `${(-y * 2 * MAX_TILT).toFixed(2)}deg`);
      }
    };

    const move = (e: PointerEvent) => {
      last = e;
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const leave = () => {
      reset(lit, false);
      reset(tilted, true);
      lit = tilted = null;
    };

    document.addEventListener("pointermove", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      document.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", leave);
      if (frame) cancelAnimationFrame(frame);
      leave();
    };
  }, []);
  return null;
}
