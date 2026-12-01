"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Explanation } from "@/lib/ai/schemas";
import { byline } from "@/lib/ai/byline";
import { locate } from "@/lib/lean/highlight";
import type { RuleStatement } from "@/lib/lean/latex";
import type { OutlineStep } from "@/lib/lean/outline";
import type { CodeLink } from "@/lib/links";
import { AiPolish, AskPanel, MeaningCheck, type AskHandle } from "./AiTools";
import { GuidedCheck, type GuideFinding, type GuidePoint } from "./GuidedCheck";
import { Inline } from "./Doc";
import { LeanCode, type CodeRange } from "./LeanCode";
import { MathText } from "./MathText";
import { AiWait } from "./Progress";
import { SignInButton } from "./SignIn";
import { track } from "@/lib/track";

export interface ReaderDecl {
  fullName: string;
  kind: string;
  source: string;
  startLine: number;
  /** Offset in `source` where the proof or body starts; `source.length` if there is none. */
  bodyOffset: number;
  hasProof: boolean;
}

type Ai =
  | { phase: "checking" }
  | { phase: "idle"; provider: string }
  | { phase: "writing" }
  | { phase: "ready"; explanation: Explanation; by: string }
  | { phase: "off"; signedIn: boolean }
  | { phase: "error"; message: string };

const ROLE: Record<string, string> = { variable: "Let", structure: "Let", hypothesis: "Assume", conclusion: "Then" };

const TOPIC_LABEL: Record<string, string> = {
  natural_subtraction: "Subtraction on ℕ",
  division_by_zero: "Division by zero",
  coercion: "Coercion",
  vacuous_hypothesis: "Hypothesis never holds",
  missing_hypothesis: "Missing hypothesis",
  unusual_definition: "Unusual definition",
  sorry_or_axiom: "sorry or axiom",
  implicit_variables: "Implicit variables",
  other: "Worth checking",
};

/**
 * One declaration, read like a paper. Everything above the AI bar is made by rules and by people
 * (the author's docstring, LeanSearch's statements for Mathlib) and appears at once; AI only adds
 * finishing touches, on request.
 */
export function DeclReader({
  owner,
  repo,
  sha,
  path,
  decl,
  rail,
  below,
  links,
  marked,
  rules,
  outline,
  informal,
  doc,
  guide,
}: {
  owner: string;
  repo: string;
  sha: string;
  path: string;
  decl: ReaderDecl;
  rail?: ReactNode;
  below?: ReactNode;
  links?: Record<string, CodeLink>;
  marked?: { from: number; to: number } | null;
  /** The statement translated by rules. */
  rules: RuleStatement;
  /** The proof outline read from the tactics. */
  outline: OutlineStep[];
  /** Mathlib's informal statement, from LeanSearch. */
  informal: { title: string; text: string } | null;
  /** The author's docstring. */
  doc: string | null;
  /** The statement point by point, for the comparison without AI. */
  guide?: { points: GuidePoint[]; findings: GuideFinding[] };
}) {
  const askRef = useRef<AskHandle>(null);
  const quote = (line: number, text: string) => askRef.current?.quote(line, text);
  const address = { owner, repo, sha, path, decl: decl.fullName };
  const isProp = ["theorem", "lemma", "example"].includes(decl.kind);

  // AI: first only look for a saved or shared answer (free); write a new one only when asked.
  const [attempt, setAttempt] = useState(0);
  const [ai, setAi] = useState<{ key: string; value: Ai } | null>(null);
  const key = `${owner}/${repo}@${sha}:${path}#${decl.fullName}~${attempt}`;
  const state: Ai = ai && ai.key === key ? ai.value : { phase: attempt === 0 ? "checking" : "writing" };

  useEffect(() => {
    const ctrl = new AbortController();
    const done = (value: Ai) => setAi({ key, value });
    const qs = new URLSearchParams({ owner, repo, sha, path, decl: decl.fullName, ...(attempt === 0 ? { cached: "1" } : {}) });
    if (attempt > 0) track("explain", `/${owner}/${repo}?decl=${encodeURIComponent(decl.fullName)}`);
    fetch(`/api/explain?${qs}`, { signal: ctrl.signal })
      .then(async (res) => {
        const j = await res.json().catch(() => ({}));
        if (res.ok && j.result) done({ phase: "ready", explanation: j.result, by: byline(j.meta) });
        else if (res.ok && j.none) done({ phase: "idle", provider: j.meta?.provider ?? "your AI model" });
        else if (j.needsKey) done({ phase: "off", signedIn: !!j.signedIn });
        else done({ phase: "error", message: j.error ?? `The AI request failed (${res.status}).` });
      })
      .catch((e) => {
        if (e.name !== "AbortError") done({ phase: "error", message: "Could not reach the server." });
      });
    return () => ctrl.abort();
  }, [owner, repo, sha, path, decl.fullName, key, attempt]);

  const signature = decl.source.slice(0, decl.bodyOffset);
  const body = decl.source.slice(decl.bodyOffset);
  const sigLines = signature.match(/\n/g)?.length ?? 0;
  const ownLine = /^[ \t]*\n/.test(body);
  const shownBody = ownLine ? body.replace(/^[ \t]*\n/, "") : signature.slice(signature.lastIndexOf("\n") + 1).replace(/[^\t]/g, " ") + body;
  const bodyFirstLine = decl.startLine + sigLines + (ownLine ? 1 : 0);

  const ex = state.phase === "ready" ? state.explanation : null;
  const [active, setActive] = useState<number | null>(null);
  const [stepLine, setStepLine] = useState<number | null>(null);

  // Each rule-made part points at the exact Lean it came from.
  const sigRanges: CodeRange[] = [];
  const linked = new Set<number>();
  rules.parts.forEach((p, i) => {
    const r = locate(signature, p.lean);
    if (r) {
      sigRanges.push({ ...r, id: i });
      linked.add(i);
    }
  });

  const description = informal?.text ?? null;
  const partial = rules.confidence < 0.85;
  const proofMark = stepLine ? { from: stepLine, to: stepLine } : marked;

  return (
    <div className="stack">
      <section className="card" aria-labelledby="statement-h">
        <div className="card-head">
          <h2 id="statement-h">Statement</h2>
          <span className="note hide-phone">Point at a part to find it in the Lean</span>
        </div>
        <div className="reader">
          <section aria-label="In mathematics">
            <h3>In mathematics</h3>
            {informal?.title && <div className="informal-title">{informal.title}</div>}
            <p className="statement" style={{ margin: 0 }}>
              <MathText text={rules.statement || "This declaration has no statement to translate."} />
            </p>
            {description ? (
              <p className="plain">
                <MathText text={description} />
              </p>
            ) : doc ? (
              <p className="plain">
                <Inline text={doc.split(/\n\s*\n/)[0].slice(0, 400)} />
              </p>
            ) : null}
            {rules.parts.length > 1 && (
              <ul className="parts">
                {rules.parts.map((p, i) => (
                  <li key={i}>
                    <button
                      type="button"
                      className={`part${active === i ? " active" : ""}`}
                      onMouseEnter={() => setActive(i)}
                      onMouseLeave={() => setActive(null)}
                      onFocus={() => setActive(i)}
                      onBlur={() => setActive(null)}
                    >
                      <span className="role">
                        {ROLE[p.role] ?? p.role}
                        {!linked.has(i) && <span className="sr-only"> (not found in the source)</span>}
                      </span>
                      <MathText text={p.math} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="source-note">
              Translated from the Lean by rules{partial ? "; parts it could not read are shown as code" : ""}.
              {description ? " Description from LeanSearch." : doc ? " Description by the author." : ""}
            </p>

            <div className="ai-slot">
              {state.phase === "checking" && null}
              {state.phase === "idle" && (
                <AiPolish
                  provider={state.provider}
                  adds="a plain-language reading, likely misreadings and a proof sketch"
                  onRun={() => setAttempt((a) => a + 1)}
                />
              )}
              {state.phase === "writing" && (
                <AiWait compact title="Adding AI notes" steps={["Reading the declaration", "Asking your AI model", "Writing the notes"]} expected={14} />
              )}
              {state.phase === "off" && (
                <p className="ai-hint">
                  Want a plain-language reading and possible misreadings?{" "}
                  {state.signedIn ? (
                    <Link href="/account">Add an AI key</Link>
                  ) : (
                    <SignInButton className="btn-text">Sign in and add an AI key</SignInButton>
                  )}
                  .
                </p>
              )}
              {state.phase === "error" && (
                <p className="ai-hint">
                  {state.message}{" "}
                  <button type="button" className="btn-text" onClick={() => setAttempt((a) => a + 1)}>
                    Try again
                  </button>
                </p>
              )}
              {ex && (
                <div className="ai-block fade-in">
                  <div className="ai-block-label">AI reading</div>
                  <p style={{ margin: 0 }}>
                    <MathText text={ex.plainReading} />
                  </p>
                  <p className="ai-note">Written by {state.phase === "ready" ? state.by : "AI"}. It explains; it does not check.</p>
                </div>
              )}
            </div>
          </section>
          <section aria-label="In Lean">
            <h3>In Lean</h3>
            <LeanCode
              source={signature}
              firstLine={decl.startLine}
              ranges={sigRanges}
              active={active === null ? [] : [active]}
              onHover={setActive}
              label="Lean statement"
              links={links}
              marked={marked}
              onLineClick={quote}
            />
          </section>
        </div>
      </section>

      <div className="grid-main">
        <div className="stack">
          {decl.hasProof && (
            <section className="card" aria-labelledby="proof-h">
              <div className="card-head">
                <h2 id="proof-h">{isProp ? "Proof" : "Definition"}</h2>
                <span className="note num">
                  Lines {bodyFirstLine}–{bodyFirstLine + (shownBody.replace(/\s+$/, "").match(/\n/g)?.length ?? 0)}
                </span>
              </div>
              <div className="reader proof">
                <section aria-label="Outline">
                  <h3>{isProp ? "Outline" : "In words"}</h3>
                  {ex && ex.proofSketch.length > 0 && (
                    <div className="ai-block fade-in" style={{ marginBottom: 14 }}>
                      <div className="ai-block-label">The idea (AI)</div>
                      <ol className="steps">
                        {ex.proofSketch.map((s, j) => (
                          <li key={j}>
                            <MathText text={s.step} />
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                  {outline.length ? (
                    <ol className="outline">
                      {outline.map((s, i) => (
                        <li
                          key={i}
                          style={{ paddingLeft: s.depth * 16 }}
                          className={stepLine === s.line ? "active" : undefined}
                          onMouseEnter={() => setStepLine(s.line)}
                          onMouseLeave={() => setStepLine(null)}
                        >
                          <span className="outline-line num">{s.line}</span>
                          <span>
                            <Inline text={s.text} />
                          </span>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="muted" style={{ margin: 0 }}>
                      Nothing to outline.
                    </p>
                  )}
                  <p className="source-note">Read from the tactics by rules. Point at a step to see its line.</p>
                </section>
                <section aria-label="Lean proof">
                  <h3>In Lean</h3>
                  <LeanCode source={shownBody} firstLine={bodyFirstLine} label="Lean proof" links={links} marked={proofMark} onLineClick={quote} />
                </section>
              </div>
            </section>
          )}

          {ex && (ex.warnings.length > 0 || ex.notation.length > 0) && (
            <section className="card fade-in" aria-labelledby="misread-h">
              <div className="card-head">
                <h2 id="misread-h">Where a reader could be misled</h2>
                <span className="note">From the AI notes; check each against the source</span>
              </div>
              <div className="card-body">
                {ex.warnings.map((w, k) => (
                  <div className="warning-row" key={k}>
                    <span className={`pill ${w.severity === "serious" ? "pill-negative" : w.severity === "caution" ? "pill-warning" : "pill-neutral"}`}>
                      {TOPIC_LABEL[w.topic] ?? w.topic}
                    </span>
                    <div style={{ marginTop: 6 }}>
                      <MathText text={w.message} />
                    </div>
                    {w.lean && (
                      <div style={{ marginTop: 4 }}>
                        <code className="chip">{w.lean}</code>
                      </div>
                    )}
                  </div>
                ))}
                {ex.notation.length > 0 && (
                  <>
                    <h3 style={{ fontSize: 13, fontWeight: 500, color: "var(--dim)", margin: "18px 0 6px" }}>Notation</h3>
                    <ul className="list-plain">
                      {ex.notation.map((n, k) => (
                        <li key={k} style={{ display: "grid", gridTemplateColumns: "minmax(0, 160px) minmax(0, 1fr)", gap: 12 }}>
                          <code style={{ overflowWrap: "anywhere" }}>{n.lean}</code>
                          <span>
                            <MathText text={n.meaning} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            </section>
          )}
          {isProp && guide && <GuidedCheck points={guide.points} findings={guide.findings} />}
          {isProp && <MeaningCheck address={address} />}
          <AskPanel ref={askRef} address={address} />
          {below}
        </div>
        <div className="stack">{rail}</div>
      </div>
    </div>
  );
}
