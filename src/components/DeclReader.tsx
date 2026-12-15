"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Explanation } from "@/lib/ai/schemas";
import { byline } from "@/lib/ai/byline";
import { locate } from "@/lib/lean/highlight";
import type { RuleStatement } from "@/lib/lean/latex";
import type { Caution } from "@/lib/lean/cautions";
import type { OutlineStep } from "@/lib/lean/outline";
import type { DeclNotes } from "@/lib/notes";
import { WORKED_BY, type WorkedExample } from "@/data/worked";
import type { CodeLink } from "@/lib/links";
import { AiPolish, AskPanel, MeaningCheck, type AskHandle } from "./AiTools";
import { GuidedCheck, type GuideFinding, type GuidePoint } from "./GuidedCheck";
import { Inline } from "./Doc";
import { LeanCode, type CodeRange } from "./LeanCode";
import { CopyTex } from "./CopyTex";
import { MathText } from "./MathText";
import { CodeTip } from "./CodeTip";
import { Words } from "./Words";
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
type Zoom = "idea" | "steps" | "all";
const ZOOMS: { id: Zoom; label: string }[] = [
  { id: "idea", label: "Idea" },
  { id: "steps", label: "Steps" },
  { id: "all", label: "Every step" },
];

/**
 * The top of the zoom: why the proof works, in a sentence or two. A note an author wrote in the
 * repository comes first, with their name; otherwise the AI's sketch, bylined; otherwise nothing.
 */
function IdeaLayer({
  notes,
  sketch,
  by,
  isProp,
}: {
  notes?: DeclNotes | null;
  sketch: { step: string }[];
  by: string | null;
  isProp: boolean;
}) {
  if (notes?.idea)
    return (
      <div className="idea-block">
        <div className="idea-label">The idea · note by {notes.author}, in the repository</div>
        <MathText text={notes.idea} />
      </div>
    );
  if (sketch.length)
    return (
      <div className="ai-block fade-in">
        <div className="ai-block-label">The idea, as {by ?? "an AI"} explains it. It explains; it does not check.</div>
        <ol className="steps">
          {sketch.map((s, j) => (
            <li key={j}>
              <MathText text={s.step} />
            </li>
          ))}
        </ol>
      </div>
    );
  return (
    <p className="muted" style={{ margin: 0 }}>
      No one has written down the idea of this {isProp ? "proof" : "definition"} yet. The repository&apos;s authors can, in{" "}
      <code>.lean-lens/notes.json</code> (<Link href="/report#notes-h">how</Link>); an AI sketch appears here once one is written.
    </p>
  );
}

/** Notes the repository's authors wrote about this declaration: its role, a hypothesis, an example. */
function AuthorNotes({ notes }: { notes: DeclNotes }) {
  const hyps = Object.entries(notes.hypotheses ?? {});
  if (!notes.role && !notes.example && hyps.length === 0) return null;
  return (
    <section className="card" aria-labelledby="notes-h">
      <div className="card-head">
        <h2 id="notes-h">From the authors</h2>
        <span className="note">Note by {notes.author}, in the repository · people explain, Lean checks</span>
      </div>
      <div className="card-body notes-body">
        {notes.role && (
          <div>
            <div className="field-label">Why it is here</div>
            <MathText text={notes.role} />
          </div>
        )}
        {hyps.map(([h, t]) => (
          <div key={h}>
            <div className="field-label">
              Why <code>{h}</code> is needed
            </div>
            <MathText text={t} />
          </div>
        ))}
        {notes.example && (
          <div>
            <div className="field-label">An example</div>
            <MathText text={notes.example} />
          </div>
        )}
      </div>
    </section>
  );
}

/** One concrete case followed through the proof; the numbers are checked by Lean. */
function WorkedCard({ worked }: { worked: WorkedExample }) {
  return (
    <section className="card" aria-labelledby="worked-h">
      <div className="card-head">
        <h2 id="worked-h">Follow a small example</h2>
        <span className="note">{worked.title}</span>
      </div>
      <div className="card-body">
        <ol className="worked-steps">
          {worked.steps.map((st, i) => (
            <li key={i}>
              <MathText text={st.text} />
              <div className="worked-check">
                Checked by Lean:{" "}
                {st.lean.map((n, k) => (
                  <span key={n}>
                    {k > 0 && ", "}
                    <code>{n.split(".").pop()}</code>
                  </span>
                ))}
              </div>
            </li>
          ))}
        </ol>
        <p className="source-note">
          {WORKED_BY.replace(/Worked\.lean\.$/, "")}
          <Link href="/Worked.lean">this Lean file</Link>.
        </p>
      </div>
    </section>
  );
}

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
  plain,
  ir,
  glossary = [],
  misread,
  guide,
  notes,
  worked,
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
  /** The statement in plain words, by rules, with ⟦label|Name⟧ links. */
  plain?: string | null;
  /** What the words of the reading mean, from this repository's own definitions. */
  glossary?: { name: string; text: string }[];
  /** The statement as an IR statement (controlled English after the IR Tool), in the same notation. */
  ir?: string | null;
  /** Where a reader could be misled and the symbols to know, found by rules (no AI). */
  misread?: { cautions: Caution[]; symbols: { sym: string; meaning: string }[] };
  /** The statement point by point, for the comparison without AI. */
  guide?: { points: GuidePoint[]; findings: GuideFinding[] };
  /** Notes people wrote in the repository's .lean-lens/notes.json, with their author. */
  notes?: DeclNotes | null;
  /** A concrete case walked through the proof, numbers checked by Lean. */
  worked?: WorkedExample | null;
}) {
  const askRef = useRef<AskHandle>(null);
  const quote = (line: number, text: string) => askRef.current?.quote(line, text);
  const address = { owner, repo, sha, path, decl: decl.fullName };
  const isProp = ["theorem", "lemma", "example"].includes(decl.kind);

  // Proof zoom: the idea, the mathematical steps (technical ones folded), or every step.
  const [zoom, setZoom] = useState<Zoom>("steps");
  // Which reading the statement card shows: the word reader's sentence or the IR statement.
  const [reading, setReading] = useState<"words" | "ir">("words");
  const shownWords = reading === "ir" && ir ? ir : plain || ir;
  const isIr = !!ir && (reading === "ir" || !plain);
  const [open, setOpen] = useState<Set<number>>(() => new Set());
  const counts = {
    step: outline.filter((s) => s.kind === "step").length,
    plumbing: outline.filter((s) => s.kind === "plumbing").length,
    auto: outline.filter((s) => s.auto).length,
    missing: outline.filter((s) => s.kind === "missing").length,
  };
  const visible: ({ type: "step"; s: OutlineStep } | { type: "fold"; start: number; count: number; depth: number })[] = [];
  for (let i = 0; i < outline.length; i++) {
    if (zoom === "all" || outline[i].kind !== "plumbing" || open.has(i)) {
      visible.push({ type: "step", s: outline[i] });
      continue;
    }
    let j = i;
    while (j < outline.length && outline[j].kind === "plumbing" && !open.has(j)) j++;
    if (open.has(i)) continue;
    visible.push({ type: "fold", start: i, count: j - i, depth: outline[i].depth });
    i = j - 1;
  }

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
  // Written by the authors (notes) or by the reader's AI (a sketch); otherwise there is no idea to show.
  const hasIdea = !!notes || (ex?.proofSketch?.length ?? 0) > 0;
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
            <div className="reader-h">
              <h3>In mathematics</h3>
              {rules.statement && !/\\texttt/.test(rules.statement) && <CopyTex statement={rules.statement} name={decl.fullName} kind={decl.kind} />}
            </div>
            {plain && ir && (
              <div className="seg reading-switch" role="group" aria-label="How to read the statement">
                <button type="button" aria-pressed={reading === "words"} onClick={() => setReading("words")}>
                  In words
                </button>
                <button type="button" aria-pressed={reading === "ir"} onClick={() => setReading("ir")}>
                  IR statement
                </button>
              </div>
            )}
            {shownWords && (
              <CodeTip>
                <p className={`decl-plain${isIr ? " decl-ir" : ""}`}>
                  <Words text={shownWords} links={links ?? {}} />
                </p>
              </CodeTip>
            )}
            {shownWords && glossary.length > 0 && (
              <div className="decl-where">
                <span className="fr-card-formula-label">Where</span>
                {glossary.map((g) => (
                  <p key={g.name}>
                    <Words text={g.text} links={links ?? {}} />
                  </p>
                ))}
              </div>
            )}
            {isIr && (
              <p className="ir-credit">
                Controlled English in the style of the{" "}
                <a href="https://github.com/pengzhang91/lean-ir-tool" target="_blank" rel="noreferrer">
                  IR Tool
                </a>{" "}
                (Wang and Zhang): each sentence comes from one rule of its grammar, and every relation stays a formula. The IR Tool also checks its
                readings with the Lean kernel; this page cannot run Lean, so this one is not checked.
              </p>
            )}
            {/* With a plain reading and the parts list below, the symbolic sentence would be a third copy. */}
            {!(shownWords && rules.parts.length > 2) && (
              <p className={`statement${shownWords ? " after-plain" : ""}`} style={{ margin: 0 }}>
                {shownWords && <span className="fr-card-formula-label">In symbols</span>}
                <MathText text={rules.statement || "This declaration has no statement to translate."} />
              </p>
            )}
            {doc ? (
              <p className="plain">
                <span className="plain-label">The author&apos;s comment: </span>
                <Inline text={doc.split(/\n\s*\n/)[0].slice(0, 400)} />
              </p>
            ) : description ? (
              <p className="plain">
                <MathText text={description} />
              </p>
            ) : null}
            {/* The parts repeat the sentence above; they help only when the statement is long. */}
            {rules.parts.length > 2 && shownWords && <span className="fr-card-formula-label parts-label">In symbols</span>}
            {rules.parts.length > 2 && (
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
              {doc ? "" : description ? " Description from LeanSearch." : ""}
            </p>

            <div className="ai-slot">
              {state.phase === "checking" && null}
              {state.phase === "idle" && (
                <AiPolish
                  provider={state.provider}
                  adds={plain ? "likely misreadings and a proof sketch" : "a plain-language reading, likely misreadings and a proof sketch"}
                  onRun={() => setAttempt((a) => a + 1)}
                />
              )}
              {state.phase === "writing" && (
                <AiWait compact title="Adding AI notes" steps={["Reading the declaration", "Asking your AI model", "Writing the notes"]} expected={14} />
              )}
              {state.phase === "off" && (
                <p className="ai-hint">
                  {plain ? "Want possible misreadings and a proof sketch?" : "Want a plain-language reading and possible misreadings?"}{" "}
                  {state.signedIn ? (
                    <Link href="/account">Add an AI key</Link>
                  ) : (
                    <SignInButton className="btn-text">Sign in and add an AI key</SignInButton>
                  )}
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
                  <div className="outline-head">
                    <h3>{isProp ? "Outline" : "In words"}</h3>
                    {isProp && (
                      <div className="zoom" role="radiogroup" aria-label="How much of the proof to show">
                        {ZOOMS.filter((z) => z.id !== "idea" || hasIdea).map((z) => (
                          <button key={z.id} type="button" role="radio" aria-checked={zoom === z.id} className={`zoom-btn${zoom === z.id ? " on" : ""}`} onClick={() => setZoom(z.id)}>
                            {z.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  {isProp && outline.length > 0 && (
                    <p className="outline-sum">
                      {counts.step} mathematical step{counts.step === 1 ? "" : "s"}
                      {counts.auto ? ` · ${counts.auto} closed by automation` : ""}
                      {counts.plumbing ? ` · ${counts.plumbing} technical step${counts.plumbing === 1 ? "" : "s"} ${zoom === "all" ? "shown" : "folded"}` : ""}
                      {counts.missing ? ` · ${counts.missing} missing` : ""}
                    </p>
                  )}
                  {(zoom === "idea" && hasIdea) || !isProp ? (
                    <IdeaLayer notes={notes} sketch={ex?.proofSketch ?? []} by={state.phase === "ready" ? state.by : null} isProp={isProp} />
                  ) : outline.length ? (
                    <CodeTip>
                    <ol className="outline">
                      {visible.map((row, i) =>
                        row.type === "fold" ? (
                          <li key={`f${i}`} className="outline-fold" style={{ paddingLeft: row.depth * 16 }}>
                            <button type="button" className="fold-btn" onClick={() => setOpen((o) => new Set(o).add(row.start))}>
                              {row.count} technical step{row.count === 1 ? "" : "s"}, checked by Lean
                            </button>
                          </li>
                        ) : (
                          <li
                            key={i}
                            style={{ paddingLeft: row.s.depth * 16 }}
                            className={`outline-${row.s.kind}${stepLine === row.s.line ? " active" : ""}`}
                            onMouseEnter={() => setStepLine(row.s.line)}
                            onMouseLeave={() => setStepLine(null)}
                          >
                            <span className="outline-line num">{row.s.line}</span>
                            <span>
                              <Words text={row.s.text} links={links ?? {}} />
                              {row.s.auto && (
                                <span className="auto-tag" title="Closed by an automatic tactic: Lean checked it, but there is no argument to read here.">
                                  automation · {row.s.auto}
                                </span>
                              )}
                            </span>
                          </li>
                        ),
                      )}
                    </ol>
                    </CodeTip>
                  ) : (
                    <p className="muted" style={{ margin: 0 }}>
                      Nothing to outline.
                    </p>
                  )}
                  {!(zoom === "idea" && hasIdea) && isProp && (
                    <p className="source-note">
                      Read from the tactics by rules. Mathematical steps are shown; rewriting, simplifying and casts are folded. Point at a
                      step to see its line.
                    </p>
                  )}
                </section>
                <section aria-label="Lean proof">
                  <h3>In Lean</h3>
                  <LeanCode source={shownBody} firstLine={bodyFirstLine} label="Lean proof" links={links} marked={proofMark} onLineClick={quote} />
                </section>
              </div>
            </section>
          )}

      <div className="grid-main">
        <div className="stack">
          {worked && <WorkedCard worked={worked} />}
          {notes && <AuthorNotes notes={notes} />}

          {(() => {
            // Rules first (every reader sees them); the AI notes add what the rules did not cover.
            const ruled = misread?.cautions ?? [];
            const aiWarnings = (ex?.warnings ?? []).filter((w) => !ruled.some((c) => c.topic === w.topic));
            const ruledSymbols = misread?.symbols ?? [];
            const aiNotation = (ex?.notation ?? []).filter((n) => !ruledSymbols.some((r) => r.sym === n.lean.trim()));
            if (!ruled.length && !aiWarnings.length && !ruledSymbols.length && !aiNotation.length) return null;
            return (
              <section className="card fade-in" aria-labelledby="misread-h">
                <div className="card-head">
                  <h2 id="misread-h">{ruled.length || aiWarnings.length ? "Where a reader could be misled" : "Symbols in this statement"}</h2>
                  <span className="note">{aiWarnings.length || aiNotation.length ? "From rules and the AI notes; check each against the source" : "Found by rules, no AI"}</span>
                </div>
                <div className="card-body">
                  {ruled.map((c, k) => (
                    <div className="warning-row" key={`r${k}`}>
                      <span className={`pill ${c.severity === "serious" ? "pill-negative" : c.severity === "caution" ? "pill-warning" : "pill-neutral"}`}>{c.title}</span>
                      <div style={{ marginTop: 6 }}>
                        <MathText text={c.message} />
                      </div>
                    </div>
                  ))}
                  {aiWarnings.map((w, k) => (
                    <div className="warning-row" key={`a${k}`}>
                      <span className={`pill ${w.severity === "serious" ? "pill-negative" : w.severity === "caution" ? "pill-warning" : "pill-neutral"}`}>
                        {TOPIC_LABEL[w.topic] ?? w.topic}
                      </span>
                      <span className="pe-ai-tag">AI</span>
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
                  {(ruledSymbols.length > 0 || aiNotation.length > 0) && (
                    <>
                      {(ruled.length > 0 || aiWarnings.length > 0) && <h3 className="misread-sub">Symbols and notation</h3>}
                      <ul className="list-plain symbol-list">
                        {ruledSymbols.map((n) => (
                          <li key={n.sym}>
                            <code>{n.sym}</code>
                            <span>
                              <MathText text={n.meaning} />
                            </span>
                          </li>
                        ))}
                        {aiNotation.map((n, k) => (
                          <li key={`a${k}`}>
                            <code style={{ overflowWrap: "anywhere" }}>{n.lean}</code>
                            <span>
                              <MathText text={n.meaning} />
                              <span className="pe-ai-tag">AI</span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              </section>
            );
          })()}
          {/* What the statement depends on comes before the optional checks. */}
          {below}
          <h2 className="check-yourself" id="check-h">
            Check it yourself <span className="section-note">optional</span>
          </h2>
          {isProp && guide && <GuidedCheck points={guide.points} findings={guide.findings} />}
          {isProp && <MeaningCheck address={address} />}
          <AskPanel ref={askRef} address={address} />
        </div>
        <div className="stack decl-rail">{rail}</div>
      </div>
    </div>
  );
}
