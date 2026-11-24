"use client";

import { useEffect, useState } from "react";

/** Seconds since this component mounted, updated a few times a second. */
export function useElapsed(): number {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const start = performance.now();
    const id = setInterval(() => setElapsed((performance.now() - start) / 1000), 200);
    return () => clearInterval(id);
  }, []);
  return elapsed;
}

/** A bar. Without `value` it slides back and forth: something is happening, length unknown. */
export function ProgressBar({ value, label }: { value?: number; label: string }) {
  const known = typeof value === "number";
  return (
    <div
      className={`progress${known ? "" : " indeterminate"}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={known ? Math.round(value * 100) : undefined}
    >
      <i style={known ? { width: `${Math.max(3, value * 100)}%` } : undefined} />
    </div>
  );
}

/**
 * Progress for a model call. The model gives no progress of its own, so the bar follows the time
 * a call like this usually takes: it moves quickly at first, slows near the end, and never claims
 * to be done before the answer arrives. The steps say what is happening in words.
 */
export function AiWait({
  steps,
  expected,
  title,
  hint,
  compact,
}: {
  /** What happens, in order. The last step is shown until the answer arrives. */
  steps: string[];
  /** Usual duration in seconds. */
  expected: number;
  title?: string;
  /** A line under the bar, e.g. what the reader can do meanwhile. */
  hint?: string;
  compact?: boolean;
}) {
  const t = useElapsed();
  // 1 − e^(−2t/T): about 86% of the way at the usual time, then creeping towards 95%.
  const p = 0.95 * (1 - Math.exp((-2 * t) / expected));
  const step = Math.min(steps.length - 1, Math.floor((p / 0.95) * steps.length));
  const slow = t > expected * 2;

  return (
    <div className={`ai-wait${compact ? " compact" : ""}`} aria-live="polite" aria-busy="true">
      {title && <div className="ai-wait-title">{title}</div>}
      <ProgressBar value={p} label={title ?? steps[step]} />
      <div className="ai-wait-meta">
        <span className="ai-wait-step">
          <span className="spinner" aria-hidden="true" />
          {steps[step]}
        </span>
        <span className="num muted">
          {Math.floor(t)} s{!slow && ` · usually about ${expected} s`}
        </span>
      </div>
      {!compact && (
        <ol className="ai-steps">
          {steps.map((s, i) => (
            <li key={s} className={i < step ? "done" : i === step ? "now" : ""}>
              <span className="ai-step-mark" aria-hidden="true">
                {i < step ? "✓" : ""}
              </span>
              {s}
            </li>
          ))}
        </ol>
      )}
      {slow ? (
        <p className="ai-wait-hint">Taking longer than usual. Long files and busy models can need a minute; it will finish or tell you why.</p>
      ) : (
        hint && <p className="ai-wait-hint">{hint}</p>
      )}
    </div>
  );
}
