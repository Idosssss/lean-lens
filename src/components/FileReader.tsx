"use client";

import { SignInButton } from "./SignIn";
import Link from "next/link";
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { FileExplanation } from "@/lib/ai/schemas";
import { segmentLines } from "@/lib/lean/highlight";
import type { CodeLink } from "@/lib/links";
import { CodeTip } from "./CodeTip";
import { renderSegment } from "./LeanCode";
import { MathText } from "./MathText";
import { UsedNames, Words } from "./Words";
import { Doc, Inline } from "./Doc";
import { byline } from "@/lib/ai/byline";
import { AiWait } from "./Progress";
import { AiPolish } from "./AiTools";
import { track } from "@/lib/track";
import { setReading } from "@/lib/reading";

export interface ReaderCard {
  fullName: string;
  name: string;
  kind: string;
  startLine: number;
  endLine: number;
  href: string;
  status: { label: string; tone: string; source: string };
  fallback: string;
  /** The statement translated by rules (no AI). */
  math: string;
  /** The statement in plain words: the author's doc comment, or the rules' reading. */
  words?: string | null;
  wordsFrom?: "doc" | "rules" | null;
  /** Names the statement uses, linked with their meaning. */
  uses?: string[];
}

type AiState =
  | { phase: "loading" }
  | { phase: "idle"; provider: string }
  | { phase: "ready"; data: FileExplanation; by: string }
  | { phase: "off"; message: string; signedIn: boolean }
  | { phase: "error"; message: string };

const GUTTER = 48;
const GAP = 10;
/** Height of a card shrunk to one line because its neighbours are close in the code. */

/** Lines named in the address fragment, as GitHub writes them: #L12 or #L12-L20. */
function useHashLines(): { from: number; to: number } | null {
  const hash = useSyncExternalStore(
    (cb) => {
      window.addEventListener("hashchange", cb);
      return () => window.removeEventListener("hashchange", cb);
    },
    () => window.location.hash,
    () => "",
  );
  const m = /^#L(\d+)(?:-L(\d+))?$/.exec(hash);
  if (!m) return null;
  const from = Number(m[1]);
  return { from, to: Math.max(from, Number(m[2] ?? m[1])) };
}

/** Side by side needs room for a card column, the wires and readable code. */
const SIDE_MIN = 720;
const SIDE_FLOOR = 520;

/**
 * The width the reader really has (the file sidebar and margins included), not the window's.
 * Before it is measured, side by side is assumed; CSS hides the card column on narrow screens meanwhile.
 */
function useBoxWidth(el: HTMLElement | null): number | null {
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return width;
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
  cards: declCards,
  links,
  marked: sharedMark,
  informal,
  moduleDoc,
  tabs,
  setting,
}: {
  owner: string;
  repo: string;
  sha: string;
  path: string;
  text: string;
  cards: ReaderCard[];
  links: Record<string, CodeLink>;
  marked?: { from: number; to: number } | null;
  /** Mathlib's informal statements (LeanSearch), by full name. */
  informal: Record<string, { title: string; text: string }>;
  /** The module's doc comment, shown as prose while the file header is folded. */
  moduleDoc?: string | null;
  /** The page's view tabs, set in one row with the layout switch. */
  tabs?: React.ReactNode;
  /** What the `variable` lines before the first declaration fix, in words: shown beside them. */
  setting?: { from: number; to: number; text: string } | null;
}) {
  // The setting is laid out like a card, before the declarations; it is not one of them.
  const cards = useMemo<ReaderCard[]>(
    () =>
      setting
        ? [{ fullName: "#setting", name: "The setting", kind: "setting", startLine: setting.from, endLine: setting.to, href: "", status: { label: "", tone: "neutral", source: "" }, fallback: "", math: setting.text }, ...declCards]
        : declCards,
    [setting, declCards],
  );
  // A callback ref: switching layouts mounts a new section, and the observer must follow it.
  const [boxEl, setBoxEl] = useState<HTMLElement | null>(null);
  const width = useBoxWidth(boxEl);
  const [layoutChoice, setLayoutChoice] = useState<"auto" | "side" | "stacked">("auto");
  const roomy = width === null || width >= SIDE_MIN;
  // Below this even a chosen side-by-side layout cannot fit a card column beside readable code.
  const canSide = width === null || width >= SIDE_FLOOR;
  const wide = canSide && (layoutChoice === "side" || (layoutChoice === "auto" && roomy));
  const hashMark = useHashLines();
  const marked = sharedMark ?? hashMark;

  // Arriving from a GitHub line link (#L42): bring that line into view once the layout settles.
  // Keyed on the line number, so hovering (which re-renders) never scrolls the page back.
  const hashLine = hashMark?.from ?? 0;
  useEffect(() => {
    if (!hashLine) return;
    const id = setTimeout(() => {
      document.querySelector(`[data-line="${hashLine}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 350);
    return () => clearTimeout(id);
  }, [hashLine, wide]);
  const [active, setActive] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [ai, setAi] = useState<{ key: string; value: AiState } | null>(null);
  const key = `${owner}/${repo}@${sha}:${path}~${attempt}`;
  const state: AiState = ai && ai.key === key ? ai.value : { phase: "loading" };

  useEffect(() => {
    const ctrl = new AbortController();
    const done = (value: AiState) => setAi({ key, value });
    // First look only for an explanation already saved or shared (free); write a new one only when asked.
    const qs = new URLSearchParams({ owner, repo, sha, path, ...(attempt === 0 ? { cached: "1" } : {}) });
    if (attempt > 0) track("explain", `/${owner}/${repo}?path=${encodeURIComponent(path)}`);
    fetch(`/api/explain-file?${qs}`, { signal: ctrl.signal })
      .then(async (res) => {
        const j = await res.json().catch(() => ({}));
        if (res.ok && j.result) done({ phase: "ready", data: j.result, by: byline(j.meta) });
        else if (res.ok && j.none) done({ phase: "idle", provider: j.meta?.provider ?? "your AI model" });
        else if (j.needsKey) done({ phase: "off", message: j.error ?? "AI is off.", signedIn: !!j.signedIn });
        else done({ phase: "error", message: j.error ?? `The explanation failed (${res.status}).` });
      })
      .catch((e) => {
        if (e.name !== "AbortError") done({ phase: "error", message: "Could not reach the server." });
      });
    return () => ctrl.abort();
  }, [owner, repo, sha, path, key, attempt]);

  const byName = useMemo(() => {
    const m = new Map<string, FileExplanation["decls"][number]>();
    const v = ai && ai.key === key ? ai.value : null;
    if (v?.phase === "ready") for (const d of v.data.decls) m.set(d.name, d);
    return m;
  }, [ai, key]);

  const trimmed = text.replace(/\s+$/, "");
  const lines = useMemo(() => segmentLines(trimmed, []), [trimmed]);
  // The opening block (licence, imports, the module's comment) folds away, so the reader opens on mathematics.
  const headEnd = useMemo(() => fileHeaderEnd(trimmed), [trimmed]);
  const [showHead, setShowHead] = useState(false);
  const headOpen = headEnd === 0 || showHead || (!!marked && marked.from <= headEnd);
  /** Index of the first line shown. */
  const from = headOpen ? 0 : headEnd;
  // Which declaration each line belongs to, for hover on the code side.
  const owners = useMemo(() => {
    const o = new Int32Array(lines.length + 2).fill(-1);
    cards.forEach((c, i) => {
      for (let l = c.startLine; l <= Math.min(c.endLine, lines.length); l++) o[l] = i;
    });
    return o;
  }, [cards, lines.length]);

  const activeCard = active === null ? null : cards[active];

  // Reader tools: the sidebar's outline follows the declaration being read, and j / k step to the
  // next or previous one. Both work in either layout, from the cards' positions on screen.
  useEffect(() => {
    if (!boxEl) return;
    const cardEls = () => [...boxEl.querySelectorAll<HTMLElement>("[data-card]")];
    let frame = 0;
    const update = () => {
      frame = 0;
      const els = cardEls();
      const atEnd = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4;
      // At the very end the last cards can never reach the reading line: take the last one in view.
      // A few pixels of slack: a jump lands a card on the line give or take rounding.
      const i = lastAbove(els, atEnd ? window.innerHeight - 40 : readingLine() + SLACK);
      setReading(i >= 0 ? (cards[Number(els[i].dataset.card)]?.fullName ?? null) : null);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== "j" && e.key !== "k") || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const els = cardEls();
      if (els.length === 0) return;
      const y = readingLine();
      const i = lastAbove(els, y + SLACK);
      // k from the middle of a declaration goes back to its start; from its start, to the one before.
      const midway = i >= 0 && els[i].getBoundingClientRect().top < y - SLACK;
      const to = Math.max(0, Math.min(els.length - 1, e.key === "j" ? i + 1 : midway ? i : i - 1));
      e.preventDefault();
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: els[to].getBoundingClientRect().top + window.scrollY - y, behavior: reduce ? "auto" : "smooth" });
      setActive(Number(els[to].dataset.card));
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("keydown", onKey);
      setReading(null);
    };
  }, [boxEl, cards, wide]);

  const statusOfLine = (n: number) => {
    const i = owners[n];
    return i >= 0 ? i : null;
  };

  const viewBar = (
    <div className="view-bar">
      {tabs}
      {canSide && (
        <div className="seg" role="group" aria-label="Layout">
          <button type="button" aria-pressed={wide} onClick={() => setLayoutChoice("side")}>
            Side by side
          </button>
          <button type="button" aria-pressed={!wide} onClick={() => setLayoutChoice("stacked")}>
            Stacked
          </button>
        </div>
      )}
    </div>
  );

  const header = (
    <div className="fr-head">
      {!roomy && wide && (
        <div className="fr-toolbar">
          <span className="muted" style={{ fontSize: 12 }}>Narrow window: widen it, or use Stacked</span>
        </div>
      )}
      {headEnd > 0 && (
        <div className="fr-filehead">
          {moduleDoc && !headOpen && (
            <div className="fr-about">
              <Doc text={moduleDoc} max={480} />
            </div>
          )}
          <button type="button" className="fr-filehead-btn" aria-expanded={headOpen} onClick={() => setShowHead((o) => !o)}>
            {headOpen ? "Hide the file header" : "Show the file header"}
            <span className="muted">
              {" "}
              · lines 1–{headEnd}: licence, imports{moduleDoc ? " and the author's summary" : ""}
            </span>
          </button>
        </div>
      )}
      {state.phase === "ready" && (
        <p className="fr-summary">
          <MathText text={state.data.summary} />
          <span className="ai-note" style={{ display: "block" }}>
            Written by {state.by} from the source. It explains; it does not check. Labels come from Lean and the text.
          </span>
        </p>
      )}
      {state.phase === "idle" && (
        <AiPolish
          provider={state.provider}
          adds={`a one-line reading and possible misreadings for all ${declCards.length} declarations`}
          label="Polish this file"
          onRun={() => setAttempt((a) => a + 1)}
        />
      )}
      {state.phase === "loading" && attempt === 0 && null}
      {state.phase === "loading" && attempt > 0 && (
        <AiWait
          compact
          title={`Explaining ${declCards.length} declaration${declCards.length === 1 ? "" : "s"} in mathematical language`}
          steps={["Reading the whole file", "Asking your AI model", "Writing a sentence for each declaration", "Placing each one beside its code"]}
          expected={Math.min(60, 12 + Math.round(declCards.length * 0.6))}
          hint="The code and the labels are complete already; scroll and read while the mathematics arrives."
        />
      )}
      {state.phase === "off" && (
        <p className="ai-hint">
          The cards come from Mathlib and from rules, with no AI. For one-line AI readings as well,{" "}
          {state.signedIn ? (
            <Link href="/account">add an AI key</Link>
          ) : (
            <SignInButton className="btn-text">sign in and add an AI key</SignInButton>
          )}
          .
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

  const card = (c: ReaderCard, i: number, style?: React.CSSProperties, compact?: boolean) => {
    if (c.kind === "setting")
      return (
        <article
          key="#setting"
          data-card={i}
          className={`fr-card fr-setting${active === i ? " active" : ""}${compact ? " compact" : ""}`}
          style={style}
          onMouseEnter={() => setActive(i)}
          onMouseLeave={() => setActive(null)}
        >
          <div className="fr-card-top">
            <span className="decl-name">The setting</span>
            <span className="fr-card-kind">{c.startLine === c.endLine ? `line ${c.startLine}` : `lines ${c.startLine}–${c.endLine}`}</span>
          </div>
          <div className="fr-card-text">
            <MathText text={c.math} />
          </div>
          <div className="fr-setting-note">Every statement below assumes this, though it does not repeat it.</div>
        </article>
      );
    const ex = byName.get(c.fullName);
    return (
      <article
        key={c.fullName + c.startLine}
        data-card={i}
        className={`fr-card${active === i ? " active" : ""}${compact ? " compact" : ""}`}
        tabIndex={compact ? 0 : undefined}
        style={style}
        onMouseEnter={() => setActive(i)}
        onMouseLeave={() => setActive(null)}
        onFocus={() => setActive(i)}
      >
        <div className="fr-card-top">
          <Link href={c.href} className="decl-name">
            {c.name}
          </Link>
          {c.status.tone === "negative" ? (
            <Link href={`${c.href}#where-sorry`} className="pill-link" title="Show where the sorry is">
              <span className={`pill pill-${c.status.tone}`}>{c.status.label}</span>
            </Link>
          ) : (
            <span className={`pill pill-${c.status.tone}`}>{c.status.label}</span>
          )}
        </div>
        <div className="fr-card-kind">
          {c.kind} · line {c.startLine}
        </div>
        {informal[c.fullName]?.title && <div className="fr-card-informal">{informal[c.fullName].title}</div>}
        {c.words && !ex ? (
          <>
            <p className={`fr-card-words${c.wordsFrom === "doc" ? " from-doc" : ""}`}>
              {c.wordsFrom === "doc" ? <Inline text={c.words} /> : <Words text={c.words} links={links} />}
            </p>
            {(informal[c.fullName]?.text || c.math) &&
              // A long statement's symbols fold away: the words above already carry it, line by line.
              (c.words.includes("\n") || (informal[c.fullName]?.text ?? c.math).replace(/\\[a-zA-Z]+/g, "").replace(/[{}$]/g, "").length > 220 ? (
                <details className="fr-card-formula fold">
                  <summary className="fr-card-formula-label">In symbols</summary>
                  <MathText text={informal[c.fullName]?.text ?? c.math} />
                </details>
              ) : (
                <div className="fr-card-formula">
                  <span className="fr-card-formula-label">In symbols</span>
                  <MathText text={informal[c.fullName]?.text ?? c.math} />
                </div>
              ))}
          </>
        ) : (
        <div className="fr-card-text">
          {ex ? (
            <span className="fade-in" style={{ display: "block" }}>
              <MathText text={ex.statement} />
            </span>
          ) : informal[c.fullName] ? (
            <MathText text={informal[c.fullName].text} />
          ) : c.math ? (
            <MathText text={c.math} />
          ) : (
            <Inline text={c.fallback} />
          )}
        </div>
        )}
        {c.uses && c.uses.length > 0 && <UsedNames names={c.uses} links={links} />}
        {ex?.caution && (
          <div className="fr-caution">
            <MathText text={ex.caution} />
          </div>
        )}
      </article>
    );
  };

  if (!wide) {
    // Phone and narrow screens: each card sits right above its code.
    let ci = 0;
    return (
      <>
      {viewBar}
      <section className="card fr" aria-label="File with explanations" ref={setBoxEl}>
        {header}
        <CodeTip>
          <div className="fr-inline">
            {lines.slice(from).map((segs, j) => {
              const i = from + j;
              const n = i + 1;
              const before: React.ReactNode[] = [];
              while (ci < cards.length && cards[ci].startLine <= n) {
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
      </>
    );
  }

  return (
    <>
    {viewBar}
    <section className="card fr" aria-label="File with explanations" ref={setBoxEl}>
      {header}
      <SideBySide
        cards={cards}
        lines={lines}
        from={from}
        links={links}
        active={active}
        setActive={setActive}
        owners={owners}
        renderCard={card}
        marked={marked}
        activeCard={activeCard}
        measured={width !== null}
      />
    </section>
    </>
  );
}

/**
 * The last line (1-based) of a file's opening block: blank lines, comments (the licence, the
 * module's doc comment), `import`, `module` and `prelude`. 0 when the block is too short to fold.
 * A declaration's own doc comment (`/--`) ends the block, so it stays beside its declaration.
 */
function fileHeaderEnd(text: string): number {
  const rows = text.split("\n");
  let end = 0;
  let depth = 0;
  const count = (s: string, t: string) => s.split(t).length - 1;
  for (let i = 0; i < rows.length; i++) {
    const t = rows[i].trim();
    if (depth > 0) {
      depth += count(t, "/-") - count(t, "-/");
      end = i + 1;
      continue;
    }
    if (t === "") continue;
    if (t.startsWith("/--")) break;
    if (t.startsWith("/-")) {
      depth = count(t, "/-") - count(t, "-/");
      end = i + 1;
      continue;
    }
    if (t.startsWith("--") || /^(public\s+)?(meta\s+)?import\s/.test(t) || t === "module" || t === "prelude") {
      end = i + 1;
      continue;
    }
    break;
  }
  return end >= 8 ? end : 0;
}

/** Pixels a card may sit below the reading line and still count as being read. */
const SLACK = 14;

/** Where the eye reads: below the sticky header and toolbar, about a third of the way down. */
function readingLine(): number {
  return Math.max(150, Math.min(window.innerHeight * 0.3, 260));
}

/** The last element whose top is at or above y (window coordinates), or -1. Cards run top to bottom. */
function lastAbove(els: HTMLElement[], y: number): number {
  let lo = 0;
  let hi = els.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (els[mid].getBoundingClientRect().top <= y) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

function isMarked(marked: { from: number; to: number } | null | undefined, n: number) {
  return !!marked && n >= marked.from && n <= marked.to;
}

/**
 * One line of code. Memoised: pointing at code changes which lines are lit, and only those lines
 * should render again, not the thousands of others in a long file.
 */
const CodeLine = memo(function CodeLine({
  n,
  segs,
  links,
  on,
  marked,
  own = -1,
  onOwner,
}: {
  n: number;
  segs: ReturnType<typeof segmentLines>[number];
  links: Record<string, CodeLink>;
  on: boolean;
  marked: boolean;
  /** The card this line belongs to, or -1. */
  own?: number;
  onOwner?: (i: number) => void;
}) {
  return (
    <div className={`code-line${on ? " on" : ""}${marked ? " marked" : ""}`} data-line={n} onMouseEnter={own >= 0 && onOwner ? () => onOwner(own) : undefined}>
      <span className="ln">{n}</span>
      <span className="lc">
        {segs.length === 0 ? " " : null}
        {segs.map((s, k) => renderSegment(s, k, EMPTY, links))}
      </span>
    </div>
  );
});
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
  measured,
  from,
}: {
  cards: ReaderCard[];
  lines: ReturnType<typeof segmentLines>;
  /** Index of the first line shown (the file header may be folded). */
  from: number;
  links: Record<string, CodeLink>;
  active: number | null;
  setActive: (i: number | null) => void;
  owners: Int32Array;
  renderCard: (c: ReaderCard, i: number, style?: React.CSSProperties, compact?: boolean) => React.ReactNode;
  marked?: { from: number; to: number } | null;
  activeCard: ReaderCard | null;
  /** False until the reader knows its own width. */
  measured: boolean;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const codeRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<{ tops: number[]; anchors: number[]; compact: boolean[]; height: number } | null>(null);
  // Room opened in the code before a declaration, so every card is read whole beside its code
  // instead of shrinking to its name when declarations sit close together.
  const [gaps, setGaps] = useState<number[]>([]);
  const gapsRef = useRef<number[]>([]);

  const measure = useCallback(() => {
    const code = codeRef.current;
    const box = wrap.current;
    if (!code || !box) return;
    const cardEls = box.querySelectorAll<HTMLElement>("[data-card]");
    const base = code.getBoundingClientRect().top;
    const measured = cards.map((c) => {
      const line = code.querySelector<HTMLElement>(`[data-line="${c.startLine}"]`);
      return line ? line.getBoundingClientRect().top - base + line.offsetHeight / 2 : 0;
    });
    // Where each line would be with no room opened: the measured place, less the room above it.
    const old = gapsRef.current;
    let before = 0;
    const natural = measured.map((y, i) => {
      before += old[i] ?? 0;
      return y - before;
    });
    const tops: number[] = [];
    const anchors: number[] = [];
    const next: number[] = [];
    let shift = 0;
    let floor = 0;
    cards.forEach((_, i) => {
      const want = natural[i] + shift - 18;
      const gap = i > 0 ? Math.max(0, Math.ceil(floor - want)) : 0;
      shift += gap;
      next.push(gap);
      const top = Math.max(natural[i] + shift - 18, floor);
      tops.push(top);
      anchors.push(natural[i] + shift);
      floor = top + (cardEls[i]?.scrollHeight ?? 80) + GAP;
    });
    const changed = next.length !== old.length || next.some((g, i) => Math.abs(g - (old[i] ?? 0)) > 1);
    if (changed) {
      gapsRef.current = next;
      setGaps(next);
    }
    setLayout({ tops, anchors, compact: cards.map(() => false), height: Math.max(code.offsetHeight + (changed ? shift - before : 0), floor) });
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

  const gapAt = useMemo(() => new Map(cards.map((c, i) => [c.startLine, gaps[i] ?? 0] as const)), [cards, gaps]);

  return (
    <div className={`fr-grid${measured ? "" : " measuring"}`} ref={wrap} style={{ minHeight: layout?.height }}>
      <CodeTip className="fr-cards-host">
      <div className="fr-cards" style={{ height: layout?.height }}>
        {cards.map((c, i) =>
          renderCard(
            c,
            i,
            { position: "absolute", left: 0, right: 0, top: layout?.tops[i] ?? 0, visibility: layout ? "visible" : "hidden" },
            layout?.compact[i],
          ),
        )}
      </div>
      </CodeTip>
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
          {lines.slice(from).map((segs, j) => {
            const i = from + j;
            const n = i + 1;
            const own = owners[n];
            const inActive = !!activeCard && n >= activeCard.startLine && n <= activeCard.endLine;
            const room = gapAt.get(n);
            return (
              <Fragment key={i}>
              {room ? <div className="fr-room" style={{ height: room }} aria-hidden="true" /> : null}
              <CodeLine
                key={i}
                n={n}
                segs={segs}
                links={links}
                on={inActive}
                marked={isMarked(marked, n)}
                own={own}
                onOwner={setActive}
              />
              </Fragment>
            );
          })}
        </div>
      </CodeTip>
    </div>
  );
}
