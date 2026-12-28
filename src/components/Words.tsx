import { own } from "@/lib/lean/table";
import Link from "next/link";
import type { CodeLink } from "@/lib/links";
import { Inline } from "./Doc";

/**
 * A plain reading: English with $…$ formulas, where library and repository names are written
 * ⟦label|Name⟧. Each becomes a link (to the definition in this repository, or to Mathlib's
 * documentation) whose meaning shows on hover through the surrounding CodeTip.
 */
export function Words({ text, links }: { text: string; links: Record<string, CodeLink> }) {
  // A long statement comes as lines; "• " lines are one fact each. Spans, since this sits inside a <p>.
  if (text.includes("\n")) {
    const lines = text.split("\n");
    return (
      <>
        {lines.map((line, i) =>
          line.startsWith("• ") ? (
            <span key={i} className="w-item">
              <Line text={line.slice(2)} links={links} />
            </span>
          ) : (
            <span key={i} className="w-line">
              <Line text={line} links={links} />
            </span>
          ),
        )}
      </>
    );
  }
  return <Line text={text} links={links} />;
}

function Line({ text, links }: { text: string; links: Record<string, CodeLink> }) {
  const parts = text.split(/(⟦[^⟧]*⟧)/);
  return (
    <>
      {parts.map((p, i) => {
        const m = /^⟦([^|⟧]*)\|([^⟧]*)⟧$/.exec(p);
        if (!m) return p ? <Inline key={i} text={p} /> : null;
        const [, label, name] = m;
        const l = own(links, name) ?? own(links, name.replace(/^.*\./, ""));
        const shown = <Inline text={label} />;
        if (!l) return <span key={i}>{shown}</span>;
        return /^https?:/.test(l.href) ? (
          <a key={i} href={l.href} target="_blank" rel="noreferrer" className={`w-link w-${l.kind}`} data-tip={l.tip}>
            {shown}
          </a>
        ) : (
          <Link key={i} href={l.href} className={`w-link w-${l.kind}`} data-tip={l.tip}>
            {shown}
          </Link>
        );
      })}
    </>
  );
}

/** The names a statement uses, as small links with their meaning on hover. */
export function UsedNames({ names, links }: { names: string[]; links: Record<string, CodeLink> }) {
  const seen = new Set<string>();
  const shown = names
    .map((n) => ({ n, l: own(links, n) ?? own(links, n.replace(/^.*\./, "")) }))
    .filter(({ l }) => {
      if (!l || seen.has(l.href)) return false;
      seen.add(l.href);
      return true;
    })
    .slice(0, 6);
  if (!shown.length) return null;
  return (
    <div className="w-uses">
      <span className="w-uses-label">Uses</span>
      {shown.map(({ n, l }) =>
        /^https?:/.test(l!.href) ? (
          <a key={n} href={l!.href} target="_blank" rel="noreferrer" className={`w-chip w-${l!.kind}`} data-tip={l!.tip}>
            {n.replace(/^.*\./, "")}
          </a>
        ) : (
          <Link key={n} href={l!.href} className={`w-chip w-${l!.kind}`} data-tip={l!.tip}>
            {n.replace(/^.*\./, "")}
          </Link>
        ),
      )}
    </div>
  );
}
