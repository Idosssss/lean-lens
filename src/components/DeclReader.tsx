"use client";

import { SignInButton } from "./SignIn";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Explanation } from "@/lib/ai/schemas";
import { locate } from "@/lib/lean/highlight";
import { LeanCode, type CodeRange } from "./LeanCode";
import { MathText } from "./MathText";
import { AskPanel, MeaningCheck, type AskHandle } from "./AiTools";
import type { CodeLink } from "@/lib/links";
import { byline } from "@/lib/ai/byline";
import { AiWait } from "./Progress";

export interface ReaderDecl {
  fullName: string;
  kind: string;
  source: string;
  startLine: number;
  /** Offset in `source` where the proof or body starts; `source.length` if there is none. */
  bodyOffset: number;
  hasProof: boolean;
}

type Result =
  | { phase: "ready"; explanation: Explanation; by: string }
  | { phase: "off"; message: string; signedIn: boolean }
  | { phase: "error"; message: string };
type State = { phase: "loading" } | Result;

const ROLE_LABEL: Record<string, string> = {
  variable: "Variable",
  hypothesis: "Hypothesis",
  conclusion: "Conclusion",
  field: "Field",
  constructor: "Constructor",
  value: "Value",
};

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
}: {
  owner: string;
  repo: string;
  sha: string;
  path: string;
  decl: ReaderDecl;
  /** Server-rendered trust panel, shown beside the proof. */
  rail?: ReactNode;
  /** Server-rendered cards that follow the proof (dependencies). */
  below?: ReactNode;
  /** Names in the code that link to their definitions. */
  links?: Record<string, CodeLink>;
  /** Lines marked by a shared link. */
  marked?: { from: number; to: number } | null;
}) {
  const askRef = useRef<AskHandle>(null);
  const quote = (line: number, text: string) => askRef.current?.quote(line, text);
  const address = { owner, repo, sha, path, decl: decl.fullName };
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; value: Result } | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const requestKey = `${owner}/${repo}@${sha}:${path}#${decl.fullName}~${attempt}`;
  // A result for an older request means this one is still loading.
  const state: State = result && result.key === requestKey ? result.value : { phase: "loading" };

  useEffect(() => {
    const ctrl = new AbortController();
    const done = (value: Result) => setResult({ key: requestKey, value });
    const qs = new URLSearchParams({ owner, repo, sha, path, decl: decl.fullName });
    fetch(`/api/explain?${qs}`, { signal: ctrl.signal })
      .then(async (res) => {
        const j = await res.json().catch(() => ({}));
        if (res.ok && j.result) done({ phase: "ready", explanation: j.result, by: byline(j.meta) });
        else if (j.needsKey) done({ phase: "off", message: j.error ?? "AI explanations need a key.", signedIn: !!j.signedIn });
        else done({ phase: "error", message: j.error ?? `The explanation failed (${res.status}).` });
      })
      .catch((e) => {
        if (e.name !== "AbortError") done({ phase: "error", message: "Could not reach the server." });
      });
    return () => ctrl.abort();
  }, [owner, repo, sha, path, decl.fullName, requestKey]);

  const signature = decl.source.slice(0, decl.bodyOffset);
  const body = decl.source.slice(decl.bodyOffset);
  const sigLines = signature.match(/\n/g)?.length ?? 0;
  // When the proof starts on its own line (`... :=` then a newline), show it from that line.
  // Otherwise it starts mid-line, after `:=`; pad it so its columns match the source.
  const ownLine = /^[ \t]*\n/.test(body);
  const shownBody = ownLine ? body.replace(/^[ \t]*\n/, "") : signature.slice(signature.lastIndexOf("\n") + 1).replace(/[^\t]/g, " ") + body;
  const bodyFirstLine = decl.startLine + sigLines + (ownLine ? 1 : 0);

  const ex = state.phase === "ready" ? state.explanation : null;

  const { sigRanges, bodyRanges, linked } = useMemo(() => {
    const sigRanges: CodeRange[] = [];
    const bodyRanges: CodeRange[] = [];
    const linked = new Set<number>();
    if (!ex) return { sigRanges, bodyRanges, linked };
    ex.parts.forEach((p, i) => {
      const r = locate(signature, p.lean);
      if (r) {
        sigRanges.push({ ...r, id: i });
        linked.add(i);
      }
    });
    ex.proofSketch.forEach((s, j) => {
      const r = locate(shownBody, s.lean);
      if (r) {
        bodyRanges.push({ ...r, id: 100 + j });
        linked.add(100 + j);
      }
    });
    return { sigRanges, bodyRanges, linked };
  }, [ex, signature, shownBody]);

  const activeList = active === null ? [] : [active];

  return (
    <div className="stack">
      <section className="card" aria-labelledby="statement-h">
        <div className="card-head">
          <h2 id="statement-h">Statement</h2>
          <span className="note hide-phone">Point at a line on the left to find it in the Lean</span>
        </div>
        <div className="reader">
          <section aria-label="In mathematics">
            <h3>In mathematics</h3>
            {state.phase === "loading" && <Skeleton />}
            {state.phase === "off" && <Off message={state.message} signedIn={state.signedIn} />}
            {state.phase === "error" && <Failed message={state.message} retry={() => setAttempt((a) => a + 1)} />}
            {ex && (
              <div className="fade-in">
                <p className="statement" style={{ margin: 0 }}>
                  <MathText text={ex.statement} />
                </p>
                <p className="plain">{ex.plainReading}</p>
                {ex.parts.length > 0 && (
                  <ul className="parts">
                    {ex.parts.map((p, i) => (
                      <li key={i}>
                        <button
                          type="button"
                          className={`part${active === i ? " active" : ""}`}
                          onMouseEnter={() => setActive(i)}
                          onMouseLeave={() => setActive(null)}
                          onFocus={() => setActive(i)}
                          onBlur={() => setActive(null)}
                          aria-describedby={linked.has(i) ? undefined : "unlinked-note"}
                        >
                          <span className="role">
                            {ROLE_LABEL[p.role] ?? p.role}
                            {!linked.has(i) && <span className="sr-only"> (not found in the source)</span>}
                          </span>
                          <MathText text={p.math} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="ai-note">
                  Written by {state.phase === "ready" ? state.by : "AI"} from the source, {ex.confidence} confidence. It explains; it does not check. The Lean on the right is
                  what counts.
                </p>
              </div>
            )}
          </section>
          <section aria-label="In Lean">
            <h3>In Lean</h3>
            <LeanCode source={signature} firstLine={decl.startLine} ranges={sigRanges} active={activeList} onHover={setActive} label="Lean statement" links={links} marked={marked} onLineClick={quote} />
          </section>
        </div>
      </section>

      <div className="grid-main">
      <div className="stack">
      {decl.hasProof && (
        <section className="card" aria-labelledby="proof-h">
          <div className="card-head">
            <h2 id="proof-h">{["theorem", "lemma", "example"].includes(decl.kind) ? "Proof" : "Definition"}</h2>
            <span className="note num">
              Lines {bodyFirstLine}–{bodyFirstLine + (shownBody.replace(/\s+$/, "").match(/\n/g)?.length ?? 0)}
            </span>
          </div>
          <div className="reader proof">
            <section aria-label="The argument">
              <h3>{["theorem", "lemma", "example"].includes(decl.kind) ? "The argument" : "In words"}</h3>
              {state.phase === "loading" && <Skeleton short />}
              {state.phase === "off" && <p className="muted" style={{ margin: 0 }}>A proof sketch appears here once AI explanations are on.</p>}
              {state.phase === "error" && <p className="muted" style={{ margin: 0 }}>No sketch: the explanation failed above.</p>}
              {ex &&
                (ex.proofSketch.length ? (
                  <ol className="steps">
                    {ex.proofSketch.map((s, j) => (
                      <li
                        key={j}
                        className={active === 100 + j ? "active" : undefined}
                        onMouseEnter={() => setActive(100 + j)}
                        onMouseLeave={() => setActive(null)}
                      >
                        <MathText text={s.step} />
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="muted" style={{ margin: 0 }}>
                    No argument to summarise: the proof is missing or is only sorry.
                  </p>
                ))}
            </section>
            <section aria-label="Lean proof">
              <h3>In Lean</h3>
              <LeanCode
                source={shownBody}
                firstLine={bodyFirstLine}
                ranges={bodyRanges}
                active={activeList}
                onHover={setActive}
                label="Lean proof"
                links={links}
                marked={marked}
                onLineClick={quote}
              />
            </section>
          </div>
        </section>
      )}

      {ex && (ex.warnings.length > 0 || ex.notation.length > 0) && (
        <section className="card" aria-labelledby="misread-h">
          <div className="card-head">
            <h2 id="misread-h">Where a reader could be misled</h2>
            <span className="note">Suggested by Claude; check each against the source</span>
          </div>
          <div className="card-body">
            {ex.warnings.length === 0 && <p className="muted" style={{ margin: "0 0 8px" }}>No traps found in the statement.</p>}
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
                <h3 style={{ fontSize: 13, fontWeight: 500, color: "var(--muted)", margin: "18px 0 6px" }}>Notation</h3>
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
        {["theorem", "lemma", "example"].includes(decl.kind) && <MeaningCheck address={address} />}
        <AskPanel ref={askRef} address={address} />
        {below}
      </div>
      <div className="stack">{rail}</div>
      </div>
    </div>
  );
}

const EXPLAIN_STEPS = [
  "Reading the declaration",
  "Collecting the definitions it uses",
  "Asking your AI model",
  "Writing the statement in mathematics",
  "Matching each part to the Lean",
];

function Skeleton({ short }: { short?: boolean }) {
  if (short) {
    return (
      <div aria-hidden="true">
        <div className="sk w90" />
        <div className="sk w80" />
        <div className="sk w60" />
        <p className="ai-note">The proof sketch arrives with the statement.</p>
      </div>
    );
  }
  return (
    <AiWait
      steps={EXPLAIN_STEPS}
      expected={18}
      hint="Meanwhile the code, the trust checks and the definitions to read first are all ready below. Once written, the answer is saved to your account and opens instantly next time."
    />
  );
}

function Off({ message, signedIn }: { message: string; signedIn: boolean }) {
  return (
    <div className="empty">
      <p style={{ margin: "0 0 10px" }}>{message}</p>
      {signedIn ? (
        <Link className="btn btn-primary btn-small" href="/account">
          Add a key
        </Link>
      ) : (
        <SignInButton className="btn btn-primary btn-small" next="/account">
          Sign in to add a key
        </SignInButton>
      )}
      <p style={{ margin: "10px 0 0", fontSize: 13 }}>The statement, the trust checks and the dependencies on this page do not need AI and are complete.</p>
    </div>
  );
}

function Failed({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div>
      <p style={{ margin: "0 0 8px" }}>{message}</p>
      <button className="btn btn-secondary" onClick={retry}>
        Try again
      </button>
    </div>
  );
}
