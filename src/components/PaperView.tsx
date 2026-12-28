"use client";

import { own } from "@/lib/lean/table";
import { useEffect, useRef, useState } from "react";
import type { Explanation, Proofs } from "@/lib/ai/schemas";
import { byline } from "@/lib/ai/byline";
import type { CodeLink } from "@/lib/links";
import type { PaperDoc, PaperEntry, PaperProof } from "@/lib/lean/paper";
import { track } from "@/lib/track";
import type { AskAnswer } from "@/lib/ai/schemas";
import { AiPolish, FailureNote, post, type Failure } from "./AiTools";
import { CodeTip } from "./CodeTip";
import { Doc, Inline } from "./Doc";
import { MathText } from "./MathText";
import { leanSpans } from "./LeanSnippet";
import { AiSetup } from "./AiSetup";
import { shouldRunNow } from "@/lib/ai/client";
import { Walkthrough } from "./Walkthrough";
import { Words } from "./Words";

type Address = { owner: string; repo: string; sha: string; path: string };
/** An explanation of one result, and who wrote it. */
type Told = { x: Explanation; by: string };
type AiState = { phase: "looking" } | { phase: "off"; signedIn: boolean } | { phase: "idle"; provider: string } | { phase: "writing"; first: string } | { phase: "done" } | { phase: "error"; message: string };
type Mode = "full" | "math" | "statements";

/** Groups written without another click; a longer file asks again, so that opening it cannot use up a day of free requests. */
const GROUPS_AT_ONCE = 6;

/**
 * A file set out like a page on GitHub: the authors' headings and comments, each result stated exactly, its
 * proof explained step by step, and the original Lean under it, every step pointing at its line. Statements
 * come from rules and Mathlib. The explanations are AI: written in advance for some repositories, otherwise
 * by the reader's own AI, a few results at a time, and shared with later readers. Until they arrive, the
 * rules' outline of the proof stands in their place.
 */
export function PaperView({ doc, links, address }: { doc: PaperDoc; links: Record<string, CodeLink>; address: Address }) {
  const [mode, setMode] = useState<Mode>("full");
  const entries = doc.blocks.flatMap((b) => (b.k === "entry" ? [b.entry] : []));
  const headings = doc.blocks.flatMap((b) => (b.k === "heading" && b.level === 2 ? [b] : []));
  const ai = useProofs(address, doc.batches);
  const told = (e: PaperEntry): Told | null => (e.explained ? { x: e.explained, by: SAVED_BYLINE } : (ai.told.get(e.name) ?? null));
  const explained = entries.filter((e) => told(e)).length;
  const left = doc.batches.slice(ai.written).reduce((n, b) => n + b.size, 0);
  const adds = explained ? `the other ${left === 1 ? "result" : `${left} results`} explained` : "every proof explained step by step";

  const intro = doc.abstract ? splitIntro(doc.abstract) : null;

  return (
    <section className="card paper-card" aria-label="Paper view">
      <div className="paper-actions">
        <span className="paper-meta">
          {entries.length} results{headings.length > 1 ? ` in ${headings.length} sections` : ""} · {explained} explained by AI
        </span>
        <div className="paper-tools">
          <div className="seg" role="group" aria-label="What to show">
            {(
              [
                ["full", "Proofs and Lean"],
                ["math", "Proofs"],
                ["statements", "Statements"],
              ] as const
            ).map(([m, label]) => (
              <button key={m} type="button" className={mode === m ? "on" : ""} aria-pressed={mode === m} onClick={() => setMode(m)}>
                {label}
              </button>
            ))}
          </div>
          <button type="button" className="btn btn-secondary btn-small" onClick={() => window.print()}>
            Print or PDF
          </button>
          <button type="button" className="btn btn-primary btn-small" onClick={() => download(doc, new Map(entries.flatMap((e) => { const t = told(e); return t ? [[e.name, t.x] as const] : []; })))}>
            Download LaTeX
          </button>
        </div>
      </div>

      {ai.state.phase === "idle" && left > 0 && (
        <div className="paper-ai">
          <AiPolish provider={ai.state.provider} adds={adds} label="Explain the proofs" requests={doc.batches.length - ai.written} onRun={ai.run} />
        </div>
      )}
      {ai.state.phase === "off" && left > 0 && (
        <div className="paper-ai">
          <AiSetup signedIn={ai.state.signedIn} adds={adds} onReady={ai.run} />
        </div>
      )}
      {ai.state.phase === "writing" && (
        <p className="paper-ai paper-ai-msg" aria-live="polite">
          Explaining the proofs: {explained} of {entries.length} ready. They appear below as they are written.{" "}
          <button type="button" className="btn-text" onClick={ai.stop}>
            Stop
          </button>
        </p>
      )}
      {ai.state.phase === "error" && (
        <p className="paper-ai paper-ai-msg" role="alert">
          {ai.state.message}{" "}
          <button type="button" className="btn-text" onClick={ai.run}>
            Try again
          </button>
        </p>
      )}

      <CodeTip>
        <article className="paper">
          <header className="paper-head">
            <h1>
              <Inline text={doc.title} />
            </h1>
            <p className="paper-sub">{doc.subtitle}</p>
            {doc.aboutSimple && <p className="paper-lead">{doc.aboutSimple}</p>}
            {doc.about && (
              <p className="paper-about">
                <MathText text={doc.about} />
              </p>
            )}
          </header>

          {(doc.overview.sentences.length > 0 || doc.overview.tactics.length > 0) && (
            <section className="paper-facts" aria-label="What is in this file">
              <div className="paper-overview-label">What is in this file</div>
              {doc.overview.sentences.map((t, i) => (
                <p key={i}>
                  <Words text={t} links={links} />
                </p>
              ))}
              {doc.overview.tactics.length > 0 && (
                <details className="paper-more paper-tactics">
                  <summary>
                    The {doc.overview.tactics.length} tactics its proofs use, and what each does
                  </summary>
                  <dl>
                    {doc.overview.tactics.map((t) => (
                      <div key={t.name}>
                        <dt>
                          <code>{t.name}</code>
                          <span className="paper-tactic-n">
                            {t.proofs} {t.proofs === 1 ? "proof" : "proofs"}
                          </span>
                        </dt>
                        <dd>
                          <MathText text={t.meaning} />
                        </dd>
                      </div>
                    ))}
                  </dl>
                </details>
              )}
            </section>
          )}

          {intro && (
            <div className="paper-abstract">
              <div className="paper-abstract-label">{doc.mainResults.length || headings.length ? "Introduction" : "The author's introduction"}</div>
              <Doc text={intro.lead} />
              {intro.rest && (
                <details className="paper-more">
                  <summary>Read the rest of the introduction</summary>
                  <Doc text={intro.rest} />
                </details>
              )}
            </div>
          )}

          {doc.mainResults.length > 0 && (
            <nav className="paper-mains" aria-label="Main results">
              <div className="paper-mains-label">{doc.mainResults.length === 1 ? "The main result" : "The main results"}</div>
              <ul>
                {doc.mainResults.map((m) => (
                  <li key={m.num}>
                    <a href={`#paper-${m.num}`}>
                      <span className="pm-num">
                        {m.label} {m.num}
                      </span>
                      <span className="pm-title">
                        <Inline text={m.title} />
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          )}

          {headings.length > 1 && (
            <nav className="paper-toc" aria-label="Contents">
              <div className="paper-toc-label">Contents</div>
              <ol>
                {headings.map((h) => (
                  <li key={h.id}>
                    <a href={`#${h.id}`}>
                      <Inline text={h.text} />
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
          )}

          {entries.length > 4 && (
            <details className="paper-jump">
              <summary>Jump to one of the {entries.length} results</summary>
              <ol>
                {entries.map((e) => (
                  <li key={e.num}>
                    <a href={`#paper-${e.num}`}>
                      <span className="pm-num">
                        {e.label} {e.num}
                      </span>
                      <code>{e.name.replace(/^.*\./, "")}</code>
                    </a>
                  </li>
                ))}
              </ol>
            </details>
          )}

          {doc.blocks.map((b, i) => {
            if (b.k === "heading")
              return b.level === 2 ? (
                <h2 key={i} id={b.id} className="paper-h2">
                  <Inline text={b.text} />
                </h2>
              ) : (
                <h3 key={i} id={b.id} className="paper-h3">
                  <Inline text={b.text} />
                </h3>
              );
            if (b.k === "prose")
              return (
                <div key={i} className="paper-prose">
                  <Doc text={b.text} max={1400} />
                </div>
              );
            return <Entry key={i} e={b.entry} mode={mode} links={links} told={told(b.entry)} waiting={ai.waiting.has(b.entry.name)} address={address} />;
          })}

          {explained > 0 && (
            <footer className="paper-foot">
              Explanations by AI ({[...new Set(entries.flatMap((e) => told(e)?.by ?? []))].join("; ")}). They explain; they do not check. The Lean is
              what counts.
            </footer>
          )}
        </article>
      </CodeTip>
    </section>
  );
}

const SAVED_BYLINE = "Claude, written in advance";

/**
 * The proofs explained by the reader's AI, one group after another. First only saved and shared answers are
 * looked up, which is free; new ones are written when asked for, or by themselves when the reader has AI on
 * automatic. Results already written stay when a later group fails.
 */
function useProofs({ owner, repo, sha, path }: Address, batches: PaperDoc["batches"]) {
  const [written, setWritten] = useState(0);
  const [told, setTold] = useState<ReadonlyMap<string, Told>>(() => new Map());
  const [state, setState] = useState<AiState>(batches.length ? { phase: "looking" } : { phase: "done" });
  // Bumped to start writing; 0 is the free look at what exists.
  const [round, setRound] = useState(0);
  const at = useRef(0);
  const stopped = useRef<AbortController | null>(null);

  useEffect(() => {
    if (at.current >= batches.length) return;
    const ctrl = new AbortController();
    stopped.current = ctrl;
    const ask = async (first: string, cached: boolean) => {
      const qs = new URLSearchParams({ owner, repo, sha, path, decl: first, ...(cached ? { cached: "1" } : {}) });
      const res = await fetch(`/api/explain-proofs?${qs}`, { signal: ctrl.signal });
      return { ok: res.ok, status: res.status, j: await res.json().catch(() => ({})) };
    };
    (async () => {
      let writing = round > 0;
      let budget = GROUPS_AT_ONCE;
      if (writing) track("explain", `/${owner}/${repo}?path=${encodeURIComponent(path)}&view=paper`);
      while (at.current < batches.length) {
        const { first } = batches[at.current];
        if (writing) setState({ phase: "writing", first });
        const { ok, status, j } = await ask(first, !writing);
        if (ctrl.signal.aborted) return;
        if (ok && j.result) {
          const by = byline(j.meta);
          setTold((m) => new Map([...m, ...(j.result as Proofs).results.map(({ name, ...x }) => [name, { x, by }] as const)]));
          setWritten(++at.current);
          if (writing && !j.saved && --budget === 0 && at.current < batches.length) return setState({ phase: "idle", provider: j.meta?.provider ?? "your AI" });
          continue;
        }
        if (ok && j.none) {
          const provider = j.meta?.provider ?? "your AI model";
          if (!shouldRunNow(provider)) return setState({ phase: "idle", provider });
          writing = true;
          continue;
        }
        if (j.needsKey) return setState({ phase: "off", signedIn: !!j.signedIn });
        return setState({ phase: "error", message: j.error ?? `The explanation failed (${status}).` });
      }
      setState({ phase: "done" });
    })().catch((e) => {
      if (e.name !== "AbortError") setState({ phase: "error", message: "Could not reach the server." });
    });
    return () => ctrl.abort();
  }, [owner, repo, sha, path, batches, round]);

  const first = state.phase === "writing" ? state.first : null;
  return {
    state,
    told,
    written,
    waiting: new Set(first ? [first] : []),
    run: () => setRound((r) => r + 1),
    stop: () => {
      stopped.current?.abort();
      setState({ phase: "idle", provider: "your AI model" });
    },
  };
}

/** The first paragraphs of a long introduction, and the rest to open on request. */
function splitIntro(text: string): { lead: string; rest: string | null } {
  const paras = text.replace(/\r/g, "").split(/\n\s*\n/);
  let n = 0;
  let len = 0;
  while (n < paras.length && (n === 0 || len + paras[n].length < 520)) len += paras[n++].length;
  const rest = paras.slice(n).join("\n\n").trim();
  return { lead: paras.slice(0, n).join("\n\n"), rest: rest || null };
}

/** `lemma` names that have a link become links, keeping their code look. */
function linkCode(text: string, links: Record<string, CodeLink>): string {
  return text
    .split(/(⟦[^⟧]*⟧)/)
    .map((part, i) => (i % 2 ? part : part.replace(/`([^`\s]+)`/g, (m, n: string) => (own(links, n) || own(links, n.replace(/^.*\./, "")) ? `⟦\`${n.replace(/^.*\./, "")}\`|${n}⟧` : m))))
    .join("");
}

function Entry({ e, mode, links, told, waiting, address }: { e: PaperEntry; mode: Mode; links: Record<string, CodeLink>; told: Told | null; waiting: boolean; address: Address }) {
  const isResult = ["Theorem", "Lemma", "Example"].includes(e.label);
  const lean = e.statusSource === "Lean";
  const gap = /gap|axiom|admit/i.test(e.status) || (/sorry/i.test(e.status) && !/^no sorry/i.test(e.status));
  const tone = gap ? "warn" : lean && /proved/i.test(e.status) ? "ok" : "plain";
  const short = e.name.replace(/^.*\./, "");
  const words = e.words?.trim() || null;
  const formula = e.statement.trim();
  const sameAsWords = !!words && formula.replace(/\s+/g, "") === words.replace(/\s+/g, "");
  // The line of the Lean a step points at, lit until another one is chosen.
  const [line, setLine] = useState<number | null>(null);
  const code = mode === "full";
  const [walking, setWalking] = useState(false);

  return (
    <div className={`paper-entry${e.main ? " is-main" : ""}`} id={`paper-${e.num}`}>
      <div className="pe-head">
        <h3 className="pe-label">
          {e.label} {e.num} <code className="pe-name">{short}</code>
        </h3>
        <span className="pe-meta">
          {e.main && <span className="paper-main-tag">Main result</span>}
          {(isResult || tone === "warn") && (
            <span className={`paper-status ${tone}`} title={lean ? "From Lean's report" : "Read from the text; Lean has not been run here"}>
              {e.status}
            </span>
          )}
          <a className="paper-lean" href={e.href} title="Open this declaration on its own page">
            Open →
          </a>
        </span>
      </div>

      {(e.comment || e.title) && (
        <blockquote className="pe-comment">
          <Inline text={e.comment ? clip(e.comment.replace(/\s+/g, " ").trim(), 700) : e.title!} />
        </blockquote>
      )}

      {mode !== "statements" && (
        <section className="pe-box pe-plain" aria-label="In plain words">
          <h4>
            In plain words <span className="pe-ai-tag">AI</span>
          </h4>
          {e.simple && <p className="pe-simple">{e.simple}</p>}
          {told && (
            <p className="pe-means">
              <MathText text={told.x.plainReading} />
            </p>
          )}
          <Simpler key={e.name} address={{ ...address, decl: e.name }} kind={isResult ? "result" : "definition"} first={!e.simple && !told} />
        </section>
      )}

      {(words || formula) && (
        <section className="pe-box pe-exact" aria-label={isResult ? "The exact statement" : "The exact definition"}>
          <h4>{isResult ? "The exact statement" : "The exact definition"}</h4>
          {words && (
            <div className="pe-words">
              <Words text={linkCode(words, links)} links={links} />
            </div>
          )}
          {formula && !sameAsWords && (
            <div className={words ? "pe-formula" : "pe-words"}>
              <MathText text={formula} />
            </div>
          )}
        </section>
      )}

      {e.cautions.map((c, i) => (
        <p key={i} className={`pe-caution${c.severity === "serious" ? " is-serious" : c.severity === "note" ? " is-note" : ""}`}>
          <span className="pe-caution-label">{c.title}</span> <MathText text={c.message} />
        </p>
      ))}
      {mode !== "statements" &&
        told?.x.warnings.map((w, i) => (
          <p key={`w${i}`} className={`pe-caution${w.severity === "serious" ? " is-serious" : w.severity === "note" ? " is-note" : ""}`}>
            <span className="pe-caution-label">Watch out</span> <MathText text={w.message} />
          </p>
        ))}

      {mode !== "statements" &&
        (told && told.x.proofSketch.length > 0 ? (
          <Steps e={e} told={told} line={code ? line : null} onLine={code ? setLine : null} onWalk={() => setWalking(true)} />
        ) : (
          e.proof && <Proof p={e.proof} href={e.href} links={links} waiting={waiting} />
        ))}

      {code && <Source code={e.source} from={e.line} line={line} />}
      {walking && told && (
        <Walkthrough e={e} x={told.x} by={told.by} words={words ? linkCode(words, links) : formula || told.x.plainReading} links={links} address={{ ...address, decl: e.name }} onClose={() => setWalking(false)} />
      )}
    </div>
  );
}

/** Asked of the reader's AI when a result is still hard to follow. */
const SIMPLER = (kind: string) =>
  `Explain this ${kind} to a smart reader who is new to the subject. First one short sentence in everyday words, with no symbols. Then one small concrete example with actual numbers or sets, worked out in short lines. Say what it means, not how to prove it. No Lean, no jargon without explaining it, under 110 words.`;

/** One press, and the result is said again in everyday words with a small example. */
function Simpler({ address, kind, first }: { address: Address & { decl: string }; kind: string; first: boolean }) {
  const [state, setState] = useState<"idle" | "busy" | { a: string; by: string } | Failure>("idle");
  const ask = async () => {
    setState("busy");
    const out = await post<AskAnswer>("/api/ask", { ...address, question: SIMPLER(kind) });
    setState("failure" in out ? out.failure : { a: out.result.answer, by: out.by });
  };
  if (typeof state === "object" && "a" in state)
    return (
      <div className="pe-simpler" aria-live="polite">
        <Doc text={state.a} />
        <span className="pe-by">Written by {state.by}</span>
      </div>
    );
  return (
    <div className="pe-ask">
      <button type="button" className="pe-ask-btn" disabled={state === "busy"} onClick={ask}>
        {state === "busy" ? "Writing it more simply…" : first ? "Explain this in simple words" : "Say it more simply, with an example"}
      </button>
      {typeof state === "object" && <FailureNote f={state} retry={ask} />}
    </div>
  );
}

const clip = (t: string, n: number) => (t.length > n ? t.slice(0, n).replace(/\s+\S*$/, "") + " …" : t);

/** The line of the file a quoted piece of Lean stands on, or null when the source does not contain it. */
function lineOf(e: PaperEntry, lean: string): number | null {
  const i = lean ? e.source.indexOf(lean) : -1;
  return i < 0 ? null : e.line + (e.source.slice(0, i).match(/\n/g)?.length ?? 0);
}

/** The proof as an AI explains it: numbered steps, each with the line of Lean that carries it out. */
function Steps({ e, told, line, onLine, onWalk }: { e: PaperEntry; told: Told; line: number | null; onLine: ((n: number) => void) | null; onWalk: () => void }) {
  const one = told.x.proofSketch.length === 1;
  return (
    <div className="paper-proof">
      <p className="paper-proof-label">
        Proof, explained <span className="pe-ai-tag">AI</span>
        {!one && (
          <button type="button" className="pe-walk" onClick={onWalk}>
            Walk through it
          </button>
        )}
      </p>
      <ol className={one ? "pe-steps is-one" : "pe-steps"}>
        {told.x.proofSketch.map((s, i) => {
          const at = onLine ? lineOf(e, s.lean) : null;
          return (
            <li key={i}>
              <div className="pe-step">
                <Step text={s.step} />
              {at !== null && (
                <button type="button" className={`pe-at${line === at ? " on" : ""}`} aria-pressed={line === at} onClick={() => onLine!(at)}>
                  line {at}
                </button>
              )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** A step, with the short title some of them open with ("Lower bound, counting.") set in bold. */
function Step({ text }: { text: string }) {
  const lead = /^([A-Z][^.$`:;]{2,44}[.:])\s+(?=\S)/.exec(text)?.[1];
  if (!lead || lead.split(" ").length > 4) return <MathText text={text} />;
  return (
    <>
      <strong>{lead}</strong> <MathText text={text.slice(lead.length).trim()} />
    </>
  );
}

/** Lines of Lean shown before the reader asks for the rest. */
const SHOWN = 12;

/** The author's Lean as GitHub shows it: line numbers of the file, and the chosen line lit and brought into view. */
function Source({ code, from, line }: { code: string; from: number; line: number | null }) {
  const lines = code.split("\n");
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLPreElement>(null);
  const all = open || lines.length <= SHOWN + 4 || (line !== null && line >= from + SHOWN);
  useEffect(() => {
    if (line !== null) box.current?.querySelector(".is-lit")?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [line]);
  return (
    <div className="pe-source">
      <div className="pe-source-head">The Lean code</div>
      <pre ref={box} tabIndex={0} aria-label="The Lean code">
        <code>
          {(all ? lines : lines.slice(0, SHOWN)).map((l, i) => (
            <span key={i} className={`pe-line${line === from + i ? " is-lit" : ""}`}>
              <span className="pe-n" aria-hidden="true">
                {from + i}
              </span>
              <span className="pe-code">{l ? leanSpans(l) : " "}</span>
            </span>
          ))}
        </code>
      </pre>
      {!all && (
        <button type="button" className="pe-all" onClick={() => setOpen(true)}>
          Show all {lines.length} lines
        </button>
      )}
    </div>
  );
}

/** The rules' outline of a proof, shown until an explanation is there. */
function Proof({ p, href, links, waiting }: { p: PaperProof; href: string; links: Record<string, CodeLink>; waiting: boolean }) {
  if (p.paras.length === 0 && !p.gap) return null;
  // Only `sorry`: say so once, as the exercise it usually is.
  if (p.paras.length === 0)
    return (
      <p className="paper-proof is-missing">
        Not proved yet: the file leaves it as <code>sorry</code>, Lean&apos;s placeholder for a missing proof.
      </p>
    );
  return (
    <div className="paper-proof">
      <p className="paper-proof-label">
        Outline of the proof {waiting && <span className="paper-proof-wait">an explanation is being written…</span>}
      </p>
      {p.paras.map((para, i) => (
        <p key={i} className={`paper-proof-p d${para.depth}`}>
          <Words text={linkCode(para.text, links)} links={links} />
        </p>
      ))}
      {(p.more > 0 || p.gap) && (
        <p className="paper-proof-note">
          {p.gap && <span className="warn">Unfinished: a step is left as sorry. </span>}
          {p.more > 0 && (
            <>
              {p.more} further steps are on <a href={href}>the theorem page</a>.
            </>
          )}
        </p>
      )}
    </div>
  );
}

/* ---------------- LaTeX ---------------- */

/** Escape LaTeX's special characters in prose, leaving $…$ math untouched; `code` becomes \texttt. */
function texText(raw: string): string {
  // Linked names (⟦label|Name⟧) print as their label.
  const s = raw.replace(/⟦([^|⟧]*)\|[^⟧]*⟧/g, "$1");
  return s
    .split(/(\$\$[\s\S]+?\$\$|\$[^$]+\$)/g)
    .map((part, i) => {
      if (i % 2 === 1) return part;
      return part
        .replace(/^#{1,6}\s+(.+)$/gm, "@@HEAD$1@@")
        .replace(/^(\s*)[-*] /gm, "$1@@BULLET@@")
        .replace(/\[([^\]]+?) (\d+)\]\(#paper-\d+\)/g, "@@REF$1@@$2@@")
        .replace(/\\/g, "\\textbackslash{}")
        .replace(/([&%#_{}])/g, "\\$1")
        .replace(/~/g, "\\textasciitilde{}")
        .replace(/\^/g, "\\textasciicircum{}")
        .replace(/`([^`]+)`/g, (_, c: string) => `\\texttt{${c}}`)
        .replace(/\*\*([^*]+)\*\*/g, "\\textbf{$1}")
        .replace(/@@REF(.+?)@@(\d+)@@/g, (_, label: string, n: string) => `${label}~\\ref{paper-${n}}`)
        .replace(/@@HEAD(.+?)@@/g, (_, h: string) => `\\textbf{${h}}\\par`)
        .replace(/@@BULLET@@/g, "\\par\\noindent\\textbullet\\ ");
    })
    .join("");
}

/** A plain reading for LaTeX: its "• " lines become an itemize list. */
function texWords(words: string): string {
  const out: string[] = [];
  let open = false;
  for (const line of words.split("\n")) {
    const item = line.startsWith("• ");
    if (item && !open) out.push("\\begin{itemize}");
    if (!item && open) out.push("\\end{itemize}");
    open = item;
    out.push(item ? `\\item ${texText(line.slice(2))}` : texText(line));
  }
  if (open) out.push("\\end{itemize}");
  return out.join("\n");
}

const ENV: Record<string, string> = { Theorem: "theorem", Lemma: "lemma", Example: "example", Definition: "definition", Structure: "definition", Class: "definition", Inductive: "definition", Instance: "remark", Axiom: "axiom" };

/** An explained proof for LaTeX, marked as the AI's; null when there is none. */
function texTold(x: Explanation | undefined): string | null {
  if (!x || x.proofSketch.length === 0) return null;
  const steps = x.proofSketch.map((s) => `\\item ${texText(s.step)}`).join("\n");
  return `\n\\begin{proof}[Proof, explained by AI]\n\\begin{enumerate}\n${steps}\n\\end{enumerate}\n\\end{proof}`;
}

function texProof(p: PaperProof | null): string {
  if (!p || (p.paras.length === 0 && !p.gap)) return "";
  const paras = p.paras.map((x) => (x.depth > 0 ? `\\begin{quote}\n${texText(x.text)}\n\\end{quote}` : texText(x.text))).join("\n\n");
  const notes = [p.gap ? "This proof has a gap: a step is left as sorry." : "", p.more ? `${p.more} further steps are omitted.` : "", p.routine ? `${p.routine} routine ${p.routine === 1 ? "step is" : "steps are"} left out; Lean checks ${p.routine === 1 ? "it" : "them"}.` : ""]
    .filter(Boolean)
    .join(" ");
  return `\n\\begin{proof}\n${paras}${notes ? `\n\n{\\small\\itshape ${notes}}` : ""}\n\\end{proof}`;
}

/**
 * Lean names and comments carry Unicode (mul_right_injective₀, ⟨a, b⟩, α) that pdflatex refuses
 * ("Unicode character ₀ not set up"). Declaring the usual ones keeps the file compiling under
 * pdflatex, which Overleaf uses by default; XeLaTeX and LuaLaTeX read them anyway.
 */
const UNICODE_CHARS: [string, string][] = [
  ..."₀₁₂₃₄₅₆₇₈₉".split("").map((c, i): [string, string] => [c, `\\ensuremath{_{${i}}}`]),
  ..."⁰¹²³⁴⁵⁶⁷⁸⁹".split("").map((c, i): [string, string] => [c, `\\ensuremath{^{${i}}}`]),
  ["ᵢ", "\\ensuremath{_{i}}"], ["ⱼ", "\\ensuremath{_{j}}"], ["ₙ", "\\ensuremath{_{n}}"], ["ₘ", "\\ensuremath{_{m}}"], ["ₖ", "\\ensuremath{_{k}}"],
  ["⁻", "\\ensuremath{^{-}}"], ["ᶜ", "\\ensuremath{^{c}}"], ["ᵀ", "\\ensuremath{^{T}}"], ["ˣ", "\\ensuremath{^{\\times}}"],
  ["α", "\\ensuremath{\\alpha}"], ["β", "\\ensuremath{\\beta}"], ["γ", "\\ensuremath{\\gamma}"], ["δ", "\\ensuremath{\\delta}"], ["ε", "\\ensuremath{\\varepsilon}"],
  ["ζ", "\\ensuremath{\\zeta}"], ["η", "\\ensuremath{\\eta}"], ["θ", "\\ensuremath{\\theta}"], ["ι", "\\ensuremath{\\iota}"], ["κ", "\\ensuremath{\\kappa}"],
  ["λ", "\\ensuremath{\\lambda}"], ["μ", "\\ensuremath{\\mu}"], ["ν", "\\ensuremath{\\nu}"], ["ξ", "\\ensuremath{\\xi}"], ["π", "\\ensuremath{\\pi}"],
  ["ρ", "\\ensuremath{\\rho}"], ["σ", "\\ensuremath{\\sigma}"], ["τ", "\\ensuremath{\\tau}"], ["φ", "\\ensuremath{\\varphi}"], ["χ", "\\ensuremath{\\chi}"],
  ["ψ", "\\ensuremath{\\psi}"], ["ω", "\\ensuremath{\\omega}"], ["Γ", "\\ensuremath{\\Gamma}"], ["Δ", "\\ensuremath{\\Delta}"], ["Σ", "\\ensuremath{\\Sigma}"],
  ["Π", "\\ensuremath{\\Pi}"], ["Ω", "\\ensuremath{\\Omega}"],
  ["ℕ", "\\ensuremath{\\mathbb{N}}"], ["ℤ", "\\ensuremath{\\mathbb{Z}}"], ["ℚ", "\\ensuremath{\\mathbb{Q}}"], ["ℝ", "\\ensuremath{\\mathbb{R}}"], ["ℂ", "\\ensuremath{\\mathbb{C}}"],
  ["→", "\\ensuremath{\\to}"], ["←", "\\ensuremath{\\leftarrow}"], ["↔", "\\ensuremath{\\leftrightarrow}"], ["↦", "\\ensuremath{\\mapsto}"],
  ["∀", "\\ensuremath{\\forall}"], ["∃", "\\ensuremath{\\exists}"], ["¬", "\\ensuremath{\\neg}"], ["∧", "\\ensuremath{\\wedge}"], ["∨", "\\ensuremath{\\vee}"],
  ["≤", "\\ensuremath{\\le}"], ["≥", "\\ensuremath{\\ge}"], ["≠", "\\ensuremath{\\ne}"], ["≡", "\\ensuremath{\\equiv}"], ["≃", "\\ensuremath{\\simeq}"], ["≅", "\\ensuremath{\\cong}"],
  ["∈", "\\ensuremath{\\in}"], ["∉", "\\ensuremath{\\notin}"], ["⊆", "\\ensuremath{\\subseteq}"], ["⊂", "\\ensuremath{\\subset}"], ["∩", "\\ensuremath{\\cap}"], ["∪", "\\ensuremath{\\cup}"],
  ["∣", "\\ensuremath{\\mid}"], ["∘", "\\ensuremath{\\circ}"], ["×", "\\ensuremath{\\times}"], ["•", "\\ensuremath{\\bullet}"], ["∑", "\\ensuremath{\\sum}"], ["∏", "\\ensuremath{\\prod}"],
  ["∞", "\\ensuremath{\\infty}"], ["∅", "\\ensuremath{\\emptyset}"], ["⊤", "\\ensuremath{\\top}"], ["⊥", "\\ensuremath{\\bot}"], ["⊢", "\\ensuremath{\\vdash}"],
  ["⟨", "\\ensuremath{\\langle}"], ["⟩", "\\ensuremath{\\rangle}"], ["↑", "\\ensuremath{\\uparrow}"], ["√", "\\ensuremath{\\surd}"], ["⌊", "\\ensuremath{\\lfloor}"],
  ["⌋", "\\ensuremath{\\rfloor}"], ["⌈", "\\ensuremath{\\lceil}"], ["⌉", "\\ensuremath{\\rceil}"], ["‖", "\\ensuremath{\\|}"], ["∫", "\\ensuremath{\\int}"], ["∂", "\\ensuremath{\\partial}"],
  ["𝓝", "\\ensuremath{\\mathcal{N}}"], ["⁅", "["], ["⁆", "]"], ["⦃", "\\{"], ["⦄", "\\}"],
];
/** Already known to LaTeX's UTF-8 support; declaring them again only prints warnings. */
const LATEX_KNOWS = new Set("¹²³→←¬×•⟨⟩↑‖".split(""));
const UNICODE_PREAMBLE = `\\usepackage{newunicodechar}\n${UNICODE_CHARS.filter(([c]) => !LATEX_KNOWS.has(c))
  .map(([c, t]) => `\\newunicodechar{${c}}{${t}}`)
  .join("\n")}`;

export function toLatex(doc: PaperDoc, told: ReadonlyMap<string, Explanation> = new Map()): string {
  const body = doc.blocks
    .map((b) => {
      if (b.k === "heading") return `\\${b.level === 2 ? "section" : "subsection"}*{${texText(b.text)}}\n`;
      if (b.k === "prose") return `${texText(b.text)}\n`;
      const e = b.entry;
      const env = ENV[e.label] ?? "remark";
      const head = e.title ? `[${texText(e.title)}]` : "";
      const remark = e.remark ? `\n\n\\noindent\\textit{The author's comment.} ${texText(e.remark)}` : "";
      const leanName = texText(e.name.replace(/^.*\./, ""));
      return `\\begin{${env}}${head}\\label{paper-${e.num}}\n${e.words ? `${texWords(e.words)}${e.statement ? `\n\n\\noindent\\textit{In symbols.} ${texText(e.statement)}` : ""}` : texText(e.statement)}\n\\end{${env}}\n\\noindent{\\small\\texttt{${leanName}}, line ${e.line}: ${texText(e.status)} (${e.statusSource === "Lean" ? "checked by Lean" : "read from the text"}).}${remark}${texTold(told.get(e.name)) ?? texProof(e.proof)}\n`;
    })
    .join("\n");
  const mains = doc.mainResults.length
    ? `\\noindent\\textbf{Main results.} ${doc.mainResults.map((m) => `${m.label}~\\ref{paper-${m.num}} (${texText(m.title)})`).join(", ")}.\n`
    : "";
  return `% Generated by Lean Lens (https://lean-lens.vercel.app) from ${doc.subtitle}
% Statements come from Mathlib's informal descriptions and Lean Lens's rule-based translation; proofs from its proof reader.
\\documentclass[11pt]{article}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath,amssymb,amsthm}
\\usepackage[margin=2.5cm]{geometry}
${UNICODE_PREAMBLE}
\\newtheorem{theorem}{Theorem}
\\newtheorem{lemma}[theorem]{Lemma}
\\newtheorem{axiom}[theorem]{Axiom}
\\theoremstyle{definition}
\\newtheorem{definition}[theorem]{Definition}
\\newtheorem{example}[theorem]{Example}
\\theoremstyle{remark}
\\newtheorem{remark}[theorem]{Remark}
\\title{${texText(doc.title)}}
\\author{}
\\date{${texText(doc.subtitle)}}
\\begin{document}
\\maketitle
${doc.abstract ? `\\begin{abstract}\n${texText(doc.abstract.slice(0, 2000))}\n\\end{abstract}\n` : ""}
${mains}
${body}
\\end{document}
`;
}

function download(doc: PaperDoc, told: ReadonlyMap<string, Explanation>) {
  const blob = new Blob([toLatex(doc, told)], { type: "application/x-tex;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${doc.title.replace(/[^\w.-]+/g, "_") || "lean-lens"}.tex`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
