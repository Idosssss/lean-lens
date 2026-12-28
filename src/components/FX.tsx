"use client";

import { useEffect } from "react";

/** Cards that get the pointer light (effects.css, "The pointer light"). */
const LIT = ".card, .home-card, .home-list, .case-chip, .trust-step, .paste-decl, .fr-card, .example-card, .study-more-card";
/** Cards that also lean toward the pointer (effects.css, "Cards lift and lean"). */
const TILT = ".home-card, .case-chip, .trust-step";
/** The most a card leans, in degrees. Small on purpose: it should feel alive, not swing. */
const MAX_TILT = 3;
/** Main buttons drift toward the pointer by at most this many pixels (revamp.css, "Controls with thickness"). */
const MAX_PULL = 4;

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
    let pulled: HTMLElement | null = null;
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
      // Magnetic main buttons: a few pixels toward the pointer while it is over them.
      const btn = (target?.closest(".btn-primary:not(:disabled)") as HTMLElement | null) ?? null;
      if (btn !== pulled) {
        pulled?.style.removeProperty("--bx");
        pulled?.style.removeProperty("--by");
        pulled = btn;
      }
      if (btn) {
        const r = btn.getBoundingClientRect();
        const dx = ((e.clientX - r.left) / r.width - 0.5) * 2;
        const dy = ((e.clientY - r.top) / r.height - 0.5) * 2;
        btn.style.setProperty("--bx", `${(dx * MAX_PULL).toFixed(1)}px`);
        btn.style.setProperty("--by", `${(dy * MAX_PULL * 0.6).toFixed(1)}px`);
      }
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
      pulled?.style.removeProperty("--bx");
      pulled?.style.removeProperty("--by");
      lit = tilted = pulled = null;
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

  // Figures count up from zero the first time they scroll into view ("9,348", "90%").
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    const FIGURE = /^(\d{1,3}(?:,\d{3})*|\d+)(\.\d+)?(%?)$/;
    // Streamed figures arrive as HTML before React takes them over; changing their text then makes
    // hydration fail (React error 418). React marks an element it owns with a __reactFiber$ key.
    const hydrated = (el: Element) => Object.keys(el).some((k) => k.startsWith("__reactFiber$"));
    const run = (el: Element, tries = 0) => {
      if (!hydrated(el)) {
        if (tries < 300) requestAnimationFrame(() => run(el, tries + 1));
        return;
      }
      // Only a lone text node is animated, and only its value: React keeps its own node.
      const node = el.firstChild;
      if (!node || node !== el.lastChild || node.nodeType !== Node.TEXT_NODE) return;
      const text = node.nodeValue?.trim() ?? "";
      const m = FIGURE.exec(text);
      if (!m) return;
      const target = Number(m[1].replace(/,/g, "") + (m[2] ?? ""));
      const decimals = m[2] ? m[2].length - 1 : 0;
      if (!(target > 0)) return;
      const start = performance.now();
      const step = (now: number) => {
        if (node.parentNode !== el) return; // replaced by a re-render: leave it alone
        const t = Math.min(1, (now - start) / 900);
        const v = target * (1 - Math.pow(1 - t, 3));
        node.nodeValue = t < 1 ? v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + m[3] : text;
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };
    // A figure React has not taken over yet must keep its text, or React finds a mismatch and draws the page again.
    const whenReady = (el: Element, tries = 0) => {
      if (Object.keys(el).some((k) => k.startsWith("__react"))) run(el);
      else if (tries < 300 && el.isConnected) requestAnimationFrame(() => whenReady(el, tries + 1));
    };
    const seen = new WeakSet<Element>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { io.unobserve(e.target); whenReady(e.target); }
    }, { threshold: 0.6 });
    const scan = () => document.querySelectorAll(".kpi-value").forEach((el) => {
      if (!seen.has(el)) { seen.add(el); io.observe(el); }
    });
    // Figures stream in after the page (Suspense), so look again when the page changes.
    let pending = 0;
    const mo = new MutationObserver(() => { if (!pending) pending = requestAnimationFrame(() => { pending = 0; scan(); }); });
    scan();
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { io.disconnect(); mo.disconnect(); if (pending) cancelAnimationFrame(pending); };
  }, []);
  return null;
}
