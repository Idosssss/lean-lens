"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { FileExplanation } from "@/lib/ai/schemas";
import { byline } from "@/lib/ai/byline";
import type { CodeLink } from "@/lib/links";
import type { PaperDoc, PaperEntry, PaperProof } from "@/lib/lean/paper";
import { track } from "@/lib/track";
import { AiPolish } from "./AiTools";
import { CodeTip } from "./CodeTip";
import { Doc, Inline } from "./Doc";
import { MathText } from "./MathText";
import { AiWait } from "./Progress";
import { SignInButton } from "./SignIn";
import { Words } from "./Words";

type Address = { owner: string; repo: string; sha: string; path: string };
type AiState =
  | { phase: "loading" }
  | { phase: "idle"; provider: string }
  | { phase: "ready"; data: FileExplanation; by: string }
  | { phase: "off"; signedIn: boolean }
  | { phase: "error"; message: string };
type AiNote = FileExplanation["decls"][number];

/**
 * A file as a paper, written for someone new to Lean: every result says what it means in plain
 * words first, with its formula underneath; proofs are paragraphs with references to earlier
 * results; names link to their definitions. Made by rules and from Mathlib. AI notes (an overview,
 * short readings of long statements, likely misreadings) are optional, from the reader's own key,
 * and shared with the Read view's explanation, so a file explained once costs nothing here.
 */
export function PaperView({ doc, links, address }: { doc: PaperDoc; links: Record<string, CodeLink>; address: Address }) {
  const [proofs, setProofs] = useState(true);
  const entries = doc.blocks.flatMap((b) => (b.k === "entry" ? [b.entry] : []));
  const headings = doc.blocks.flatMap((b) => (b.k === "heading" && b.level === 2 ? [b] : []));
  const proved = entries.filter((e) => e.proof && e.proof.paras.length > 0).length;
  const ai = usePaperAi(address);
  const notes = useMemo(() => {
    const m = new Map<string, AiNote>();
    if (ai.state.phase === "ready") for (const d of ai.state.data.decls) m.set(d.name, d);
    return m;
  }, [ai.state]);

  const intro = doc.abstract ? splitIntro(doc.abstract) : null;

  return (
    <section className="card paper-card" aria-label="Paper view">
      <div className="paper-actions">
        <span className="paper-meta">
          {entries.length} statements{headings.length > 1 ? ` in ${headings.length} sections` : ""} · {proved} proofs in words
        </span>
        <div className="paper-tools">
          <div className="seg" role="group" aria-label="Proofs">
            <button type="button" className={proofs ? "on" : ""} aria-pressed={proofs} onClick={() => setProofs(true)}>
              With proofs
            </button>
            <button type="button" className={proofs ? "" : "on"} aria-pressed={!proofs} onClick={() => setProofs(false)}>
              Statements only
            </button>
          </div>
          <button type="button" className="btn btn-secondary btn-small" onClick={() => window.print()}>
            Print or PDF
          </button>
          <button type="button" className="btn btn-primary btn-small" onClick={() => download(doc)}>
            Download LaTeX
          </button>
        </div>
      </div>

      {ai.state.phase === "idle" && (
        <div className="paper-ai">
          <AiPolish provider={ai.state.provider} adds="an overview of the file, a one-line summary of each long statement, and the misreadings to watch for" onRun={ai.run} />
        </div>
      )}
      {ai.state.phase === "loading" && ai.attempt > 0 && (
        <div className="paper-ai">
          <AiWait
            compact
            title={`Writing notes for ${entries.length} statements`}
            steps={["Reading the whole file", "Asking your AI model", "Summing up each statement", "Placing the notes in the paper"]}
            expected={Math.min(60, 12 + Math.round(entries.length * 0.6))}
            hint="The paper is complete without them; read on while they arrive."
          />
        </div>
      )}
      {ai.state.phase === "error" && (
        <p className="paper-ai paper-ai-msg">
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
          </header>

          <p className="paper-howto">
            Each result is written in <strong>plain words</strong> first, with its formula underneath. Blue words are links: point at one to see what
            it means, click it to open its definition.
            {ai.state.phase === "off" && (
              <>
                {" "}
                For AI notes as well,{" "}
                {ai.state.signedIn ? <Link href="/account">add an AI key</Link> : <SignInButton className="btn-text">sign in and add an AI key</SignInButton>}.
              </>
            )}
          </p>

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

          {ai.state.phase === "ready" && (
            <div className="paper-overview">
              <div className="paper-overview-label">Overview <span className="pe-ai-tag">AI</span></div>
              <p>
                <MathText text={ai.state.data.summary} />
              </p>
              <div className="paper-ai-by">Written by {ai.state.by} from the source. It explains; it does not check.</div>
            </div>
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
            <p className="paper-mains">
              <span className="paper-mains-label">Main results.</span>{" "}
              {doc.mainResults.map((m, i) => (
                <span key={m.num}>
                  {i > 0 && (i === doc.mainResults.length - 1 ? " and " : ", ")}
                  <a href={`#paper-${m.num}`} className="paper-ref">
                    {m.label} {m.num}
                  </a>{" "}
                  (<Inline text={m.title} />)
                </span>
              ))}
              .
            </p>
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
            return <Entry key={i} e={b.entry} showProof={proofs} links={links} note={notes.get(b.entry.name)} />;
          })}
        </article>
      </CodeTip>
    </section>
  );
}

/** The Read view's AI explanation of this file: looked up for free first, written only when asked. */
function usePaperAi({ owner, repo, sha, path }: Address) {
  const [attempt, setAttempt] = useState(0);
  const key = `${owner}/${repo}@${sha}:${path}~${attempt}`;
  const [got, setGot] = useState<{ key: string; value: AiState } | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    const done = (value: AiState) => setGot({ key, value });
    const qs = new URLSearchParams({ owner, repo, sha, path, ...(attempt === 0 ? { cached: "1" } : {}) });
    if (attempt > 0) track("explain", `/${owner}/${repo}?path=${encodeURIComponent(path)}&view=paper`);
    fetch(`/api/explain-file?${qs}`, { signal: ctrl.signal })
      .then(async (res) => {
        const j = await res.json().catch(() => ({}));
        if (res.ok && j.result) done({ phase: "ready", data: j.result, by: byline(j.meta) });
        else if (res.ok && j.none) done({ phase: "idle", provider: j.meta?.provider ?? "your AI model" });
        else if (j.needsKey) done({ phase: "off", signedIn: !!j.signedIn });
        else done({ phase: "error", message: j.error ?? `The AI notes failed (${res.status}).` });
      })
      .catch((e) => {
        if (e.name !== "AbortError") done({ phase: "error", message: "Could not reach the server." });
      });
    return () => ctrl.abort();
  }, [owner, repo, sha, path, key, attempt]);
  const state: AiState = got && got.key === key ? got.value : { phase: "loading" };
  return { state, attempt, run: () => setAttempt((a) => a + 1) };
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
    .map((part, i) => (i % 2 ? part : part.replace(/`([^`\s]+)`/g, (m, n: string) => (links[n] || links[n.replace(/^.*\./, "")] ? `⟦\`${n.replace(/^.*\./, "")}\`|${n}⟧` : m))))
    .join("");
}

/** Formulas longer than this (counted without LaTeX commands) fold away under the words. */
const LONG_FORMULA = 200;

function Entry({ e, showProof, links, note }: { e: PaperEntry; showProof: boolean; links: Record<string, CodeLink>; note?: AiNote }) {
  const isResult = ["Theorem", "Lemma", "Example"].includes(e.label);
  const lean = e.statusSource === "Lean";
  const gap = /gap|axiom|admit/i.test(e.status) || (/sorry/i.test(e.status) && !/^no sorry/i.test(e.status));
  const tone = gap ? "warn" : lean && /proved/i.test(e.status) ? "ok" : "plain";
  const short = e.name.replace(/^.*\./, "");
  const words = e.words?.trim() || null;
  const formula = e.statement.trim();
  const sameAsWords = !!words && formula.replace(/\s+/g, "") === words.replace(/\s+/g, "");
  const length = formula.replace(/\\[a-zA-Z]+|[{}$]/g, "").length;
  const listed = !!words && words.includes("\n");
  // Definitions say it all in words; a theorem's formula stays in view unless it is long.
  const fold = !!words && (!isResult || listed || length > LONG_FORMULA);
  // A theorem with both: the formula first and in full, the words under it.
  const formulaFirst = isResult && !!words && !!formula && !sameAsWords && !aiShortNeeded(words);
  // A one-line AI summary helps where the words themselves are long; where they are missing, it is the reading.
  const aiShort = note?.statement && (!words || aiShortNeeded(words)) ? note.statement : null;

  return (
    <div className={`paper-entry${e.main ? " is-main" : ""}`} id={`paper-${e.num}`}>
      <div className="pe-head">
        <span className="pe-label">
          {e.label} {e.num}
        </span>
        {e.title ? (
          <span className="pe-title">
            <Inline text={e.title} />
          </span>
        ) : (
          <code className="pe-name">{short}</code>
        )}
        <span className="pe-meta">
          {e.main && <span className="paper-main-tag">Main result</span>}
          {(isResult || tone === "warn") && (
            <span className={`paper-status ${tone}`} title={lean ? "From Lean's report" : "Read from the text; Lean has not been run here"}>
              {e.status}
            </span>
          )}
          <a className="paper-lean" href={e.href} title="Open this declaration with its code">
            {e.title && <code>{short}</code>} line {e.line} →
          </a>
        </span>
      </div>

      {aiShort && (
        <p className="pe-short">
          <span className="pe-short-label">{words ? "In short" : "In words"}</span> <MathText text={aiShort} />
          <span className="pe-ai-tag">AI</span>
        </p>
      )}

      {formulaFirst ? (
        <>
          {/* A theorem: its formula leads (the lecturer's note), and the words follow as its reading. */}
          <div className="pe-formula alone">
            <div className="pe-formula-body">
              <MathText text={formula} />
            </div>
          </div>
          <p className={`pe-words words-after${listed ? " is-listed" : ""}`}>
            <span className="pe-formula-label">In words</span>
            <Words text={linkCode(words!, links)} links={links} />
          </p>
        </>
      ) : (
        <>
        {words && (
          <p className={`pe-words${listed ? " is-listed" : ""}`}>
            <Words text={linkCode(words, links)} links={links} />
          </p>
        )}

        {formula && !sameAsWords &&
          (fold ? (
            <details className="pe-formula fold">
              <summary>In symbols</summary>
              <div className="pe-formula-body">
                <MathText text={formula} />
              </div>
            </details>
          ) : (
            <div className={`pe-formula${words || aiShort ? "" : " alone"}`}>
              {(words || aiShort) && <span className="pe-formula-label">In symbols</span>}
              <div className="pe-formula-body">
                <MathText text={formula} />
              </div>
            </div>
          ))}
        </>
      )}

      {e.cautions.map((c, i) => (
        <p key={i} className={`pe-caution${c.severity === "serious" ? " is-serious" : c.severity === "note" ? " is-note" : ""}`}>
          <span className="pe-caution-label">{c.title}</span> <MathText text={c.message} />
        </p>
      ))}
      {note?.caution && (
        <p className="pe-caution">
          <span className="pe-caution-label">Watch out</span> <MathText text={note.caution} />
          <span className="pe-ai-tag">AI</span>
        </p>
      )}

      {e.remark && (
        <p className="paper-remark">
          <span className="paper-remark-label">The author&apos;s comment.</span> <Inline text={e.remark} />
        </p>
      )}

      {showProof && e.proof && <Proof p={e.proof} href={e.href} links={links} />}
    </div>
  );
}

function Proof({ p, href, links }: { p: PaperProof; href: string; links: Record<string, CodeLink> }) {
  if (p.paras.length === 0 && !p.gap) return null;
  // Only `sorry`: say so once, as the exercise it usually is.
  if (p.paras.length === 0)
    return (
      <div className="paper-proof is-missing">
        <p className="paper-proof-p">
          <em className="paper-proof-label">Proof.</em> Not written yet. The file leaves it as <code>sorry</code>, Lean&apos;s placeholder for a missing proof.
        </p>
      </div>
    );
  const done = !p.gap && !p.more;
  return (
    <div className="paper-proof">
      {p.paras.map((para, i) => (
        <p key={i} className={`paper-proof-p d${para.depth}`}>
          {i === 0 && <em className="paper-proof-label">Proof. </em>}
          <Words text={linkCode(para.text, links)} links={links} />
          {i === p.paras.length - 1 && done && <span className="paper-qed" aria-label="end of proof"> ∎</span>}
        </p>
      ))}
      {(p.routine > 0 || p.more > 0 || p.gap) && (
        <p className="paper-proof-note">
          {p.gap && <span className="warn">Unfinished: a step is left as sorry. </span>}
          {p.more > 0 && (
            <>
              {p.more} further steps are on <a href={href}>the theorem page</a>.{" "}
            </>
          )}
          {p.routine > 0 && `${p.routine} routine ${p.routine === 1 ? "step" : "steps"} (rewriting, unfolding) left out; Lean checks ${p.routine === 1 ? "it" : "them"}.`}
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

export function toLatex(doc: PaperDoc): string {
  const body = doc.blocks
    .map((b) => {
      if (b.k === "heading") return `\\${b.level === 2 ? "section" : "subsection"}*{${texText(b.text)}}\n`;
      if (b.k === "prose") return `${texText(b.text)}\n`;
      const e = b.entry;
      const env = ENV[e.label] ?? "remark";
      const head = e.title ? `[${texText(e.title)}]` : "";
      const remark = e.remark ? `\n\n\\noindent\\textit{The author's comment.} ${texText(e.remark)}` : "";
      const leanName = texText(e.name.replace(/^.*\./, ""));
      return `\\begin{${env}}${head}\\label{paper-${e.num}}\n${e.words ? `${texWords(e.words)}${e.statement ? `\n\n\\noindent\\textit{In symbols.} ${texText(e.statement)}` : ""}` : texText(e.statement)}\n\\end{${env}}\n\\noindent{\\small\\texttt{${leanName}}, line ${e.line}: ${texText(e.status)} (${e.statusSource === "Lean" ? "checked by Lean" : "read from the text"}).}${remark}${texProof(e.proof)}\n`;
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

function download(doc: PaperDoc) {
  const blob = new Blob([toLatex(doc)], { type: "application/x-tex;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${doc.title.replace(/[^\w.-]+/g, "_") || "lean-lens"}.tex`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Words too long to scan (a list, or more than a few lines): an AI one-line summary goes first instead. */
function aiShortNeeded(words: string): boolean {
  return words.includes("\n") || words.length > 260;
}
