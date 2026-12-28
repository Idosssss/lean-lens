"use client";

import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import type { AskAnswer, CheckResult } from "@/lib/ai/schemas";
import { Doc } from "./Doc";
import { MathText } from "./MathText";
import { byline } from "@/lib/ai/byline";
import { PROVIDERS } from "@/lib/ai/catalog";
import { AiWait } from "./Progress";
import { track } from "@/lib/track";
import { LeanSnippet } from "./LeanSnippet";
import { AiSetup } from "./AiSetup";
import { useAutoAi } from "@/lib/ai/client";

export interface DeclAddress {
  owner: string;
  repo: string;
  sha: string;
  path: string;
  decl: string;
}

export type Failure = { message: string; needsKey?: boolean; signedIn?: boolean };

export async function post<T>(url: string, body: object): Promise<{ result: T; by: string } | { failure: Failure }> {
  if (url.includes("/api/ask")) track("ask", url);
  else if (url.includes("/api/check")) track("check", url);
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    if (res.ok && j.result) return { result: j.result as T, by: byline(j.meta) };
    return { failure: { message: j.error ?? `Failed (${res.status}).`, needsKey: j.needsKey, signedIn: j.signedIn } };
  } catch {
    return { failure: { message: "Could not reach the server." } };
  }
}

export function FailureNote({ f, retry }: { f: Failure; retry: () => void }) {
  if (f.needsKey) return <AiSetup signedIn={!!f.signedIn} adds="an answer" onReady={retry} />;
  return (
    <p className="form-error" role="alert">
      {f.message}
    </p>
  );
}

const SEVERITY: Record<string, string> = { serious: "pill-negative", caution: "pill-warning", note: "pill-neutral" };
const VERDICT: Record<CheckResult["verdict"], { label: string; cls: string }> = {
  matches: { label: "Says what you mean", cls: "pill-positive" },
  differs: { label: "Differs from what you mean", cls: "pill-negative" },
  unclear: { label: "Unclear", cls: "pill-warning" },
};

/** The reader writes the theorem they expect; the model lists every difference from the Lean statement. */
export function MeaningCheck({ address }: { address: DeclAddress }) {
  const [intended, setIntended] = useState("");
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<{ result: CheckResult; by: string } | { failure: Failure } | null>(null);
  const compare = async () => {
    setBusy(true);
    setOut(await post<CheckResult>("/api/check", { ...address, intended }));
    setBusy(false);
  };

  return (
    <section className="card" aria-labelledby="intent-h">
      <div className="card-head">
        <h2 id="intent-h">Does it say what you mean?</h2>
        <span className="note">Write the theorem as in a paper; LaTeX is fine</span>
      </div>
      <div className="card-body">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            compare();
          }}
        >
          <textarea
            className="input textarea"
            rows={3}
            value={intended}
            maxLength={4000}
            onChange={(e) => setIntended(e.target.value)}
            placeholder="e.g. For every natural number $n$ there is a prime $p \ge n$."
            aria-label="The theorem you intend"
          />
          {intended.trim() && (
            <div className="check-preview">
              <span className="muted">Preview: </span>
              <MathText text={intended} />
            </div>
          )}
          <div className="key-actions" style={{ marginTop: 10 }}>
            <button className="btn btn-primary btn-small" type="submit" disabled={busy || intended.trim().length < 3}>
              {busy ? "Comparing…" : "Compare with the Lean"}
            </button>
          </div>
        </form>
        {busy && (
          <div style={{ marginTop: 14 }}>
            <AiWait
              compact
              steps={["Reading the Lean statement and its definitions", "Reading your version", "Comparing them point by point"]}
              expected={14}
            />
          </div>
        )}
        {!busy && out && "failure" in out && <FailureNote f={out.failure} retry={compare} />}
        {!busy && out && "result" in out && (
          <div className="check-out fade-in">
            <div className="check-verdict">
              <span className={`pill ${VERDICT[out.result.verdict].cls}`}>{VERDICT[out.result.verdict].label}</span>
              <span className="muted" style={{ fontSize: 12 }}>
                {out.result.confidence} confidence
              </span>
            </div>
            <p style={{ margin: "8px 0" }}>
              <MathText text={out.result.summary} />
            </p>
            {out.result.differences.map((d, i) => (
              <div className="warning-row" key={i}>
                <span className={`pill ${SEVERITY[d.severity] ?? "pill-neutral"}`}>{d.aspect}</span>
                <div className="diff-grid">
                  <div>
                    <div className="field-label">You wrote</div>
                    <MathText text={d.intended} />
                  </div>
                  <div>
                    <div className="field-label">The Lean says</div>
                    {d.lean ? <code className="chip">{d.lean}</code> : <span className="muted">–</span>}
                  </div>
                </div>
                <div style={{ marginTop: 6 }}>
                  <MathText text={d.explanation} />
                </div>
              </div>
            ))}
            {out.result.suggestion && (
              <>
                <div className="field-label" style={{ marginTop: 12 }}>
                  A Lean statement closer to yours (not checked by Lean)
                </div>
                <LeanSnippet block code={out.result.suggestion} />
              </>
            )}
            <p className="ai-note">Written by {out.by}. A careful second reading, not a proof; Lean is the final word.</p>
          </div>
        )}
      </div>
    </section>
  );
}

export interface AskHandle {
  quote: (line: number, text: string) => void;
}

const STARTERS = ["Say this simply", "Give me a small example", "Why is each hypothesis needed?", "What is the idea of the proof?"];

/** Questions about this declaration, with the conversation kept on the page. `about` is sent with each question, unseen: what the reader is looking at. */
export const AskPanel = forwardRef<AskHandle, { address: DeclAddress; starters?: string[]; about?: string }>(function AskPanel({ address, starters = STARTERS, about }, ref) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<{ q: string; a: string; by: string }[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const section = useRef<HTMLElement>(null);

  useImperativeHandle(ref, () => ({
    quote(line, text) {
      setQ(`Line ${line}: \`${text.trim()}\`\nWhat does this line do?`);
      section.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      setTimeout(() => box.current?.focus(), 250);
    },
  }));

  const ask = async (ready?: string) => {
    const question = (ready ?? q).trim();
    if (question.length < 2) return;
    setBusy(true);
    setFailure(null);
    setPending(question);
    setQ("");
    const out = await post<AskAnswer>("/api/ask", { ...address, question: about ? `${about}\n\n${question}` : question, history: history.map(({ q, a }) => ({ q, a })) });
    setBusy(false);
    setPending(null);
    if ("failure" in out) {
      setQ(question); // give the question back so it can be sent again
      return setFailure(out.failure);
    }
    setHistory((h) => [...h, { q: question, a: out.result.answer, by: out.by }]);
  };

  return (
    <section className="card" aria-labelledby="ask-h" ref={section}>
      <div className="card-head">
        <h2 id="ask-h">{about ? "Ask about this step" : "Ask about this"}</h2>
        {!about && <span className="note hide-phone">Click a line number in the code to ask about that line</span>}
      </div>
      <div className="card-body">
        {(history.length > 0 || pending) && (
          <ol className="chat">
            {history.map((h, i) => (
              <li key={i}>
                <div className="chat-q">{h.q}</div>
                <div className="chat-a fade-in">
                  <Doc text={h.a} />
                  <div className="ai-note" style={{ marginTop: 6 }}>
                    {h.by}
                  </div>
                </div>
              </li>
            ))}
            {pending && (
              <li>
                <div className="chat-q">{pending}</div>
                <div className="chat-a">
                  <AiWait compact steps={["Reading the declaration", "Thinking about your question", "Writing the answer"]} expected={10} />
                </div>
              </li>
            )}
          </ol>
        )}
        {history.length === 0 && !pending && (
          <div className="ask-ideas" role="group" aria-label="Questions to start with">
            {starters.map((s) => (
              <button key={s} type="button" className="chip-btn" disabled={busy} onClick={() => ask(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            ask();
          }}
        >
          <textarea
            ref={box}
            className="input textarea"
            rows={2}
            value={q}
            maxLength={4000}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) ask();
            }}
            placeholder={about ? "Your own question about this step" : "e.g. Why is the hypothesis hn needed? What does omega prove here?"}
            aria-label="Your question"
          />
          <div className="key-actions" style={{ marginTop: 8 }}>
            <button className="btn btn-primary btn-small" type="submit" disabled={busy || q.trim().length < 2}>
              {busy ? "Thinking…" : "Ask"}
            </button>
            <span className="muted hide-phone" style={{ fontSize: 12 }}>
              ⌘/Ctrl + Enter
            </span>
          </div>
        </form>
        {failure && <FailureNote f={failure} retry={() => ask()} />}
      </div>
    </section>
  );
});

/**
 * The one way to ask AI for its notes: what they add, what they cost, one button, and a choice to have
 * them written by themselves from now on. Shown only when nothing is saved yet.
 */
export function AiPolish({ provider, adds, onRun, label = "Add AI notes", requests = 1 }: { provider: string; adds: string; onRun: () => void; label?: string; requests?: number }) {
  const [auto, setAuto] = useAutoAi(provider === PROVIDERS.openrouter.label);
  return (
    <div className="ai-polish">
      <span className="ai-polish-icon" aria-hidden="true">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
          <path d="M12 3l1.8 4.9L19 9.7l-5.2 1.8L12 16.4l-1.8-4.9L5 9.7l5.2-1.8z" fill="currentColor" />
          <path d="M18.5 15l.8 2.1 2.2.8-2.2.8-.8 2.1-.8-2.1-2.2-.8 2.2-.8z" fill="currentColor" opacity=".7" />
        </svg>
      </span>
      <div className="ai-polish-text">
        <div className="ai-polish-title">AI notes</div>
        <div className="ai-polish-sub">
          Adds {adds}. {requests === 1 ? "One request" : `${requests} requests`}, {provider === PROVIDERS.openrouter.label ? "free" : `on your ${provider} key`}.
          <label className="ai-auto">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Always do this for me
          </label>
        </div>
      </div>
      <button type="button" className="btn btn-ai btn-small" onClick={onRun}>
        {label}
      </button>
    </div>
  );
}
