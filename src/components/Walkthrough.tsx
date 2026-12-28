"use client";

import { own } from "@/lib/lean/table";
import { useEffect, useRef, useState } from "react";
import type { Explanation } from "@/lib/ai/schemas";
import type { CodeLink } from "@/lib/links";
import type { PaperEntry } from "@/lib/lean/paper";
import { AskPanel, type DeclAddress } from "./AiTools";
import { leanSpans } from "./LeanSnippet";
import { MathText } from "./MathText";
import { Words } from "./Words";

/** The lines of the source a quoted piece of Lean covers, counted from 0, or null when it is not there. */
export function linesOf(source: string, lean: string): { from: number; to: number } | null {
  const i = lean ? source.indexOf(lean) : -1;
  if (i < 0) return null;
  const count = (s: string) => s.match(/\n/g)?.length ?? 0;
  const from = count(source.slice(0, i));
  return { from, to: from + count(lean.trimEnd()) };
}

/**
 * One proof, one step at a time, filling the screen: the step in large type on the left, the Lean on the right
 * with the lines that carry the step out lit. Arrow keys move; a question can be asked about the step on view.
 */
export function Walkthrough({ e, x, by, words, links, address, onClose }: { e: PaperEntry; x: Explanation; by: string; words: string; links: Record<string, CodeLink>; address: DeclAddress; onClose: () => void }) {
  const steps = x.proofSketch;
  const [at, setAt] = useState(0);
  const [asking, setAsking] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  // A phone has room for the step or for the statement: there the statement opens on a tap.
  const [wide] = useState(() => typeof window === "undefined" || window.matchMedia("(min-width: 761px)").matches);
  const code = useRef<HTMLPreElement>(null);
  const ask = useRef<HTMLDivElement>(null);
  const step = steps[at];
  const lit = linesOf(e.source, step.lean);
  // Lemmas the step names: where the work happens when this proof only cites them.
  const cited = [...new Set([...step.step.matchAll(/`([^`\s]+)`/g)].map((m) => m[1]))].flatMap((n) => {
    const l = own(links, n) ?? own(links, n.replace(/^.*\./, ""));
    return l && n !== e.name ? [{ n, href: l.href }] : [];
  });
  const go = (n: number) => setAt(Math.max(0, Math.min(steps.length - 1, n)));

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);

  // The lit lines are brought to the middle of the code, without moving anything else.
  useEffect(() => {
    const box = code.current;
    const line = box?.querySelector<HTMLElement>(".is-lit");
    if (!box || !line) return;
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollTo({ top: line.offsetTop - box.clientHeight / 3, behavior: smooth ? "smooth" : "auto" });
  }, [at]);

  return (
    <dialog
      ref={dialog}
      className="walk"
      aria-labelledby="walk-h"
      onClose={onClose}
      onKeyDown={(ev) => {
        if ((ev.target as HTMLElement).closest("textarea, input")) return;
        if (ev.key === "ArrowRight" || ev.key === "ArrowDown" || ev.key === "PageDown") go(at + 1);
        else if (ev.key === "ArrowLeft" || ev.key === "ArrowUp" || ev.key === "PageUp") go(at - 1);
        else return;
        ev.preventDefault();
      }}
    >
      <header className="walk-head">
        <h2 id="walk-h">
          {e.label} {e.num} <code className="pe-name">{e.name.replace(/^.*\./, "")}</code>
        </h2>
        <button type="button" className="btn btn-secondary btn-small" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </header>

      <div className="walk-body">
        <div className="walk-math">
          <details className="walk-claim" open={wide}>
            <summary>What is proved</summary>
            <Words text={words} links={links} />
          </details>
          <p className="walk-count num" aria-live="polite">
            Step {at + 1} of {steps.length}
          </p>
          <div className="walk-step" key={at}>
            <MathText text={step.step} />
          </div>
          <p className="walk-where">{lit ? (lit.to > lit.from ? `Lean lines ${e.line + lit.from} to ${e.line + lit.to}` : `Lean line ${e.line + lit.from}`) : cited.length ? "Carried out in a lemma this proof cites." : /\bsorry\b/.test(e.source) ? "Not in the Lean yet: the proof is still sorry." : "Background for the steps that follow."}
            {cited.map((c) => (
              <a key={c.n} href={c.href}>
                Open <code>{c.n}</code>
              </a>
            ))}
          </p>
          <div className="walk-ask" ref={ask}>
            {asking ? (
              <AskPanel
                address={address}
                starters={["Why is this true?", "Show me a small example", "Fill in the details"]}
                about={`${lit ? `Line ${e.line + lit.from}: \`${step.lean.trim()}\`\n` : ""}About step ${at + 1} of the proof as the page explains it: “${step.step}”`}
              />
            ) : (
              <button type="button" className="btn btn-ai btn-small" onClick={() => {
                  setAsking(true);
                  requestAnimationFrame(() => ask.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
                }}>
                Ask about this step
              </button>
            )}
          </div>
        </div>

        <pre className="walk-code" ref={code} tabIndex={0} aria-label="The Lean code">
          <code>
            {e.source.split("\n").map((l, i) => (
              <span key={i} className={`pe-line${lit && i >= lit.from && i <= lit.to ? " is-lit" : ""}`}>
                <span className="pe-n" aria-hidden="true">
                  {e.line + i}
                </span>
                <span className="pe-code">{l ? leanSpans(l) : " "}</span>
              </span>
            ))}
          </code>
        </pre>
      </div>

      <footer className="walk-foot">
        <button type="button" className="btn btn-secondary btn-small" disabled={at === 0} onClick={() => go(at - 1)}>
          ← Back
        </button>
        <ol className="walk-dots" aria-label="Steps">
          {steps.map((_, i) => (
            <li key={i}>
              <button type="button" className={i === at ? "on" : i < at ? "done" : ""} aria-label={`Step ${i + 1}`} aria-current={i === at ? "step" : undefined} onClick={() => go(i)} />
            </li>
          ))}
        </ol>
        {at < steps.length - 1 ? (
          <button type="button" className="btn btn-primary btn-small" autoFocus onClick={() => go(at + 1)}>
            Next step →
          </button>
        ) : (
          <button type="button" className="btn btn-primary btn-small" onClick={() => dialog.current?.close()}>
            Done
          </button>
        )}
        <span className="walk-by">Explained by {by}. Lean checks the proof; this explains it.</span>
      </footer>
    </dialog>
  );
}
