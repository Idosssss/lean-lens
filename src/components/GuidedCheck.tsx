"use client";

import { useState } from "react";
import { MathText } from "./MathText";

/** One point of the statement to compare with what the reader expected. */
export interface GuidePoint {
  kind: "Variable" | "Structure" | "Hypothesis" | "Conclusion" | "Hidden" | "Trap";
  /** The point in mathematics: words with $…$ math. */
  text: string;
  /** What to check when it is not what the reader expected, or they are unsure. */
  check: string;
}

/** What Lean itself found, shown with the summary whatever the reader answered. */
export interface GuideFinding {
  title: string;
  detail: string;
}

type Answer = "yes" | "no" | "unsure";

const ANSWERS: { a: Answer; label: string }[] = [
  { a: "yes", label: "As I expected" },
  { a: "no", label: "Not what I expected" },
  { a: "unsure", label: "Not sure" },
];

/**
 * A comparison of the statement with what the reader expected, point by point, without AI: the
 * parts of the statement (read by rules), the assumptions it does not show, and the places where
 * Lean's meaning often differs from a paper's. The answers stay in the browser.
 */
export function GuidedCheck({ points, findings }: { points: GuidePoint[]; findings: GuideFinding[] }) {
  const [answers, setAnswers] = useState<Record<number, Answer>>({});
  const answered = Object.keys(answers).length;
  const flagged = points.map((p, i) => ({ p, i, a: answers[i] })).filter((x) => x.a === "no" || x.a === "unsure");
  const done = answered === points.length;

  if (points.length === 0) return null;
  return (
    <section className="card guide" aria-labelledby="guide-h">
      <div className="card-head">
        <h2 id="guide-h">Compare with what you expected</h2>
        <span className="note">No AI: read by rules and by Lean · {answered} of {points.length}</span>
      </div>
      <div className="card-body">
        <p className="audit-note">
          Before trusting the theorem, say for each point whether it is what you expected the result to say. Your answers stay in this
          browser.
        </p>
        <ol className="guide-list">
          {points.map((p, i) => (
            <li key={i} className={`guide-point${answers[i] ? ` guide-${answers[i]}` : ""}`}>
              <div className="guide-text">
                <span className="guide-kind">{p.kind}</span>
                <MathText text={p.text} />
              </div>
              <div className="guide-answers" role="radiogroup" aria-label={`Point ${i + 1}`}>
                {ANSWERS.map(({ a, label }) => (
                  <button
                    key={a}
                    type="button"
                    role="radio"
                    aria-checked={answers[i] === a}
                    className={`guide-answer${answers[i] === a ? " on" : ""}`}
                    onClick={() => setAnswers((s) => ({ ...s, [i]: a }))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ol>

        {(done || flagged.length > 0) && (
          <div className="guide-summary fade-in" aria-live="polite">
            <h3>
              {flagged.length === 0
                ? "Every point matches what you expected."
                : `${flagged.length} point${flagged.length > 1 ? "s" : ""} to look at before trusting it`}
            </h3>
            {flagged.map(({ p, i, a }) => (
              <div className="guide-flag" key={i}>
                <span className={`pill ${a === "no" ? "pill-negative" : "pill-warning"}`}>{a === "no" ? "Differs" : "Unsure"}</span>
                <div>
                  <div className="guide-flag-text">
                    <MathText text={p.text} />
                  </div>
                  <div className="guide-flag-check">
                    <MathText text={p.check} />
                  </div>
                </div>
              </div>
            ))}
            {findings.map((f) => (
              <div className="guide-flag" key={f.title}>
                <span className="pill pill-warning">From Lean</span>
                <div>
                  <div className="guide-flag-text">{f.title}</div>
                  <div className="guide-flag-check">{f.detail}</div>
                </div>
              </div>
            ))}
            {done && flagged.length === 0 && findings.length === 0 && (
              <p className="muted" style={{ margin: 0 }}>
                That is a good sign, not a proof: also check the definitions it uses, above.
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
