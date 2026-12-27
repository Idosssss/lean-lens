"use client";

import { useMemo, useState } from "react";
import type { AuditedDecl } from "@/lib/lean/paste-audit";
import { locate } from "@/lib/lean/highlight";
import { proofOutline, type OutlineStep } from "@/lib/lean/outline";
import { Inline } from "./Doc";
import { StatusMark } from "./icons";
import { LeanCode, type CodeRange } from "./LeanCode";
import { MathText } from "./MathText";
import { verdict } from "./PasteAudit";
import { CodeTip } from "./CodeTip";
import { Words } from "./Words";
import { libraryLink, nameInfo } from "@/lib/lean/words";
import { irWords, readDefinition } from "@/lib/lean/ir";
import { plainStatement } from "@/lib/lean/words";
import type { CodeLink } from "@/lib/links";

const ROLE: Record<string, string> = { variable: "Let", structure: "Let", hypothesis: "Assume", conclusion: "Then" };

/** Steps are numbered after the statement's parts, so one id space covers both. */
const STEP_BASE = 1000;

/**
 * One pasted declaration read the way a theorem page reads one: the mathematics on the left, the
 * Lean on the right, coloured. Pointing at a line of mathematics lights up the code that says it,
 * and pointing at code lights up its line of mathematics.
 */
export function PasteReader({ a, all = [] }: { a: AuditedDecl; all?: AuditedDecl[] }) {
  const d = a.decl;
  const v = verdict(a);
  const [on, setOn] = useState<number | null>(null);

  const bodyLine = d.startLine + (d.source.slice(0, d.bodyOffset).match(/\n/g)?.length ?? 0);
  const steps: OutlineStep[] = useMemo(
    () =>
      a.isProp && d.proofStyle !== "none"
        ? proofOutline(d.source.slice(d.bodyOffset), bodyLine, [], {
            decl: d,
            lookup: (n) => all.find((x) => x.decl.name === n || x.decl.fullName === n || x.decl.fullName.endsWith(`.${n}`))?.decl,
          })
        : [],
    [a.isProp, d, bodyLine, all],
  );

  // The statement in plain words, and its names: library ones to Mathlib's documentation, pasted ones to their card.
  const words = useMemo(
    () => (a.isProp ? plainStatement(d.kind, d.binders, d.type) : readDefinition(d.kind, d.fullName, d.binders, d.type ?? "", d.source.slice(d.bodyOffset), a.variables)),
    [a.isProp, d, a.variables],
  );
  // The IR statement (after the IR Tool): the structure in words, every relation a formula.
  const ir = useMemo(() => (a.isProp ? irWords(d.kind, d.binders, d.type, a.variables) : null), [a.isProp, d, a.variables]);
  const [reading, setReading] = useState<"words" | "ir">("ir");
  const showIr = !!ir && (reading === "ir" || !words);
  const plain = showIr ? ir : words;
  const links = useMemo(() => {
    const out: Record<string, CodeLink> = {};
    for (const n of [...(words?.uses ?? []), ...(ir?.uses ?? [])]) {
      const pasted = all.find((x) => x.decl.name === n || x.decl.fullName === n);
      if (pasted) {
        const doc = pasted.decl.doc?.replace(/\s+/g, " ").trim();
        out[n] = { kind: "repo", href: `#paste-${pasted.decl.name}`, tip: `\`${pasted.decl.name}\`, a ${pasted.decl.kind} in your paste${doc ? `: ${doc.slice(0, 160)}` : ""}. Click to go to it.` };
        continue;
      }
      const known = nameInfo(n);
      if (known) out[n] = { kind: "lib", ...libraryLink(known.full, known.gloss) };
    }
    return out;
  }, [words, ir, all]);

  const ranges = useMemo<CodeRange[]>(() => {
    const out: CodeRange[] = [];
    // Each part of the statement, found in the signature.
    (a.rules?.parts ?? []).forEach((p, id) => {
      const r = locate(d.source, p.lean, d.signatureOffset, d.bodyOffset || d.source.length);
      if (r) out.push({ ...r, id });
    });
    // Each step of the proof: its whole line, without the indentation.
    const lineStarts = [0];
    for (let i = 0; i < d.source.length; i++) if (d.source[i] === "\n") lineStarts.push(i + 1);
    steps.forEach((s, i) => {
      const li = s.line - d.startLine;
      const start = lineStarts[li];
      if (start === undefined) return;
      const end = lineStarts[li + 1] !== undefined ? lineStarts[li + 1] - 1 : d.source.length;
      const indent = /^\s*/.exec(d.source.slice(start, end))?.[0].length ?? 0;
      if (start + indent < end) out.push({ start: start + indent, end, id: STEP_BASE + i });
    });
    return out;
  }, [a.rules, d.source, d.signatureOffset, d.bodyOffset, d.startLine, steps]);

  const hover = (id: number) => ({
    onMouseEnter: () => setOn(id),
    onMouseLeave: () => setOn(null),
    onFocus: () => setOn(id),
    onBlur: () => setOn(null),
    tabIndex: 0,
    className: on === id ? "on" : undefined,
  });

  const checks = a.findings.length + (a.sorryPath && a.sorryPath.length > 1 ? 1 : 0) + a.axiomPaths.length + (a.nativePath ? 1 : 0) + a.hidden.length;

  return (
    <section className="card pr" id={`paste-${d.name}`} aria-label={d.name}>
      <header className="pr-head">
        <h2>
          <code>{d.name}</code>
          <span className="pr-kind">
            {d.kind} · line {d.startLine}
          </span>
        </h2>
        {d.kind === "axiom" ? <span className="pill pill-warning">Assumed, not proved</span> : <span className={`pill pill-${v.tone}`}>{v.label}</span>}
      </header>

      <div className="pr-split">
        <div className="pr-math">
          {words && ir && (
            <div className="seg reading-switch" role="group" aria-label="How to read the statement">
              <button type="button" aria-pressed={showIr} onClick={() => setReading("ir")}>
                Exact statement
              </button>
              <button type="button" aria-pressed={!showIr} onClick={() => setReading("words")}>
                In one sentence
              </button>
            </div>
          )}
          {plain && (
            <CodeTip>
              <p className={`pr-plain${showIr ? " decl-ir" : ""}`}>
                <span className="pr-label">{showIr ? "Exactly" : "In plain words"}</span>
                <Words text={plain.text} links={links} />
              </p>
            </CodeTip>
          )}
          {d.doc && (
            <p className="pr-doc">
              <span className="pr-label">The comment says</span>
              <MathText text={d.doc.replace(/^\/--\s*|\s*-\/$/g, "")} />
            </p>
          )}

          {a.rules && a.rules.parts.length > 0 && (
            <div className="pr-block">
              <h3 className="pr-label">What Lean states</h3>
              <ol className="pr-parts">
                {a.rules.parts.map((p, i) => (
                  <li key={i} {...hover(i)}>
                    <span className="pr-role">{ROLE[p.role] ?? p.role}</span>
                    <span className="pr-text">
                      <MathText text={p.math} />
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {a.definition && (
            <div className="pr-block">
              <h3 className="pr-label">Definition</h3>
              <p className="pr-def">
                <MathText text={a.definition} />
              </p>
            </div>
          )}

          {steps.length > 0 && (
            <div className="pr-block">
              <h3 className="pr-label">The proof, step by step</h3>
              <ol className="pr-steps">
                {steps.map((s, i) => (
                  <li key={i} {...hover(STEP_BASE + i)} data-kind={s.kind} style={{ paddingLeft: 10 + s.depth * 16 }}>
                    <span className="pr-text">
                      {/* Step texts name library facts as ⟦label|Name⟧, like the plain reading. */}
                      <Words text={s.text} links={links} />
                    </span>
                    {s.kind === "automation" && <span className="pr-tag">automatic</span>}
                    {s.kind === "missing" && <span className="pr-tag pr-tag-bad">not proved</span>}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>

        <div className="pr-code">
          <LeanCode source={d.source} firstLine={d.startLine} ranges={ranges} active={on === null ? [] : [on]} onHover={setOn} label={`Lean code of ${d.name}`} />
          <p className="pr-hint">Point at a line on the left to find it in the code, or at the code to find its line.</p>
        </div>
      </div>

      {checks > 0 && (
        <ul className="checks pr-checks">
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
                <div className="check-title">Depends on an unfinished step</div>
                <div className="check-detail">
                  {a.sorryPath.map((n) => n.replace(/^.*\./, "")).join(" → ")}, where <code>sorry</code> is written.
                </div>
              </div>
            </li>
          )}
          {a.axiomPaths.map((p) => (
            <li className="check" key={p.axiom}>
              <StatusMark tone="warning" />
              <div>
                <div className="check-title">Rests on the axiom {p.axiom}, assumed without proof</div>
                <div className="check-detail">{p.path.map((n) => n.replace(/^.*\./, "")).join(" → ")}</div>
              </div>
            </li>
          ))}
          {a.nativePath && (
            <li className="check">
              <StatusMark tone="warning" />
              <div>
                <div className="check-title">Proved by running compiled code</div>
                <div className="check-detail">
                  <code>native_decide</code> evaluates the claim with Lean&apos;s compiler instead of checking a proof. Mathlib does not accept it.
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
    </section>
  );
}
