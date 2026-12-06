"use client";

import { useState } from "react";
import type { PaperDoc, PaperEntry, PaperProof } from "@/lib/lean/paper";
import { Doc, Inline } from "./Doc";
import { MathText } from "./MathText";

/**
 * A file as a paper: the authors' sections, numbered statements, proofs written out as
 * paragraphs with references to earlier results, ready to print or to download as LaTeX.
 * Statements come from Mathlib's descriptions and the rule-based translation; no AI.
 */
export function PaperView({ doc }: { doc: PaperDoc }) {
  const [proofs, setProofs] = useState(true);
  const entries = doc.blocks.flatMap((b) => (b.k === "entry" ? [b.entry] : []));
  const headings = doc.blocks.flatMap((b) => (b.k === "heading" && b.level === 2 ? [b] : []));
  const proved = entries.filter((e) => e.proof && e.proof.paras.length > 0).length;

  return (
    <section className="card paper-card" aria-label="Paper view">
      <div className="paper-actions">
        <span className="paper-meta">
          {entries.length} statements{headings.length > 1 ? ` in ${headings.length} sections` : ""} · {proved} proofs in words · made by rules, without AI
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

      <article className="paper">
        <header className="paper-head">
          <h1>
            <Inline text={doc.title} />
          </h1>
          <p className="paper-sub">{doc.subtitle}</p>
        </header>

        {doc.abstract && (
          <div className="paper-abstract">
            <div className="paper-abstract-label">Abstract</div>
            <Doc text={doc.abstract} max={1800} />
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
          return <Entry key={i} e={b.entry} showProof={proofs} />;
        })}
      </article>
    </section>
  );
}

function Entry({ e, showProof }: { e: PaperEntry; showProof: boolean }) {
  const isResult = e.label === "Theorem" || e.label === "Lemma";
  const lean = e.statusSource === "Lean";
  const gap = /gap|axiom|admit/i.test(e.status) || (/sorry/i.test(e.status) && !/^no sorry/i.test(e.status));
  const tone = gap ? "warn" : lean && /proved/i.test(e.status) ? "ok" : "plain";
  return (
    <div className={`paper-entry${e.main ? " is-main" : ""}`} id={`paper-${e.num}`}>
      <p>
        <strong className="paper-label">
          {e.label} {e.num}
        </strong>
        {e.title && (
          <span className="paper-title">
            {" "}
            (<Inline text={e.title} />)
          </span>
        )}
        <strong>.</strong>{" "}
        <span className={isResult ? "paper-stmt" : undefined}>
          <MathText text={e.statement} />
        </span>
      </p>
      {e.remark && (
        <p className="paper-remark">
          <span className="paper-remark-label">The author&apos;s comment.</span> <Inline text={e.remark} />
        </p>
      )}
      <p className="paper-margin">
        <span className={`paper-status ${tone}`} title={lean ? "From Lean's report" : "Read from the text; Lean has not been run here"}>
          {e.status}
        </span>
        {e.main && <span className="paper-main-tag">Main result</span>}
        <a className="paper-lean" href={e.href}>
          <code>{e.name.replace(/^.*\./, "")}</code> · line {e.line}
        </a>
      </p>
      {showProof && e.proof && <Proof p={e.proof} href={e.href} />}
    </div>
  );
}

function Proof({ p, href }: { p: PaperProof; href: string }) {
  if (p.paras.length === 0 && !p.gap) return null;
  return (
    <div className="paper-proof">
      {p.paras.map((para, i) => (
        <p key={i} className={`paper-proof-p d${para.depth}`}>
          {i === 0 && <em className="paper-proof-label">Proof. </em>}
          <Inline text={para.text} />
          {i === p.paras.length - 1 && !p.more && <span className="paper-qed" aria-label="end of proof"> ∎</span>}
        </p>
      ))}
      {(p.routine > 0 || p.more > 0 || p.gap) && (
        <p className="paper-proof-note">
          {p.gap && <span className="warn">This proof has a gap: a step is left as sorry. </span>}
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
function texText(s: string): string {
  return s
    .split(/(\$\$[\s\S]+?\$\$|\$[^$]+\$)/g)
    .map((part, i) => {
      if (i % 2 === 1) return part;
      return part
        .replace(/\[([^\]]+?) (\d+)\]\(#paper-\d+\)/g, "@@REF$1@@$2@@")
        .replace(/\\/g, "\\textbackslash{}")
        .replace(/([&%#_{}])/g, "\\$1")
        .replace(/~/g, "\\textasciitilde{}")
        .replace(/\^/g, "\\textasciicircum{}")
        .replace(/`([^`]+)`/g, (_, c: string) => `\\texttt{${c}}`)
        .replace(/\*\*([^*]+)\*\*/g, "\\textbf{$1}")
        .replace(/@@REF(.+?)@@(\d+)@@/g, (_, label: string, n: string) => `${label}~\\ref{paper-${n}}`);
    })
    .join("");
}

const ENV: Record<string, string> = { Theorem: "theorem", Lemma: "lemma", Example: "example", Definition: "definition", Structure: "definition", Class: "definition", Inductive: "definition", Instance: "remark", Axiom: "axiom" };

function texProof(p: PaperProof | null): string {
  if (!p || (p.paras.length === 0 && !p.gap)) return "";
  const paras = p.paras.map((x) => (x.depth > 0 ? `\\begin{quote}\n${texText(x.text)}\n\\end{quote}` : texText(x.text))).join("\n\n");
  const notes = [p.gap ? "This proof has a gap: a step is left as sorry." : "", p.more ? `${p.more} further steps are omitted.` : "", p.routine ? `${p.routine} routine steps are left out; Lean checks them.` : ""]
    .filter(Boolean)
    .join(" ");
  return `\n\\begin{proof}\n${paras}${notes ? `\n\n{\\small\\itshape ${notes}}` : ""}\n\\end{proof}`;
}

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
      return `\\begin{${env}}${head}\\label{paper-${e.num}}\n${texText(e.statement)}\n\\end{${env}}\n\\noindent{\\small\\texttt{${leanName}}, line ${e.line}: ${texText(e.status)} (${e.statusSource === "Lean" ? "checked by Lean" : "read from the text"}).}${remark}${texProof(e.proof)}\n`;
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
