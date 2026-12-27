"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { segmentLines } from "@/lib/lean/highlight";
import { auditPaste } from "@/lib/lean/paste-audit";
import { statementTraps } from "@/lib/lean/traps";
import { CASE_STUDIES } from "@/data/case-studies";
import {
  FEATURES,
  LEAN_FAMILIARITY,
  LOCAL_RESPONSES,
  ROLES,
  STUDY_ITEMS,
  STUDY_VERSION,
  isCorrect,
  isTestRun,
  planStudy,
  type Answer,
  type Condition,
  type ItemResponse,
  type StudyItem,
  type StudyResponse,
} from "@/lib/study/items";
import { DeclCard } from "../PasteAudit";
import { LeanCode } from "../LeanCode";
import { MathText } from "../MathText";
import { StatusMark } from "../icons";
import { track } from "@/lib/track";

/**
 * The participant's side of the study: consent, four questions about them, four proofs to judge
 * (two as plain code, two with Lean Lens), five questions after, and a thank-you with their score.
 *
 * Progress lives in sessionStorage, so a reload or an accidental back press loses nothing; finished
 * responses are also kept in localStorage on this device, so an in-person session never loses data
 * even when the server cannot store it.
 */

const PROGRESS = "lean-lens:study-progress";
/** Ids of finished responses the server has not confirmed yet; they are sent again on the next visit. */
const UNSENT = "lean-lens:study-unsent";

type Step = "about" | "item" | "after" | "done";
type SaveState = "saving" | "stored" | "local" | "test";

interface Progress {
  id: string;
  /** The study version these proofs were drawn under. */
  version: string;
  earlier: number;
  group: "A" | "B";
  source: string;
  startedAt: string;
  plan: { id: string; condition: Condition }[];
  step: Step;
  index: number;
  revealed: boolean;
  shownAt: number;
  about: StudyResponse["about"];
  draft: { answer: Answer | null; confidence: number | null; reason: string };
  items: ItemResponse[];
  after: StudyResponse["after"];
  save?: SaveState;
  finishedAt?: string;
}

const noSubscribe = () => () => {};
const readSaved = () => {
  try {
    return sessionStorage.getItem(PROGRESS) ?? "";
  } catch {
    return "";
  }
};

function parse(raw: string): Progress | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Progress;
    const ok = typeof p.id === "string" && p.version === STUDY_VERSION && Array.isArray(p.plan) && Array.isArray(p.items) && p.plan.every((x) => STUDY_ITEMS.some((i) => i.id === x.id));
    return ok ? p : null;
  } catch {
    return null;
  }
}

function persist(p: Progress | null) {
  try {
    if (p) sessionStorage.setItem(PROGRESS, JSON.stringify(p));
    else sessionStorage.removeItem(PROGRESS);
  } catch {
    /* progress just will not survive a reload */
  }
}

function keepLocally(r: StudyResponse) {
  try {
    const list = JSON.parse(localStorage.getItem(LOCAL_RESPONSES) ?? "[]") as StudyResponse[];
    if (!list.some((x) => x.id === r.id)) list.push(r);
    localStorage.setItem(LOCAL_RESPONSES, JSON.stringify(list));
  } catch {
    /* the server copy is the one that matters */
  }
}

function localResponses(): StudyResponse[] {
  try {
    const xs = JSON.parse(localStorage.getItem(LOCAL_RESPONSES) ?? "[]") as StudyResponse[];
    return Array.isArray(xs) ? xs : [];
  } catch {
    return [];
  }
}

function unsentIds(): string[] {
  try {
    const xs = JSON.parse(localStorage.getItem(UNSENT) ?? "[]") as string[];
    return Array.isArray(xs) ? xs : [];
  } catch {
    return [];
  }
}

function setUnsent(id: string, unsent: boolean) {
  try {
    const rest = unsentIds().filter((x) => x !== id);
    localStorage.setItem(UNSENT, JSON.stringify(unsent ? [...rest, id] : rest));
  } catch {
    /* without storage there is nothing to send later */
  }
}

/** Sends one response. The database keeps one row per id, so sending twice is harmless. */
async function send(response: StudyResponse): Promise<boolean> {
  try {
    const res = await fetch("/api/study", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(response) });
    const stored = res.ok && ((await res.json().catch(() => null)) as { stored?: boolean } | null)?.stored === true;
    setUnsent(response.id, !stored);
    return stored;
  } catch {
    setUnsent(response.id, true);
    return false;
  }
}

function readSource(): string {
  try {
    return (new URLSearchParams(window.location.search).get("src") ?? "").replace(/[^\w.-]/g, "").slice(0, 60);
  } catch {
    return "";
  }
}

const EMPTY_DRAFT = { answer: null, confidence: null, reason: "" };

/** crypto.randomUUID exists only on https and localhost; a laptop on a local network may serve plain http. */
function uuid(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function fresh(): Progress {
  const group = Math.random() < 0.5 ? "A" : "B";
  return {
    id: uuid(),
    version: STUDY_VERSION,
    earlier: localResponses().length,
    group,
    source: readSource(),
    startedAt: new Date().toISOString(),
    plan: planStudy(group).map((p) => ({ id: p.item.id, condition: p.condition })),
    step: "about",
    index: 0,
    revealed: false,
    shownAt: 0,
    about: { role: "", field: "", lean: "", trustBefore: 0 },
    draft: EMPTY_DRAFT,
    items: [],
    after: { trustAfter: 0, easier: 0, wouldUse: 0, helped: [], missing: "" },
  };
}

const itemById = (id: string) => STUDY_ITEMS.find((i) => i.id === id)!;

function toResponse(p: Progress): StudyResponse {
  return {
    id: p.id,
    version: p.version,
    group: p.group,
    source: p.source,
    earlier: p.earlier,
    startedAt: p.startedAt,
    finishedAt: p.finishedAt ?? new Date().toISOString(),
    about: p.about,
    items: p.items,
    after: p.after,
  };
}

/* ---------------- Small controls ---------------- */

/** Arrow keys move the choice inside a radio group, as in a native one; Tab enters and leaves the group. */
function arrowKeys(e: KeyboardEvent<HTMLElement>) {
  const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
  if (!step) return;
  const radios = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')];
  const at = radios.indexOf(document.activeElement as HTMLElement);
  if (at < 0) return;
  e.preventDefault();
  const to = radios[(at + step + radios.length) % radios.length];
  to.focus();
  to.click();
}

function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
  columns,
}: {
  label: string;
  options: readonly T[];
  value: T | "";
  onChange: (v: T) => void;
  columns?: number;
}) {
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={arrowKeys} className="study-choices" style={columns ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined}>
      {options.map((o, i) => (
        <button key={o} type="button" role="radio" aria-checked={value === o} tabIndex={value === o || (!value && i === 0) ? 0 : -1} className="study-choice" onClick={() => onChange(o)}>
          {o}
        </button>
      ))}
    </div>
  );
}

function Scale({ label, value, onChange, low, high }: { label: string; value: number; onChange: (v: number) => void; low: string; high: string }) {
  return (
    <div className="study-scale">
      <div role="radiogroup" aria-label={label} onKeyDown={arrowKeys} className="study-scale-row">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            tabIndex={value === n || (!value && n === 1) ? 0 : -1}
            aria-label={`${n} of 5${n === 1 ? `, ${low}` : n === 5 ? `, ${high}` : ""}`}
            className="study-scale-btn num"
            onClick={() => onChange(n)}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="study-scale-ends" aria-hidden="true">
        <span>{low}</span>
        <span>{high}</span>
      </div>
    </div>
  );
}

function Question({ n, title, hint, children }: { n?: number; title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="study-q">
      <legend>
        {n !== undefined && <span className="study-q-num num">{n}</span>}
        {title}
      </legend>
      {hint && <p className="study-q-hint">{hint}</p>}
      {children}
    </fieldset>
  );
}

/* ---------------- Code, plain and with Lean Lens ---------------- */

/** Lean as a code host shows it: highlighted, numbered, nothing explained. */
function PlainCode({ source, mark }: { source: string; mark?: number | null }) {
  const trimmed = source.replace(/\s+$/, "");
  const lines = useMemo(() => segmentLines(trimmed, []), [trimmed]);
  return (
    <pre className="code" aria-label="Lean code">
      {lines.map((segs, i) => (
        <div className={`code-line${mark === i + 1 ? " marked" : ""}`} key={i}>
          <span className="ln">{i + 1}</span>
          <span className="lc">
            {segs.length === 0 ? " " : null}
            {segs.map((s, k) => (
              <span key={k} className={s.cls !== "plain" && s.cls !== "ident" ? `tk-${s.cls}` : undefined}>
                {s.text}
              </span>
            ))}
          </span>
        </div>
      ))}
    </pre>
  );
}

function LensAnalysis({ code }: { code: string }) {
  const decls = useMemo(() => auditPaste(code).decls.filter((a) => a.decl.kind !== "example" || a.decl.flags.length), [code]);
  // The usual traps in the statements, by rules (the same as on a theorem's page).
  const traps = useMemo(() => {
    const seen = new Map<string, { title: string; explain: string }>();
    for (const a of decls) for (const t of statementTraps(a.decl.binders, a.decl.type)) if (!seen.has(t.id)) seen.set(t.id, t);
    return [...seen.values()];
  }, [decls]);
  return (
    <div className="study-lens">
      {decls.map((a) => (
        <DeclCard key={`${a.decl.fullName}:${a.decl.startLine}`} a={a} />
      ))}
      {traps.length > 0 && (
        <section className="card study-traps" aria-label="Places to check">
          <div className="card-head">
            <h3>Places to check</h3>
            <span className="note">Where a paper and Lean often mean different things</span>
          </div>
          <ul className="card-body list-plain">
            {traps.map((t) => (
              <li key={t.title}>
                <strong>{t.title}.</strong> <MathText text={t.explain} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** The line of `code` where the flaw is, 1-based, if the item names one. */
function culpritLine(item: StudyItem): number | null {
  if (!item.culprit) return null;
  const i = item.code.replace(/\s+$/, "").split("\n").findIndex((l) => l.includes(item.culprit!));
  return i >= 0 ? i + 1 : null;
}

function ProofView({ item, condition, revealed }: { item: StudyItem; condition: Condition; revealed: boolean }) {
  const mark = revealed ? culpritLine(item) : null;
  return (
    <div className="study-proof">
      <section className="card study-claim" aria-labelledby="claim-h">
        <div className="card-head">
          <h2 id="claim-h">The claim</h2>
          <span className="note">What the author says the code proves</span>
        </div>
        <div className="card-body">
          <p className="study-claim-text">
            <MathText text={item.claim} />
          </p>
        </div>
      </section>
      <section className="card" aria-labelledby="code-h">
        <div className="card-head">
          <h2 id="code-h">The Lean code</h2>
          <span className="note">{condition === "plain" ? "As a code host shows it" : "Point at a keyword or symbol for its meaning"}</span>
        </div>
        <div className="card-body">
          {condition === "plain" ? (
            <PlainCode source={item.code} mark={mark} />
          ) : (
            <LeanCode source={item.code} firstLine={1} label="Lean code" marked={mark ? { from: mark, to: mark } : null} />
          )}
        </div>
      </section>
      {condition === "lens" && (
        <>
          <h2 className="study-section-h">What Lean Lens finds</h2>
          <LensAnalysis code={item.code} />
        </>
      )}
    </div>
  );
}

const ANSWER_TEXT: Record<Answer, string> = {
  yes: "Yes, it proves the claim",
  no: "No, it does not",
  unsure: "I can't tell",
};

/* ---------------- Steps ---------------- */

function Intro({ onStart }: { onStart: () => void }) {
  const [agreed, setAgreed] = useState(false);
  return (
    <div className="study-intro">
      <h1 className="title">The Lean audit challenge</h1>
      <p className="finding">
        Lean checks proofs, but can you tell what a Lean proof actually proves? You will read four short proofs and decide, for each, whether
        it proves the claim it comes with. No Lean knowledge is needed: reading it as a mathematician is the point.
      </p>

      <ol className="study-steps">
        <li>
          <span className="study-step-num num">1</span>
          <div>
            <strong>Four questions about you</strong>
            <span>Your role and how familiar you are with Lean. No name or email.</span>
          </div>
        </li>
        <li>
          <span className="study-step-num num">2</span>
          <div>
            <strong>Four proofs to judge</strong>
            <span>Two as plain code, two with Lean Lens. After each one you see the answer.</span>
          </div>
        </li>
        <li>
          <span className="study-step-num num">3</span>
          <div>
            <strong>Five questions after</strong>
            <span>What helped, and what you would still need to trust a formalization.</span>
          </div>
        </li>
      </ol>

      <div className="card study-consent">
        <div className="card-body">
          <p>
            It takes about <strong>12 minutes</strong>. Your answers are anonymous and are used only for a student project at the Technion,
            reported as totals and, at most, short quotes from your comments. You can stop at any time by closing the page; nothing is sent
            until you finish. After that, nobody can tell which answers are yours, so they cannot be removed.
          </p>
          <label className="study-check">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            <span>I agree to take part, and my anonymous answers may be used in the project.</span>
          </label>
          <button type="button" className="btn btn-primary study-start" disabled={!agreed} onClick={onStart}>
            Start
          </button>
        </div>
      </div>
    </div>
  );
}

function About({ p, update }: { p: Progress; update: (f: (p: Progress) => Progress) => void }) {
  const a = p.about;
  const set = (patch: Partial<Progress["about"]>) => update((q) => ({ ...q, about: { ...q.about, ...patch } }));
  const ready = !!a.role && !!a.lean && a.trustBefore > 0;
  return (
    <div className="study-form card">
      <div className="card-head">
        <h2>About you</h2>
        <span className="note">Anonymous</span>
      </div>
      <div className="card-body">
        <Question n={1} title="What is your role?">
          <Choice label="Role" options={ROLES} value={(a.role as (typeof ROLES)[number]) || ""} onChange={(role) => set({ role })} />
        </Question>
        <Question n={2} title="Your area of mathematics" hint="Optional, e.g. algebraic geometry, probability, combinatorics.">
          <input className="input" value={a.field} maxLength={120} onChange={(e) => set({ field: e.target.value })} aria-label="Area of mathematics" />
        </Question>
        <Question n={3} title="How familiar are you with Lean?">
          <Choice label="Lean familiarity" options={LEAN_FAMILIARITY} value={(a.lean as (typeof LEAN_FAMILIARITY)[number]) || ""} onChange={(lean) => set({ lean })} />
        </Question>
        <Question n={4} title="If you were told a theorem had been proved in Lean, how much would you trust it without reading the code?">
          <Scale label="Trust before" value={a.trustBefore} onChange={(trustBefore) => set({ trustBefore })} low="Not at all" high="Completely" />
        </Question>
        <div className="study-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={!ready}
            onClick={() => update((q) => ({ ...q, step: "item", index: 0, revealed: false, shownAt: Date.now(), draft: EMPTY_DRAFT }))}
          >
            Continue to the proofs
          </button>
        </div>
      </div>
    </div>
  );
}

function ItemStep({ p, update }: { p: Progress; update: (f: (p: Progress) => Progress) => void }) {
  const slot = p.plan[p.index];
  const item = itemById(slot.id);
  const last = p.index === p.plan.length - 1;
  const d = p.draft;
  const done = p.items.find((r) => r.position === p.index + 1);
  const setDraft = (patch: Partial<Progress["draft"]>) => update((q) => ({ ...q, draft: { ...q.draft, ...patch } }));

  const submit = () => {
    if (!d.answer || !d.confidence) return;
    const answer = d.answer;
    const confidence = d.confidence;
    update((q) => ({
      ...q,
      revealed: true,
      items: [
        ...q.items.filter((r) => r.position !== q.index + 1),
        { id: slot.id, condition: slot.condition, position: q.index + 1, answer, confidence, reason: d.reason.trim(), ms: Math.max(0, Date.now() - q.shownAt) },
      ],
    }));
  };

  const next = () => {
    update((q) => (last ? { ...q, step: "after", revealed: false } : { ...q, index: q.index + 1, revealed: false, shownAt: Date.now(), draft: EMPTY_DRAFT }));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="study-item">
      <div className={`study-condition study-condition-${slot.condition}`}>
        <span className="pill pill-neutral">{slot.condition === "plain" ? "Plain Lean code" : "With Lean Lens"}</span>
        <span>
          {slot.condition === "plain"
            ? "The code as you would find it on GitHub, with no help."
            : "The code with Lean Lens's reading: the statement in mathematics, and what the text shows about gaps, hypotheses and definitions."}
        </span>
      </div>

      <div className="study-item-grid">
        <ProofView item={item} condition={slot.condition} revealed={p.revealed && !!done} />

        <aside className="study-panel" aria-label="Your answer">
          {!p.revealed || !done ? (
            <div className="card">
              <div className="card-body">
                <Question title="Does this code prove the claim, exactly as stated?">
                  <div role="radiogroup" aria-label="Your answer" onKeyDown={arrowKeys} className="study-answers">
                    {(["yes", "no", "unsure"] as Answer[]).map((a, i) => (
                      <button key={a} type="button" role="radio" aria-checked={d.answer === a} tabIndex={d.answer === a || (!d.answer && i === 0) ? 0 : -1} className={`study-answer study-answer-${a}`} onClick={() => setDraft({ answer: a })}>
                        {ANSWER_TEXT[a]}
                      </button>
                    ))}
                  </div>
                </Question>
                <Question title="How sure are you?">
                  <Scale label="Confidence" value={d.confidence ?? 0} onChange={(confidence) => setDraft({ confidence })} low="A guess" high="Certain" />
                </Question>
                <Question title="What makes you say so?" hint="Optional. A few words are plenty; please leave out names.">
                  <textarea
                    className="input textarea"
                    rows={3}
                    maxLength={2000}
                    value={d.reason}
                    onChange={(e) => setDraft({ reason: e.target.value })}
                    aria-label="Reason"
                  />
                </Question>
                <button type="button" className="btn btn-primary study-submit" disabled={!d.answer || !d.confidence} onClick={submit}>
                  Submit answer
                </button>
                <p className="study-locked note">You see the answer next; this one cannot be changed after.</p>
              </div>
            </div>
          ) : (
            <Reveal item={item} r={done} last={last} onNext={next} />
          )}
        </aside>
      </div>

      {p.revealed && done && slot.condition === "plain" && (
        <details className="study-peek">
          <summary>See what Lean Lens shows for this code</summary>
          <LensAnalysis code={item.code} />
        </details>
      )}
    </div>
  );
}

function Reveal({ item, r, last, onNext }: { item: StudyItem; r: ItemResponse; last: boolean; onNext: () => void }) {
  const right = isCorrect(r);
  return (
    <div className={`card study-reveal fade-in ${right ? "is-right" : r.answer === "unsure" ? "is-unsure" : "is-wrong"}`} role="status">
      <div className="card-body">
        <div className="study-reveal-head">
          <StatusMark tone={right ? "positive" : r.answer === "unsure" ? "neutral" : "negative"} />
          <strong>{right ? "Right" : r.answer === "unsure" ? "Here is the answer" : "Not this time"}</strong>
        </div>
        <p className="study-truth">
          {item.correct === "yes" ? "It does prove the claim." : "It does not prove the claim."}{" "}
          <span className="muted">{item.kind}.</span>
        </p>
        {item.culprit && (
          <p className="study-culprit">
            <span className="study-culprit-label">Where it goes wrong{culpritLine(item) ? `, line ${culpritLine(item)}` : ""}</span>
            <code>{item.culprit}</code>
          </p>
        )}
        <p className="study-explain">
          <MathText text={item.explanation} />
        </p>
        <p className="study-key note">
          Settled by Lean, not by us:{" "}
          <Link href={`/${item.key.file}`} target="_blank">
            <code>{item.key.theorem}</code> in {item.key.file}
          </Link>
          {item.correct === "yes" ? " (the proof itself, compiled)." : ", a theorem proving the flaw."}
        </p>
        <p className="note">
          You answered “{ANSWER_TEXT[r.answer]}” with confidence {r.confidence} of 5.
        </p>
        <button type="button" className="btn btn-primary study-submit" onClick={onNext}>
          {last ? "Last questions" : "Next proof"}
        </button>
      </div>
    </div>
  );
}

function After({ p, update, onSubmit }: { p: Progress; update: (f: (p: Progress) => Progress) => void; onSubmit: () => void }) {
  const a = p.after;
  const set = (patch: Partial<Progress["after"]>) => update((q) => ({ ...q, after: { ...q.after, ...patch } }));
  const toggle = (f: string) => set({ helped: a.helped.includes(f) ? a.helped.filter((x) => x !== f) : [...a.helped, f] });
  const ready = a.trustAfter > 0 && a.easier > 0 && a.wouldUse > 0;
  return (
    <div className="study-form card">
      <div className="card-head">
        <h2>Last questions</h2>
        <span className="note">Almost done</span>
      </div>
      <div className="card-body">
        <Question n={1} title="Now: if you were told a theorem had been proved in Lean, how much would you trust it without reading the code?">
          <Scale label="Trust after" value={a.trustAfter} onChange={(trustAfter) => set({ trustAfter })} low="Not at all" high="Completely" />
        </Question>
        <Question n={2} title="Judging the proofs was easier with Lean Lens than with plain code.">
          <Scale label="Easier with Lean Lens" value={a.easier} onChange={(easier) => set({ easier })} low="Strongly disagree" high="Strongly agree" />
        </Question>
        <Question n={3} title="I would use Lean Lens to check a formalization related to my own work.">
          <Scale label="Would use" value={a.wouldUse} onChange={(wouldUse) => set({ wouldUse })} low="Strongly disagree" high="Strongly agree" />
        </Question>
        <Question n={4} title="Which parts of Lean Lens helped?" hint="Choose any.">
          <div className="study-multi" role="group" aria-label="Helpful parts">
            {FEATURES.map((f) => (
              <button key={f} type="button" aria-pressed={a.helped.includes(f)} className="study-choice" onClick={() => toggle(f)}>
                {f}
              </button>
            ))}
          </div>
        </Question>
        <Question n={5} title="What is still missing for you to trust a formalization in your area?" hint="Optional, but the most useful answer for us. Please leave out names.">
          <textarea className="input textarea" rows={4} maxLength={4000} value={a.missing} onChange={(e) => set({ missing: e.target.value })} aria-label="What is missing" />
        </Question>
        <div className="study-actions">
          <button type="button" className="btn btn-primary" disabled={!ready || p.save === "saving"} onClick={onSubmit}>
            {p.save === "saving" ? "Sending…" : "Finish"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Three case studies this participant did not see, chosen from their response id (stable, no randomness in render). */
function moreCases(p: Progress) {
  const seen = new Set(p.plan.map((s) => itemById(s.id).caseId).filter(Boolean));
  const rest = CASE_STUDIES.filter((c) => !seen.has(c.id));
  const start = [...p.id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % Math.max(1, rest.length);
  return [0, 1, 2].map((k) => rest[(start + k * 3) % rest.length]).filter((c, i, a) => c && a.indexOf(c) === i);
}

function saveCopy(p: Progress) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(toResponse(p), null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "lean-audit-answers.json";
  a.click();
  URL.revokeObjectURL(url);
}

function Done({ p, onRestart, onResend }: { p: Progress; onRestart: () => void; onResend: () => void }) {
  const right = p.items.filter(isCorrect).length;
  const flawedCaught = p.items.filter((i) => itemById(i.id).correct === "no" && i.answer === "no").length;
  const flawed = p.items.filter((i) => itemById(i.id).correct === "no").length;
  const by = (c: Condition) => {
    const xs = p.items.filter((i) => i.condition === c);
    return `${xs.filter(isCorrect).length} of ${xs.length}`;
  };
  return (
    <div className="study-done">
      <h1 className="title">Thank you</h1>
      <p className="finding">
        You judged {right} of {p.items.length} proofs correctly.
      </p>
      <div className="card kpis study-score">
        <div className="kpi">
          <div className="kpi-label">With plain code</div>
          <div className="kpi-value num">{by("plain")}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">With Lean Lens</div>
          <div className="kpi-value num">{by("lens")}</div>
        </div>
      </div>
      {p.save === "stored" && <p className="finding">Your answers are saved. They help us learn what mathematicians need before they can rely on a formal proof.</p>}
      {p.save === "test" && <p className="finding">This was a test run, so nothing was saved.</p>}
      {(p.save === "local" || p.save === "saving") && (
        <div className="notice study-unsent" role="alert">
          <p>
            Your answers did not reach us yet. They are kept in this browser and are sent again when you open this page. You can also try now, or
            save them as a file and send it to whoever invited you.
          </p>
          <div className="study-actions">
            <button type="button" className="btn btn-primary" onClick={onResend} disabled={p.save === "saving"}>
              {p.save === "saving" ? "Sending…" : "Send again"}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => saveCopy(p)}>
              Save as a file
            </button>
          </div>
        </div>
      )}
      <p className="study-caught">
        {flawedCaught === flawed
          ? `You caught every flawed proof (${flawed} of ${flawed}).`
          : `You caught ${flawedCaught} of ${flawed} flawed proofs.`}
      </p>

      <section className="study-more" aria-labelledby="more-h">
        <h2 id="more-h">More proofs that compile and still mislead</h2>
        <div className="study-more-grid">
          {moreCases(p).map((c) => (
            <Link key={c.id} href={`/paste?case=${c.id}`} className="card study-more-card">
              <span className="study-more-title">{c.title}</span>
              <span className="note">{c.mode}</span>
              <span className="study-more-go">Try it →</span>
            </Link>
          ))}
        </div>
      </section>

      <div className="study-actions study-done-actions">
        <Link href="/" className="btn btn-primary">
          Explore Lean Lens
        </Link>
        <Link href="/paste" className="btn btn-secondary">
          See more proofs that mislead
        </Link>
        <button type="button" className="btn-text" onClick={onRestart}>
          Start over for the next participant
        </button>
      </div>
    </div>
  );
}

/* ---------------- The flow ---------------- */

/** Leaving asks once, inline (no browser dialog), so a stray click does not lose the answers. */
function Quit({ onQuit }: { onQuit: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <button type="button" className="btn-text study-quit" onClick={() => setAsking(true)}>
        Stop and discard
      </button>
    );
  return (
    <span className="study-quit-ask" role="group" aria-label="Discard your answers?">
      <span className="muted">Discard your answers?</span>
      <button type="button" className="btn-text study-quit-yes" onClick={onQuit}>
        Discard
      </button>
      <button type="button" className="btn-text" onClick={() => setAsking(false)}>
        Keep going
      </button>
    </span>
  );
}

const STEP_NAMES = ["About you", "Proof 1", "Proof 2", "Proof 3", "Proof 4", "Last questions"];

function Stepper({ p }: { p: Progress }) {
  const at = p.step === "about" ? 0 : p.step === "item" ? 1 + p.index : p.step === "after" ? 5 : 6;
  const judged = (i: number) => p.items.find((r) => r.position === i);
  return (
    <ol className="study-stepper" aria-label="Progress">
      {STEP_NAMES.map((name, i) => (
        <li key={name} className={i < at ? "done" : i === at ? "on" : undefined} aria-current={i === at ? "step" : undefined}>
          <span className="study-stepper-bar" />
          <span className="study-stepper-name">
            {name}
            {(() => {
              const r = i >= 1 && i <= 4 ? judged(i) : undefined;
              if (!r || (i === at && !p.revealed)) return null;
              const right = isCorrect(r);
              return (
                <span className={`study-mark ${right ? "is-right" : "is-wrong"}`} aria-label={right ? "judged right" : "judged wrong"}>
                  {right ? "✓" : "✗"}
                </span>
              );
            })()}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function StudyFlow() {
  const saved = useSyncExternalStore(noSubscribe, readSaved, () => "");
  const [local, setLocal] = useState<Progress | null | undefined>(undefined);
  const restored = useMemo(() => parse(saved), [saved]);
  const p = local === undefined ? restored : local;

  const set = (next: Progress | null) => {
    persist(next);
    setLocal(next);
  };
  const update = (f: (q: Progress) => Progress) => {
    if (p) set(f(p));
  };

  const finish = async () => {
    if (!p) return;
    const finishedAt = new Date().toISOString();
    const pending: Progress = { ...p, finishedAt, save: "saving" };
    set(pending);
    const response = toResponse(pending);
    if (isTestRun(p.source)) return set({ ...pending, step: "done", save: "test" });
    keepLocally(response);
    const stored = await send(response);
    track("study", "/study");
    set({ ...pending, step: "done", save: stored ? "stored" : "local" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const resend = async () => {
    if (!p) return;
    set({ ...p, save: "saving" });
    set({ ...p, save: (await send(toResponse(p))) ? "stored" : "local" });
  };

  // Answers from an earlier visit that never arrived (no connection, or the server was down) go out quietly.
  useEffect(() => {
    const waiting = new Set(unsentIds());
    if (waiting.size) for (const x of localResponses()) if (waiting.has(x.id)) void send(x);
  }, []);

  // Each new step starts at its beginning for keyboards and screen readers too.
  const top = useRef<HTMLDivElement>(null);
  const at = p ? `${p.step}:${p.index}` : "";
  const was = useRef(at);
  useEffect(() => {
    if (was.current !== at && was.current) top.current?.focus({ preventScroll: true });
    was.current = at;
  }, [at]);

  if (!p) return <Intro onStart={() => set(fresh())} />;

  return (
    <div className="study" ref={top} tabIndex={-1}>
      {isTestRun(p.source) && p.step !== "done" && <p className="note study-test">Test run: nothing you answer is saved.</p>}
      {p.step !== "done" && (
        <div className="study-top">
          <Stepper p={p} />
          <Quit onQuit={() => set(null)} />
        </div>
      )}
      {p.step === "about" && <About p={p} update={update} />}
      {p.step === "item" && <ItemStep p={p} update={update} />}
      {p.step === "after" && <After p={p} update={update} onSubmit={finish} />}
      {p.step === "done" && <Done p={p} onRestart={() => set(null)} onResend={resend} />}
    </div>
  );
}
