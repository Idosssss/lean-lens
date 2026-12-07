"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useReading } from "@/lib/reading";
import { FileTree } from "./FileTree";
import { FileIcon } from "./icons";

export interface OutlineItem {
  fullName: string;
  name: string;
  kind: string;
  line: number;
  href: string;
  tone: "positive" | "negative" | "warning" | "neutral";
}

const KIND_SHORT: Record<string, string> = { theorem: "thm", lemma: "lem", def: "def", abbrev: "def", structure: "str", class: "cls", inductive: "ind", instance: "ins", axiom: "ax", example: "ex", opaque: "def" };

/**
 * The sidebar's two lists, with one filter for both: the repository's files (a tree, or a flat
 * list of matches while filtering) and, on a file, its declarations in file order.
 */
export function SidebarNav({
  paths,
  current,
  hrefFor,
  label,
  outline,
  currentDecl,
}: {
  paths: string[];
  current: string | null;
  hrefFor: { base: string; ref: string };
  label: string;
  outline: OutlineItem[] | null;
  currentDecl: string | null;
}) {
  const [q, setQ] = useState("");
  // On a file's reader, the declaration on screen; the outline marks it and keeps it in view.
  const reading = useReading();
  const outlineRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = outlineRef.current;
    if (!nav || !reading || currentDecl) return;
    const el = nav.querySelector<HTMLElement>(`[data-decl="${CSS.escape(reading)}"]`);
    if (!el) return;
    // Scroll only the outline's own box, never the page.
    const box = nav.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (r.top < box.top) nav.scrollTop -= box.top - r.top + 6;
    else if (r.bottom > box.bottom) nav.scrollTop += r.bottom - box.bottom + 6;
  }, [reading, currentDecl]);
  const query = q.trim().toLowerCase();
  const files = useMemo(() => (query ? paths.filter((p) => p.toLowerCase().includes(query)).slice(0, 60) : null), [paths, query]);
  const decls = useMemo(
    () => (outline ? (query ? outline.filter((d) => d.fullName.toLowerCase().includes(query)) : outline) : null),
    [outline, query],
  );
  // Two declarations can share a last name (Nat.sum_four_squares, Prime.sum_four_squares):
  // those get their namespace in front, so the list never shows the same entry twice.
  const repeated = useMemo(() => {
    const seen = new Map<string, number>();
    for (const d of outline ?? []) seen.set(short(d.fullName), (seen.get(short(d.fullName)) ?? 0) + 1);
    return new Set([...seen].filter(([, n]) => n > 1).map(([k]) => k));
  }, [outline]);

  return (
    <>
      <label className="side-filter">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={outline ? "Filter files and theorems" : "Filter files"}
          aria-label="Filter the sidebar"
          spellCheck={false}
        />
      </label>

      {decls && (
        <div className="side-section">
          <div className="nav-label">
            In this file <span className="num">{decls.length}</span>
          </div>
          <nav className="side-outline" aria-label="Declarations in this file" ref={outlineRef}>
            {decls.length === 0 && <p className="side-empty">No declaration matches.</p>}
            {decls.map((d) => (
              <Link
                key={d.fullName + d.line}
                href={d.href}
                data-decl={d.fullName}
                className={`nav-item outline-item tone-${d.tone}${!currentDecl && d.fullName === reading ? " reading" : ""}`}
                aria-current={d.fullName === currentDecl ? "page" : undefined}
                title={`${d.fullName} · line ${d.line}`}
              >
                <span className="outline-dot" aria-hidden="true" />
                <span className="label">
                  {repeated.has(short(d.fullName)) && <span className="outline-ns">{owner(d.fullName)}</span>}
                  {short(d.fullName)}
                </span>
                <span className="outline-kind">{KIND_SHORT[d.kind] ?? d.kind}</span>
              </Link>
            ))}
          </nav>
        </div>
      )}

      <div className="side-section">
        <div className="nav-label">{label}</div>
        {files ? (
          <nav className="nav-group">
            {files.length === 0 && <p className="side-empty">No file matches.</p>}
            {files.map((p) => (
              <Link
                key={p}
                href={`${hrefFor.base}?ref=${hrefFor.ref}&file=${encodeURIComponent(p)}`}
                className="nav-item"
                aria-current={p === current ? "page" : undefined}
                title={p}
              >
                <FileIcon />
                <span className="label">{p.split("/").pop()!.replace(/\.lean$/, "")}</span>
              </Link>
            ))}
          </nav>
        ) : (
          <FileTree paths={paths} current={current} hrefFor={hrefFor} />
        )}
      </div>
    </>
  );
}

function short(fullName: string): string {
  return fullName.replace(/^.*\./, "");
}

/** The namespace just above a name, with its dot: `Nat.` for `Nat.sum_four_squares`. */
function owner(fullName: string): string {
  const parts = fullName.split(".");
  return parts.length > 1 ? `${parts[parts.length - 2]}.` : "";
}
