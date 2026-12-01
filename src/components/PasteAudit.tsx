"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { CASE_STUDIES } from "@/data/case-studies";
import { auditPaste, type AuditedDecl, type Finding } from "@/lib/lean/paste-audit";
import { Inline } from "./Doc";
import { StatusMark } from "./icons";
import { MathText } from "./MathText";
import { track } from "@/lib/track";
import { LeanSnippet } from "./LeanSnippet";

const DRAFT = "lean-lens:paste-draft";
const ROLE: Record<string, string> = { variable: "Let", structure: "Let", hypothesis: "Assume", conclusion: "Then" };

const noSubscribe = () => () => {};

/** `/paste?case=off-by-one` opens with that case study loaded (the home page's "Spot the flaw" cards). */
function readCase(): string | null {
  try {
    const id = new URLSearchParams(window.location.search).get("case");
    return CASE_STUDIES.some((c) => c.id === id) ? id : null;
  } catch {
    return null;
  }
}

function readDraft(): string {
  try {
    return localStorage.getItem(DRAFT) ?? "";
  } catch {
    return "";
  }
}

/** One overall verdict per declaration, from the worst thing found. */
export function verdict(a: AuditedDecl): { tone: Finding["tone"]; label: string } {
  if (a.decl.flags.some((f) => f.kind === "sorry" || f.kind === "admit")) return { tone: "negative", label: "sorry written here" };
  if (a.sorryPath && a.sorryPath.length > 1) return { tone: "negative", label: "Depends on sorry" };
  if (a.findings.some((f) => f.tone === "negative")) return { tone: "negative", label: "Proves less than it says" };
  if (a.axiomPaths.length) return { tone: "warning", label: "Rests on an axiom" };
  if (a.nativePath) return { tone: "warning", label: "Trusts the compiler" };
  if (a.findings.some((f) => f.tone === "warning")) return { tone: "warning", label: "Read carefully" };
  return { tone: "neutral", label: "Nothing suspicious in the text" };
}

function Chain({ names, end }: { names: string[]; end: string }) {
  return (
    <ol className="sorry-path">
      {names.map((n, i) => (
        <li key={n + i} className={i === names.length - 1 ? "here" : undefined}>
          <a href={`#paste-${n}`}>
            <code>{n.replace(/^.*\./, "")}</code>
          </a>
          {i === names.length - 1 && <span className="sorry-tag">{end}</span>}
        </li>
      ))}
    </ol>
  );
}

export function DeclCard({ a }: { a: AuditedDecl }) {
  const v = verdict(a);
  const d = a.decl;
  return (
    <section className="card paste-decl" id={`paste-${d.name}`} aria-label={d.name}>
      <div className="card-head">
        <h2>
          <code>{d.name}</code> <span className="decl-kind">· {d.kind} · line {d.startLine}</span>
        </h2>
        {d.kind !== "axiom" && <span className={`pill pill-${v.tone}`}>{v.label}</span>}
        {d.kind === "axiom" && <span className="pill pill-warning">Assumed, not proved</span>}
      </div>
      <div className="card-body">
        {a.rules?.statement && (
          <p className="statement paste-statement">
            <MathText text={a.rules.statement} />
          </p>
        )}
        {a.definition && (
          <p className="def-math">
            <MathText text={a.definition} />
          </p>
        )}
        {a.rules && a.rules.parts.length > 1 && (
          <ul className="paste-parts">
            {a.rules.parts.map((p, i) => (
              <li key={i}>
                <span className="role">{ROLE[p.role] ?? p.role}</span>
                <MathText text={p.math} />
                <LeanSnippet className="paste-lean" code={p.lean.replace(/\s+/g, " ")} />
              </li>
            ))}
          </ul>
        )}

        {(a.findings.length > 0 || (a.sorryPath && a.sorryPath.length > 1) || a.axiomPaths.length > 0 || !!a.nativePath || a.hidden.length > 0) && (
          <ul className="checks paste-checks">
            {a.findings.map((f, i) => (
              <li className="check" key={i}>
                <StatusMark tone={f.tone} />
                <div>
                  <div className="check-title">{f.title}</div>
                  <div className="check-detail">
                    <Inline text={f.detail} />
                  </div>
                </div>
              </li>
            ))}
            {a.sorryPath && a.sorryPath.length > 1 && (
              <li className="check">
                <StatusMark tone="negative" />
                <div>
                  <div className="check-title">Depends on sorry through</div>
                  <div className="check-detail">
                    <Chain names={a.sorryPath} end="sorry written" />
                  </div>
                </div>
              </li>
            )}
            {a.axiomPaths.map((p) => (
              <li className="check" key={p.axiom}>
                <StatusMark tone="warning" />
                <div>
                  <div className="check-title">Rests on the axiom {p.axiom}</div>
                  <div className="check-detail">
                    <Chain names={p.path} end="axiom declared" />
                    An axiom is assumed, not proved. Read what it says.
                  </div>
                </div>
              </li>
            ))}
            {a.nativePath && (
              <li className="check">
                <StatusMark tone="warning" />
                <div>
                  <div className="check-title">Proved by running compiled code</div>
                  <div className="check-detail">
                    <Chain names={a.nativePath} end="native_decide" />
                    native_decide evaluates the claim with Lean&apos;s compiler instead of checking a proof in the kernel. Lean records this as
                    an extra axiom, and Mathlib does not accept it.
                  </div>
                </div>
              </li>
            )}
            {a.hidden.map((h, i) => (
              <li className="check" key={`h${i}`}>
                <StatusMark tone="neutral" />
                <div>
                  <div className="check-title">
                    Assumed silently: <code>{h.code}</code>
                  </div>
                  <div className="check-detail">
                    <MathText text={h.note} />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        {a.isProp && a.relies.length > 0 && (
          <div className="paste-relies">
            <h3>Definitions it relies on</h3>
            <ul>
              {a.relies.map((r) => (
                <li key={r.decl.fullName}>
                  <a href={`#paste-${r.decl.name}`}>
                    <code>{r.decl.name}</code>
                  </a>
                  {r.definition ? (
                    <>
                      {" "}
                      <MathText text={r.definition} />
                    </>
                  ) : (
                    <span className="muted"> · {r.decl.kind}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

/**
 * Paste Lean code (from Claude, ChatGPT, a paper's appendix…) and see at once what it states,
 * what it assumes and where it is unfinished. Runs in the browser: nothing is sent anywhere.
 */
export function PasteAudit() {
  // The last paste comes back after a reload; until the reader types, the saved draft is the text.
  const draft = useSyncExternalStore(noSubscribe, readDraft, () => "");
  const fromUrl = useSyncExternalStore(noSubscribe, readCase, () => null);
  // A case named in the URL wins over the saved draft, until the reader picks or types something else.
  const [picked, setExample] = useState<string | null | undefined>(undefined);
  const example = picked === undefined ? fromUrl : picked;
  const saved = (picked === undefined && CASE_STUDIES.find((c) => c.id === fromUrl)?.code) || draft;
  const [typed, setCode] = useState<string | null>(null);
  const [ran, setShown] = useState<string | null>(null);
  const code = typed ?? saved;
  const shown = ran ?? saved;

  const audit = useMemo(() => (shown.trim() ? auditPaste(shown) : null), [shown]);
  const study = CASE_STUDIES.find((c) => c.id === example) ?? null;

  const run = (text: string) => {
    setShown(text);
    track("paste", example ? `/paste?case=${example}` : "/paste");
    try {
      localStorage.setItem(DRAFT, text);
    } catch {
      /* the draft just will not survive a reload */
    }
  };

  const decls = audit?.decls.filter((a) => a.decl.kind !== "example" || a.decl.flags.length) ?? [];
  const problems = decls.filter((a) => a.isProp && verdict(a).tone !== "neutral").length;

  return (
    <div className="paste">
      <div className="card paste-input">
        <label htmlFor="paste-code" className="sr-only">
          Lean code
        </label>
        <textarea
          id="paste-code"
          className="input textarea paste-area"
          spellCheck={false}
          value={code}
          placeholder={"theorem my_theorem (n : ℕ) (h : 0 < n) : …\n\nPaste a whole file or a single theorem."}
          onChange={(e) => {
            setCode(e.target.value);
            setExample(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) run(code);
          }}
          rows={12}
        />
        <div className="paste-bar">
          <span className="note">Read in your browser; nothing is sent anywhere.</span>
          <button type="button" className="btn btn-primary" onClick={() => run(code)} disabled={!code.trim()}>
            Audit <kbd>⌘↵</kbd>
          </button>
        </div>
      </div>

      <section className="paste-cases" aria-labelledby="cases-h">
        <h2 id="cases-h">{CASE_STUDIES.length} proofs that compile and still mislead</h2>
        <p className="muted">
          Each is compiled with Lean and Mathlib on every change (<Link href="/CaseStudies.lean">CaseStudies.lean</Link>,{" "}
          <Link href="/Misformalizations.lean">Misformalizations.lean</Link>, which also proves each flaw in Lean). Pick one to see what Lean
          Lens finds.
        </p>
        <div className="case-row">
          {CASE_STUDIES.map((c, i) => (
            <button
              key={c.id}
              type="button"
              className={`case-chip${example === c.id ? " on" : ""}`}
              onClick={() => {
                setExample(c.id);
                setCode(c.code);
                run(c.code);
              }}
            >
              <span className="case-num num">{i + 1}</span>
              <span>
                <span className="case-title">{c.title}</span>
                <span className="case-mode">{c.mode}</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      {study && (
        <div className="case-verdicts">
          <div className="case-verdict">
            <span className="case-label">What Lean says</span>
            <p>{study.lean}</p>
          </div>
          <div className="case-verdict case-verdict-catch">
            <span className="case-label">What a reader needs to see</span>
            <p>{study.catch}</p>
          </div>
        </div>
      )}

      {audit && (
        <div className="paste-results">
          <p className="finding">
            {decls.length === 0
              ? "No Lean declarations found. Paste a theorem, lemma or def."
              : `${decls.length} declaration${decls.length > 1 ? "s" : ""} read${problems ? `; ${problems} theorem${problems > 1 ? "s" : ""} need${problems > 1 ? "" : "s"} a closer look` : ""}. Read as text, not compiled: for Lean's own verdict, run `}
            {decls.length > 0 && (
              <>
                <Link href="/report#audit-h">
                  <code>#audit</code>
                </Link>
                .
              </>
            )}
          </p>
          {audit.stray.length > 0 && (
            <p className="notice" role="note">
              Line {audit.stray[0].line} is not Lean code (“{audit.stray[0].text.slice(0, 40)}”). Lean will reject the file until it is removed.
            </p>
          )}
          {decls.map((a) => (
            <DeclCard key={`${a.decl.fullName}:${a.decl.startLine}`} a={a} />
          ))}
        </div>
      )}
    </div>
  );
}
