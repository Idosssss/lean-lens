"use client";

import { SignInButton } from "./SignIn";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { FileExplanation } from "@/lib/ai/schemas";
import { segmentLines } from "@/lib/lean/highlight";
import type { CodeLink } from "@/lib/links";
import { CodeTip } from "./CodeTip";
import { renderSegment } from "./LeanCode";
import { MathText } from "./MathText";
import { Inline } from "./Doc";
import { byline } from "@/lib/ai/byline";

export interface ReaderCard {
  fullName: string;
  name: string;
  kind: string;
  startLine: number;
  endLine: number;
  href: string;
  status: { label: string; tone: string; source: string };
  fallback: string;
}

type AiState =
  | { phase: "loading" }
  | { phase: "ready"; data: FileExplanation; by: string }
  | { phase: "off"; message: string; signedIn: boolean }
  | { phase: "error"; message: string };

const GUTTER = 56;
const GAP = 10;

function useWide(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia("(min-width: 1000px)");
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia("(min-width: 1000px)").matches,
    () => true,
  );
}

/**
 * A whole Lean file beside its mathematics. Each declaration's card sits level with its code
 * (pushed down when cards would overlap), a curve joins the two, and pointing at either side
 * highlights both.
 */
export function FileReader({
  owner,
  repo,
  sha,
  path,
  text,
  cards,
  links,
  marked,
}: {
  owner: string;
  repo: string;
  sha: string;
  path: string;
  text: string;
  cards: ReaderCard[];
  links: Record<string, CodeLink>;
  marked?: { from: number; to: number } | null;
}) {
  const wide = useWide();
  const [active, setActive] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [ai, setAi] = useState<{ key: string; value: AiState } | null>(null);
  const key = `${owner}/${repo}@${sha}:${path}~${attempt}`;
  const state: AiState = ai && ai.key === key ? ai.value : { phase: "loading" };

  useEffect(() => {
    const ctrl = new AbortController();
    const done = (value: AiState) => setAi({ key, value });
    fetch(`/api/explain-file?${new URLSearchParams({ owner, repo, sha, path })}`, { signal: ctrl.signal })
      .then(async (res) => {
        const j = await res.json().catch(() => ({}));
        if (res.ok && j.result) done({ phase: "ready", data: j.result, by: byline(j.meta) });
        else if (j.needsKey) done({ phase: "off", message: j.error ?? "AI is off.", signedIn: !!j.signedIn });
        else done({ phase: "error", message: j.error ?? `The explanation failed (${res.status}).` });
      })
      .catch((e) => {
        if (e.name !== "AbortError") done({ phase: "error", message: "Could not reach the server." });
      });
    return () => ctrl.abort();
  }, [owner, repo, sha, path, key]);

  const byName = useMemo(() => {
    const m = new Map<string, FileExplanation["decls"][number]>();
    const v = ai && ai.key === key ? ai.value : null;
    if (v?.phase === "ready") for (const d of v.data.decls) m.set(d.name, d);
    return m;
  }, [ai, key]);

  const trimmed = text.replace(/\s+$/, "");
  const lines = useMemo(() => segmentLines(trimmed, []), [trimmed]);
  // Which declaration each line belongs to, for hover on the code side.
  const owners = useMemo(() => {
    const o = new Int32Array(lines.length + 2).fill(-1);
    cards.forEach((c, i) => {
      for (let l = c.startLine; l <= Math.min(c.endLine, lines.length); l++) o[l] = i;
    });
    return o;
  }, [cards, lines.length]);

  const activeCard = active === null ? null : cards[active];

  const statusOfLine = (n: number) => {
    const i = owners[n];
    return i >= 0 ? i : null;
  };

  const header = (
    <div className="fr-head">
      {state.phase === "ready" && (
        <p className="fr-summary">
          <MathText text={state.data.summary} />
          <span className="ai-note" style={{ display: "block" }}>
            Written by {state.by} from the source. It explains; it does not check. Labels come from Lean and the text.
          </span>
        </p>
      )}
      {state.phase === "loading" && <p className="muted fr-summary">Writing the mathematics for each declaration… The labels and code are already complete.</p>}
      {state.phase === "off" && (
        <p className="fr-summary muted">
          {state.message}{" "}
          {state.signedIn ? (
            <Link href="/account" className="btn-text">
              Add a key
            </Link>
          ) : (
            <SignInButton className="btn-text" next="/account">
              Sign in
            </SignInButton>
          )}
        </p>
      )}
      {state.phase === "error" && (
        <p className="fr-summary">
          {state.message}{" "}
          <button className="btn-text" onClick={() => setAttempt((a) => a + 1)}>
            Try again
          </button>
        </p>
      )}
    </div>
  );

  const card = (c: ReaderCard, i: number, style?: React.CSSProperties) => {
    const ex = byName.get(c.fullName);
    return (
      <article
        key={c.fullName + c.startLine}
        data-card={i}
        className={`fr-card${active === i ? " active" : ""}`}
        style={style}
        onMouseEnter={() => setActive(i)}
        onMouseLeave={() => setActive(null)}
        onFocus={() => setActive(i)}
      >
        <div className="fr-card-top">
          <Link href={c.href} className="decl-name">
            {c.name}
          </Link>
          <span className={`pill pill-${c.status.tone}`}>{c.status.label}</span>
        </div>
        <div className="fr-card-kind">
          {c.kind} · line {c.startLine}
        </div>
        <div className="fr-card-text">
          {ex ? <MathText text={ex.statement} /> : state.phase === "loading" ? <span className="sk w80" style={{ display: "block" }} /> : <Inline text={c.fallback} />}
        </div>
        {ex?.caution && <div className="fr-caution">{ex.caution}</div>}
      </article>
    );
  };

  if (!wide) {
    // Phone and narrow screens: each card sits right above its code.
    let ci = 0;
    return (
      <section className="card fr" aria-label="File with explanations">
        {header}
        <CodeTip>
          <div className="fr-inline">
            {lines.map((segs, i) => {
              const n = i + 1;
              const before: React.ReactNode[] = [];
              while (ci < cards.length && cards[ci].startLine === n) {
                before.push(card(cards[ci], ci));
                ci++;
              }
              return (
                <div key={i}>
                  {before}
                  <CodeLine n={n} segs={segs} links={links} on={statusOfLine(n) !== null && statusOfLine(n) === active} marked={isMarked(marked, n)} />
                </div>
              );
            })}
          </div>
        </CodeTip>
      </section>
    );
  }

  return (
    <section className="card fr" aria-label="File with explanations">
      {header}
      <SideBySide
        cards={cards}
        lines={lines}
        links={links}
        active={active}
        setActive={setActive}
        owners={owners}
        renderCard={card}
        marked={marked}
        activeCard={activeCard}
      />
    </section>
  );
}

function isMarked(marked: { from: number; to: number } | null | undefined, n: number) {
  return !!marked && n >= marked.from && n <= marked.to;
}

function CodeLine({
  n,
  segs,
  links,
  on,
  marked,
  onEnter,
}: {
  n: number;
  segs: ReturnType<typeof segmentLines>[number];
  links: Record<string, CodeLink>;
  on: boolean;
  marked: boolean;
  onEnter?: () => void;
}) {
  return (
    <div className={`code-line${on ? " on" : ""}${marked ? " marked" : ""}`} data-line={n} onMouseEnter={onEnter}>
      <span className="ln">{n}</span>
      <span className="lc">
        {segs.length === 0 ? " " : null}
        {segs.map((s, k) => renderSegment(s, k, EMPTY, links))}
      </span>
    </div>
  );
}
const EMPTY = new Set<number>();

function SideBySide({
  cards,
  lines,
  links,
  active,
  setActive,
  owners,
  renderCard,
  marked,
  activeCard,
}: {
  cards: ReaderCard[];
  lines: ReturnType<typeof segmentLines>;
  links: Record<string, CodeLink>;
  active: number | null;
  setActive: (i: number | null) => void;
  owners: Int32Array;
  renderCard: (c: ReaderCard, i: number, style?: React.CSSProperties) => React.ReactNode;
  marked?: { from: number; to: number } | null;
  activeCard: ReaderCard | null;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const codeRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<{ tops: number[]; anchors: number[]; height: number } | null>(null);

  const measure = useCallback(() => {
    const code = codeRef.current;
    const box = wrap.current;
    if (!code || !box) return;
    const cardEls = box.querySelectorAll<HTMLElement>("[data-card]");
    const base = code.getBoundingClientRect().top;
    const anchors: number[] = [];
    const tops: number[] = [];
    let floor = 0;
    cards.forEach((c, i) => {
      const line = code.querySelector<HTMLElement>(`[data-line="${c.startLine}"]`);
      const anchor = line ? line.getBoundingClientRect().top - base + line.offsetHeight / 2 : 0;
      anchors.push(anchor);
      const h = cardEls[i]?.offsetHeight ?? 80;
      const top = Math.max(anchor - 18, floor);
      tops.push(top);
      floor = top + h + GAP;
    });
    setLayout({ tops, anchors, height: Math.max(code.offsetHeight, floor) });
  }, [cards]);

  useLayoutEffect(() => {
    measure();
    const ro = new ResizeObserver(() => measure());
    if (wrap.current) {
      ro.observe(wrap.current);
      wrap.current.querySelectorAll("[data-card]").forEach((el) => ro.observe(el));
    }
    return () => ro.disconnect();
  }, [measure]);

  return (
    <div className="fr-grid" ref={wrap} style={{ minHeight: layout?.height }}>
      <div className="fr-cards" style={{ height: layout?.height }}>
        {cards.map((c, i) =>
          renderCard(c, i, { position: "absolute", left: 0, right: 0, top: layout?.tops[i] ?? 0, visibility: layout ? "visible" : "hidden" }),
        )}
      </div>
      <svg className="fr-wires" width={GUTTER} height={layout?.height ?? 0} aria-hidden="true">
        {layout &&
          cards.map((c, i) => {
            const y1 = layout.tops[i] + 18;
            const y2 = layout.anchors[i];
            const on = active === i;
            return (
              <path
                key={c.fullName + c.startLine}
                d={`M0 ${y1} C ${GUTTER * 0.55} ${y1}, ${GUTTER * 0.45} ${y2}, ${GUTTER} ${y2}`}
                className={on ? "wire on" : "wire"}
              />
            );
          })}
      </svg>
      <CodeTip>
        <div className="code fr-code" ref={codeRef} onMouseLeave={() => setActive(null)}>
          {lines.map((segs, i) => {
            const n = i + 1;
            const own = owners[n];
            const inActive = !!activeCard && n >= activeCard.startLine && n <= activeCard.endLine;
            return (
              <CodeLine
                key={i}
                n={n}
                segs={segs}
                links={links}
                on={inActive}
                marked={isMarked(marked, n)}
                onEnter={own >= 0 ? () => setActive(own) : undefined}
              />
            );
          })}
        </div>
      </CodeTip>
    </div>
  );
}
