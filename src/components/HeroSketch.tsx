"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { TOUR_HREF } from "@/lib/examples";

/**
 * The home page's one moving thing: a pencil writes a theorem on paper, then a screen beside it
 * types the same statement in Lean. When both are written, pointing at a piece of the handwriting
 * lights the Lean that says it. The tabs below choose a theorem. Each Lean line is a real Mathlib
 * statement.
 */

interface Piece {
  hand: ReactNode;
  /** The exact substring of `lean` that says this piece. */
  lean: string;
}

interface Page {
  name: string;
  pieces: Piece[];
  /** Words for screen readers, since the handwriting is decorative markup. */
  says: string;
  lean: string;
  /** One thing a reader of the Lean should notice. */
  note: string;
}

const PAGES: Page[] = [
  {
    name: "Euclid",
    pieces: [
      { hand: "∀ n, ", lean: "(n : ℕ)" },
      { hand: "∃ p ≥ n, ", lean: "∃ p, n ≤ p" },
      { hand: "p prime", lean: "p.Prime" },
    ],
    says: "For every natural number n there is a prime p at least n.",
    lean: "theorem exists_infinite_primes (n : ℕ) :\n    ∃ p, n ≤ p ∧ p.Prime",
    note: "Lean says n ≤ p: at least n, not bigger than n.",
  },
  {
    name: "√2",
    pieces: [
      { hand: "√2 ", lean: "(√2)" },
      { hand: "∉ ℚ", lean: "Irrational" },
    ],
    says: "The square root of 2 is irrational.",
    lean: "theorem irrational_sqrt_two :\n    Irrational (√2)",
    note: "Irrational x: a real number that is not a rational one.",
  },
  {
    name: "Euler",
    pieces: [
      { hand: <>e<sup>i<HandPi /></sup></>, lean: "Complex.exp (π * Complex.I)" },
      { hand: " + 1 = 0", lean: "+ 1 = 0" },
    ],
    says: "e to the i pi, plus one, is zero.",
    lean: "theorem euler :\n    Complex.exp (π * Complex.I) + 1 = 0",
    note: "e^z is Complex.exp z, and i is Complex.I.",
  },
  {
    name: "Gauss",
    pieces: [
      { hand: <>∑<sub className="hand-sub">k≤n</sub> k</>, lean: "∑ k ∈ Finset.range (n + 1), k" },
      { hand: <> = <span className="frac"><span>n(n+1)</span><span>2</span></span></>, lean: "n * (n + 1) / 2" },
    ],
    says: "The sum of k for k up to n is n times n plus one over two.",
    lean: "theorem gauss (n : ℕ) :\n    ∑ k ∈ Finset.range (n + 1), k\n      = n * (n + 1) / 2",
    note: "On ℕ, / rounds down. Harmless here: n(n+1) is even.",
  },
];

// Seconds per phase.
const WRITE = 1.5;
const PAUSE = 0.25;
const TYPE_PER_CHAR = 0.011;
const HOLD = 5;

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

const writtenBy = (p: Page) => WRITE + PAUSE + p.lean.length * TYPE_PER_CHAR;

/** The Lean text cut into plain runs and the runs a piece of handwriting points at. */
function runs(p: Page): { text: string; piece: number | null }[] {
  const marks = p.pieces
    .map((x, i) => ({ i, at: p.lean.indexOf(x.lean), len: x.lean.length }))
    .filter((m) => m.at >= 0)
    .sort((a, b) => a.at - b.at);
  const out: { text: string; piece: number | null }[] = [];
  let pos = 0;
  for (const m of marks) {
    if (m.at > pos) out.push({ text: p.lean.slice(pos, m.at), piece: null });
    out.push({ text: p.lean.slice(m.at, m.at + m.len), piece: m.i });
    pos = m.at + m.len;
  }
  out.push({ text: p.lean.slice(pos), piece: null });
  return out;
}

export function HeroSketch() {
  const still = useReducedMotion();
  const [clock, setClock] = useState({ page: 0, t: 0 });
  const [on, setOn] = useState<number | null>(null);
  // Pointing at the sketch holds the current theorem; choosing one stops the rotation.
  const [held, setHeld] = useState(false);
  const [chosen, setChosen] = useState(false);
  const frozen = useRef(false);
  useEffect(() => {
    frozen.current = held || chosen;
  }, [held, chosen]);

  // The clock is wall time since the page began, so a slow frame never slows the writing down.
  const startedAt = useRef(0);
  const page = useRef(0);
  useEffect(() => {
    if (still) return;
    let raf = 0;
    let hiddenAt = 0;
    startedAt.current = performance.now();
    const tick = (now: number) => {
      let t = (now - startedAt.current) / 1000;
      const end = writtenBy(PAGES[page.current]);
      if (frozen.current && t > end) {
        startedAt.current = now - end * 1000;
        t = end;
      } else if (t > end + HOLD) {
        page.current = (page.current + 1) % PAGES.length;
        startedAt.current = now;
        t = 0;
      }
      // Once everything is written nothing moves, so stop re-rendering until the next theorem.
      const shown = Math.min(t, end);
      setClock((c) => (c.page === page.current && c.t === shown ? c : { page: page.current, t: shown }));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const onVis = () => {
      if (document.hidden) {
        hiddenAt = performance.now();
        cancelAnimationFrame(raf);
      } else {
        if (hiddenAt) startedAt.current += performance.now() - hiddenAt;
        raf = requestAnimationFrame(tick);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [still]);

  const choose = (i: number) => {
    setChosen(true);
    setOn(null);
    page.current = i;
    startedAt.current = performance.now();
    setClock({ page: i, t: 0 });
  };

  const p = PAGES[clock.page];
  const t = still ? 999 : clock.t;
  const raw = Math.min(1, t / WRITE);
  const written = raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2;
  const typed = t >= writtenBy(p) ? p.lean.length : Math.max(0, Math.min(p.lean.length, Math.floor((t - WRITE - PAUSE) / TYPE_PER_CHAR + 1e-6)));
  const done = typed >= p.lean.length;
  const writing = raw < 1;
  const wobble = writing ? Math.sin(t * 38) * 1.6 : 0;

  const shown: { text: string; piece: number | null }[] = [];
  for (let i = 0, left = typed, all = runs(p); i < all.length; left -= all[i].text.length, i++)
    shown.push({ ...all[i], text: all[i].text.slice(0, Math.max(0, left)) });

  const point = (i: number | null) => done && setOn(i);

  return (
    <figure
      className="sketch"
      aria-label="A theorem written by hand and the same theorem in Lean"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => {
        setHeld(false);
        setOn(null);
      }}
    >
      <div className="sketch-stage">
        <div className="sketch-paper">
          <div className="sketch-tape" aria-hidden="true" />
          <span className="sketch-label">
            On paper <span className="sketch-who">{p.name}</span>
          </span>
          <div className="sketch-line">
            <span className="sr-only">{p.says}</span>
            <span className="hand" aria-hidden="true" style={{ clipPath: written >= 1 ? "none" : `inset(-30% ${(1 - written) * 100}% -40% -8%)` }}>
              {p.pieces.map((x, i) => (
                <span key={i} className={`hand-piece${done && on === i ? " on" : ""}`} onMouseEnter={() => point(i)} onMouseLeave={() => point(null)}>
                  {x.hand}
                </span>
              ))}
            </span>
            {!still && (
              <span
                className="pencil"
                aria-hidden="true"
                style={{
                  left: `${written * 100}%`,
                  opacity: writing ? 1 : 0,
                  transform: `translate(-12px, ${-30 + wobble}px) rotate(${wobble}deg)`,
                }}
              >
                <Pencil />
              </span>
            )}
          </div>
        </div>
        <svg key={`side-${clock.page}`} className="sketch-arrow sketch-arrow-side" viewBox="0 0 80 40" aria-hidden="true" style={{ opacity: t > WRITE ? 1 : 0 }}>
          <path d="M6 26 C 24 8, 50 8, 72 22" pathLength={1} className={t > WRITE ? "draw" : ""} />
          <path d="M66.9 12.2 L72 22 L61.0 21.5" pathLength={1} className={t > WRITE + 0.3 ? "draw" : ""} />
        </svg>
        <svg key={`down-${clock.page}`} className="sketch-arrow sketch-arrow-down" viewBox="0 0 40 66" aria-hidden="true" style={{ opacity: t > WRITE ? 1 : 0 }}>
          <path d="M20 4 C 8 22, 8 42, 22 60" pathLength={1} className={t > WRITE ? "draw" : ""} />
          <path d="M20.5 49.1 L22 60 L11.8 55.9" pathLength={1} className={t > WRITE + 0.3 ? "draw" : ""} />
        </svg>
        <div className="sketch-screen">
          <div className="screen-bar">
            <span className="screen-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span>In Lean</span>
          </div>
          <pre className="sketch-lean">
            <code>
              {shown.map((s, i) =>
                s.piece === null ? (
                  <span key={i}>
                    {s.text.split(/(\btheorem\b)/).map((w, j) => (w === "theorem" ? <span key={j} className="lean-kw">{w}</span> : w))}
                  </span>
                ) : (
                  <span
                    key={i}
                    className={`lean-piece${done ? " live" : ""}${done && on === s.piece ? " on" : ""}`}
                    onMouseEnter={() => point(s.piece)}
                    onMouseLeave={() => point(null)}
                  >
                    {s.text}
                  </span>
                ),
              )}
              {!done && <span className="caret" aria-hidden="true" />}
            </code>
          </pre>
          <p className="sketch-note" style={{ opacity: done ? 1 : 0 }}>
            {p.note}
          </p>
        </div>
      </div>

      <figcaption className="sketch-foot">
        <div className="sketch-pick" role="group" aria-label="Choose a theorem">
          {PAGES.map((x, i) => (
            <button
              key={x.name}
              type="button"
              aria-pressed={i === clock.page}
              onClick={() => choose(i)}
            >
              {x.name}
            </button>
          ))}
        </div>
        <Link href={TOUR_HREF.replace("&tour=1", "")} className="btn-line sketch-try">
          Try it on a real proof
        </Link>
      </figcaption>
      <p className="sketch-more">Point at the handwriting to find its Lean. Every theorem page works this way.</p>
    </figure>
  );
}

/** π in the same hand as the rest: the handwriting font (Caveat) has no Greek letters. */
function HandPi() {
  return (
    <svg className="hand-glyph" viewBox="0 0 26 24" aria-hidden="true">
      <path d="M2.5 8.5 C 8 6.2, 16 5.6, 23.5 6.6" />
      <path d="M9.5 7.6 C 9.6 12.5, 8.6 17.2, 6.2 21" />
      <path d="M16.6 7 C 16 12, 16.4 17, 19.6 20.2" />
    </svg>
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
