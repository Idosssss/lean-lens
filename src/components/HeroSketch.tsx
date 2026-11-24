"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

/**
 * The home page's notebook: a pencil writes a theorem by hand, then the same statement types
 * itself out in Lean underneath. It is what Lean Lens does, run backwards. Each Lean line is a
 * real Mathlib statement.
 */

interface Page {
  hand: ReactNode;
  /** Words for screen readers, since the handwriting is decorative markup. */
  says: string;
  lean: string;
  name: string;
}

const PAGES: Page[] = [
  {
    hand: (
      <>
        ∀ n ∈ ℕ, ∃ p ≥ n, <span className="hand-ul">p prime</span>
      </>
    ),
    says: "For every natural number n there is a prime p at least n.",
    lean: "theorem exists_infinite_primes (n : ℕ) : ∃ p, n ≤ p ∧ p.Prime",
    name: "Euclid",
  },
  {
    hand: (
      <>
        √2 ∉ <span className="hand-ul">ℚ</span>
      </>
    ),
    says: "The square root of 2 is irrational.",
    lean: "theorem irrational_sqrt_two : Irrational (√2)",
    name: "Pythagoreans",
  },
  {
    hand: (
      <>
        e<sup>iπ</sup> + 1 = 0
      </>
    ),
    says: "e to the i pi, plus one, is zero.",
    lean: "Complex.exp (π * Complex.I) + 1 = 0",
    name: "Euler",
  },
  {
    hand: (
      <>
        ∑<sub className="hand-sub">k ≤ n</sub> k = <span className="frac"><span>n(n+1)</span><span>2</span></span>
      </>
    ),
    says: "The sum of k for k up to n is n times n plus one over two.",
    lean: "∑ k ∈ Finset.range (n + 1), k = n * (n + 1) / 2",
    name: "Gauss",
  },
];

// Seconds per phase.
const WRITE = 2.4;
const PAUSE = 0.5;
const TYPE_PER_CHAR = 0.035;
const HOLD = 2.6;
const FADE = 0.5;

function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia("(prefers-reduced-motion: reduce)");
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

export function HeroSketch() {
  const still = useReducedMotion();
  const [clock, setClock] = useState({ page: 0, t: 0 });

  useEffect(() => {
    if (still) return;
    let raf = 0;
    let start = performance.now();
    let page = 0;
    let last = 0;
    const tick = (now: number) => {
      const t = (now - start) / 1000;
      last = t;
      const total = WRITE + PAUSE + PAGES[page].lean.length * TYPE_PER_CHAR + HOLD + FADE;
      if (t > total) {
        page = (page + 1) % PAGES.length;
        start = now;
        setClock({ page, t: 0 });
      } else {
        setClock({ page, t });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    // Pause when the tab is hidden; resume where it was.
    const onVis = () => {
      if (document.hidden) cancelAnimationFrame(raf);
      else {
        start = performance.now() - last * 1000;
        raf = requestAnimationFrame(tick);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [still]);

  const p = PAGES[still ? 0 : clock.page];
  const t = still ? 999 : clock.t;
  const typeStart = WRITE + PAUSE;
  const typeEnd = typeStart + p.lean.length * TYPE_PER_CHAR;
  const fadeStart = typeEnd + HOLD;

  // Ease the pen: quick in the middle of the line, slower at the ends, like a hand.
  const raw = Math.min(1, t / WRITE);
  const written = raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2;
  const typed = Math.max(0, Math.min(p.lean.length, Math.floor((t - typeStart) / TYPE_PER_CHAR)));
  const opacity = t > fadeStart ? Math.max(0, 1 - (t - fadeStart) / FADE) : 1;
  const writing = raw < 1;
  const wobble = writing ? Math.sin(t * 38) * 1.6 : 0;

  return (
    <figure className="sketch" aria-label="A theorem written by hand and the same theorem in Lean">
      <div className="sketch-tape" aria-hidden="true" />
      <div className="sketch-paper">
        <div className="sketch-label">
          <span>On paper</span>
          <span className="sketch-who">{p.name}</span>
        </div>
        <div className="sketch-line" style={{ opacity }}>
          <span className="sr-only">{p.says}</span>
          <span className="hand" aria-hidden="true" style={{ clipPath: `inset(-20% ${(1 - written) * 100}% -40% -4%)` }}>
            {p.hand}
          </span>
          <span
            className={`pencil${writing ? " writing" : ""}`}
            aria-hidden="true"
            style={{ left: `${written * 100}%`, transform: `translate(-12px, ${-26 + wobble}px) rotate(${writing ? wobble : 6}deg)` }}
          >
            <Pencil />
          </span>
        </div>

        <svg className="sketch-arrow" viewBox="0 0 120 40" aria-hidden="true" style={{ opacity: t > WRITE ? opacity : 0 }}>
          <path d="M6 8 C 30 34, 70 36, 104 22" pathLength={1} className={t > WRITE ? "draw" : ""} />
          <path d="M96 14 L106 21 L95 28" pathLength={1} className={t > WRITE + 0.3 ? "draw" : ""} />
        </svg>

        <div className="sketch-label">
          <span>In Lean</span>
        </div>
        <pre className="sketch-lean" style={{ opacity }}>
          <code>
            {p.lean.slice(0, typed)}
            <span className={`caret${typed >= p.lean.length ? " idle" : ""}`} aria-hidden="true" />
          </code>
        </pre>
      </div>
    </figure>
  );
}

/** A yellow pencil, tip at the bottom left. */
function Pencil() {
  return (
    <svg width="96" height="64" viewBox="0 0 96 64" aria-hidden="true">
      <g transform="rotate(-32 48 32)">
        <rect x="22" y="25" width="56" height="14" rx="2" fill="#FFC93C" />
        <rect x="22" y="25" width="56" height="4.5" fill="#FFD966" />
        <rect x="22" y="34.5" width="56" height="4.5" fill="#F2B21F" />
        <rect x="76" y="24.5" width="7" height="15" fill="#C7CBD1" />
        <rect x="83" y="24.5" width="9" height="15" rx="3" fill="#F48FB1" />
        <path d="M22 25 L6 32 L22 39 Z" fill="#F5D6A8" />
        <path d="M11 29.8 L6 32 L11 34.2 Z" fill="#2B2B33" />
      </g>
    </svg>
  );
}
