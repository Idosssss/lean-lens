"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** The tour's own flag: set once the reader finishes or skips it, so it never pops up again by itself. */
const SEEN = "lean-lens:toured";

interface Step {
  /** Where to point. Steps whose target is not on this page are skipped. */
  sel: string;
  title: string;
  body: string;
}

const STEPS: Step[] = [
  {
    sel: "section[aria-labelledby='statement-h'] .statement",
    title: "The theorem, in mathematics",
    body: "Fixed rules translate the Lean statement into the Let / Assume / Then you would write on paper. No AI is involved, so it appears at once and never changes.",
  },
  {
    sel: "section[aria-labelledby='statement-h'] .parts",
    title: "Each part points at its Lean",
    body: "Hover over a hypothesis or the conclusion and the exact Lean it came from lights up in the code beside it.",
  },
  {
    sel: "section[aria-labelledby='trust-h']",
    title: "What Lean has really checked",
    body: "A theorem is only as proved as everything it uses. If a sorry hides anywhere below it, this card shows the path down to it.",
  },
  {
    sel: "section[aria-labelledby='hidden-h']",
    title: "Assumptions you might miss",
    body: "Type classes and implicit arguments quietly add hypotheses, such as that a ring is commutative. They are spelled out here.",
  },
  {
    sel: ".outline",
    title: "The proof, step by step",
    body: "Each tactic becomes one line in words. Click a step to see where it sits in the Lean proof.",
  },
  {
    sel: ".ai-slot",
    title: "AI adds the finishing touches",
    body: "Free, or with your own Claude, ChatGPT or Gemini key, AI adds the idea in plain words and an outline of the proof. It explains; it never decides what is proved.",
  },
  {
    sel: ".search-trigger",
    title: "Jump anywhere",
    body: "Press ⌘K to jump to any theorem, definition or file. On a file's page, the Paper tab shows the whole file as a paper you can print.",
  },
];

/** Decide whether the tour starts by itself on this visit. `asked` is true when the link said ?tour=1. */
function shouldAutoStart(asked: boolean, seen: boolean): boolean {
  // Only when asked (?tour=1, or the Take the tour button): opening a theorem should show the theorem.
  void seen;
  return asked;
}

function readSeen(): boolean {
  try {
    return localStorage.getItem(SEEN) === "1";
  } catch {
    return true; // storage blocked: never pop up uninvited
  }
}

function markSeen() {
  try {
    localStorage.setItem(SEEN, "1");
  } catch {
    /* nothing to remember it in */
  }
}

/**
 * A short guided tour of a theorem page: a spotlight on each part with one sentence about it.
 * Starts from ?tour=1, from the "Take the tour" button, or once by itself on a first visit.
 */
export function Tour() {
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  // The spotlight glides from one step's target to the next; while the page scrolls it follows
  // the target exactly (a glide there made it trail behind, a few pixels off on a phone). The class
  // is set on the element directly: it is presentation, not state worth a render.
  const spotRef = useRef<HTMLDivElement>(null);
  const [cardH, setCardH] = useState(0);

  const start = useCallback(() => {
    const present = STEPS.filter((s) => document.querySelector(s.sel));
    if (present.length) {
      setSteps(present);
      setI(0);
    }
  }, []);

  const stop = useCallback(() => {
    markSeen();
    setSteps(null);
    setRect(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has("tour")) {
      url.searchParams.delete("tour");
      window.history.replaceState(window.history.state, "", url);
    }
  }, []);

  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get("tour") === "1";
    // Give the page a moment to lay out its cards before measuring them.
    const t = shouldAutoStart(asked, readSeen()) ? window.setTimeout(start, 700) : 0;
    window.addEventListener("lean-lens:tour", start);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("lean-lens:tour", start);
    };
  }, [start]);

  const step = steps?.[i];

  // Bring the target into view, then follow it as the page scrolls or resizes.
  useLayoutEffect(() => {
    if (!step) return;
    const el = document.querySelector(step.sel);
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    const glideOn = requestAnimationFrame(() => spotRef.current?.classList.add("glide"));
    const glide = setTimeout(() => spotRef.current?.classList.remove("glide"), 450);
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        // Same place: keep the old object, so React skips the render.
        setRect((old) => (old && old.top === r.top && old.left === r.left && old.width === r.width && old.height === r.height ? old : r));
      });
    };
    measure();
    // A target can also move with no event at all (an element above it changing height while the
    // page keeps its size); a cheap check a few times a second catches that.
    const poll = setInterval(measure, 250);
    window.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);
    // The target also moves without a scroll or resize event: content streaming in above it,
    // math finishing its layout, a phone's header wrapping. Watching its size and the page's
    // catches those.
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(document.documentElement);
    return () => {
      ro.disconnect();
      clearTimeout(glide);
      cancelAnimationFrame(glideOn);
      clearInterval(poll);
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
    };
  }, [step]);

  useEffect(() => {
    if (!steps) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") stop();
      else if (e.key === "ArrowRight") setI((n) => Math.min(n + 1, steps.length - 1));
      else if (e.key === "ArrowLeft") setI((n) => Math.max(n - 1, 0));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [steps, stop]);

  if (!steps || !step || !rect) return null;

  const pad = 8;
  const gap = pad + 12;
  const last = i === steps.length - 1;
  // Below the target if the card fits there, else above, else on the roomier side; always on screen.
  const vh = window.innerHeight;
  const h = cardH || 240;
  const fitsBelow = vh - rect.bottom - gap >= h + 16;
  const fitsAbove = rect.top - gap >= h + 16;
  const wanted = fitsBelow || (!fitsAbove && vh - rect.bottom > rect.top) ? rect.bottom + gap : rect.top - gap - h;
  const top = Math.max(16, Math.min(wanted, vh - h - 16));
  // The card is 360px wide, or the screen less 16px each side on a phone (globals.css, .tour-card).
  const cardW = Math.min(360, window.innerWidth - 32);
  const left = Math.max(16, Math.min(rect.left, window.innerWidth - cardW - 16));
  const cardStyle = { top, left };

  // Drawn in <body>, so no transformed or glass (backdrop-filter) ancestor can move the spotlight.
  return createPortal(
    <div className="tour" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      <div
        ref={spotRef}
        className="tour-spot"
        style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }}
        aria-hidden="true"
      />
      <div className="tour-card" style={cardStyle} key={i} ref={(el) => setCardH(el?.offsetHeight ?? 0)}>
        <div className="tour-count num">
          {i + 1} / {steps.length}
        </div>
        <h2 id="tour-title" className="tour-title">
          {step.title}
        </h2>
        <p className="tour-body">{step.body}</p>
        <div className="tour-actions">
          <button type="button" className="tour-skip" onClick={stop}>
            {last ? "Close" : "Skip tour"}
          </button>
          <span className="tour-dots" aria-hidden="true">
            {steps.map((_, n) => (
              <i key={n} className={n === i ? "on" : undefined} />
            ))}
          </span>
          {i > 0 && (
            <button type="button" className="btn btn-secondary tour-btn" onClick={() => setI(i - 1)}>
              Back
            </button>
          )}
          <button type="button" className="btn tour-btn" onClick={() => (last ? stop() : setI(i + 1))} autoFocus>
            {last ? "Start reading" : "Next"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** A small button for theorem pages that replays the tour. */
export function TourButton() {
  return (
    <button type="button" className="btn btn-secondary" onClick={() => window.dispatchEvent(new Event("lean-lens:tour"))}>
      Take the tour
    </button>
  );
}
