"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { EXAMPLES, exampleHref } from "@/lib/examples";
import { startNavProgress } from "./NavProgress";

export interface PaletteRepo {
  owner: string;
  repo: string;
  sha: string;
  /** Only this folder of the repository is open. */
  folder?: string;
  /** Declarations of the file being read, so they are findable even in a very large repository. */
  fileDecls?: [string, string, string, number][];
}

interface Item {
  id: string;
  title: string;
  sub: string;
  kind: string;
  href: string;
}

type Index = { files: string[]; decls: [string, string, string, number][]; partial: boolean };

/** Score a candidate: whole-name prefix > word prefix > substring > letters in order. 0 means no match. */
function score(query: string, text: string): number {
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  if (!q) return 1;
  const short = t.replace(/^.*[./]/, "");
  if (short.startsWith(q)) return 100 - short.length / 100;
  if (t.startsWith(q)) return 90 - t.length / 100;
  const at = t.indexOf(q);
  if (at >= 0) return (/[._/]/.test(t[at - 1] ?? "") ? 70 : 50) - t.length / 100;
  let i = 0;
  for (const ch of t) if (ch === q[i]) i++;
  return i === q.length ? 20 - t.length / 100 : 0;
}

function recentRepos(): { label: string; href: string }[] {
  try {
    const list: string[] = JSON.parse(localStorage.getItem("lean-lens:recent") ?? "[]");
    return list.slice(0, 5).map((r) => {
      const m = /github\.com\/([^/]+)\/([^/#?]+)/.exec(r) ?? /^([^/\s]+)\/([^/\s]+)$/.exec(r.trim());
      return m ? { label: `${m[1]}/${m[2].replace(/\.git$/, "")}`, href: `/${m[1]}/${m[2].replace(/\.git$/, "")}` } : null;
    }).filter((x): x is { label: string; href: string } => !!x);
  } catch {
    return [];
  }
}

/**
 * ⌘K: jump to any theorem, definition or file of the repository being read, or search Mathlib.
 * Opens with ⌘K / Ctrl+K or "/", moves with the arrow keys, opens with Enter.
 */
export function CommandPalette({ repo }: { repo?: PaletteRepo }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [index, setIndex] = useState<{ key: string; value: Index } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const openRef = useRef(false);
  const key = repo ? `${repo.owner}/${repo.repo}@${repo.sha}:${repo.folder ?? ""}` : "";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The target can be the document or window, which have no closest().
      const typing = e.target instanceof Element ? e.target.closest("input, textarea, [contenteditable]") : null;
      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === "/" && !typing) {
        e.preventDefault();
        setOpen(true);
      } else if (e.key === "Escape") setOpen(false);
      else if (openRef.current && !typing && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
        // Letters typed in the moment between opening and the box taking focus belong in the box.
        e.preventDefault();
        setQ((v) => v + e.key);
        input.current?.focus();
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("lean-lens:palette", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("lean-lens:palette", onOpen);
    };
  }, []);

  // Load the repository's index the first time the palette opens on a repository page.
  useEffect(() => {
    if (!open || !repo || index?.key === key) return;
    const ctrl = new AbortController();
    fetch(`/api/index?${new URLSearchParams({ owner: repo.owner, repo: repo.repo, sha: repo.sha, ...(repo.folder ? { folder: repo.folder } : {}) })}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j && setIndex({ key, value: j }))
      .catch(() => {});
    return () => ctrl.abort();
  }, [open, repo, key, index?.key]);

  useEffect(() => {
    openRef.current = open;
    if (open) input.current?.focus();
  }, [open]);

  const items = useMemo<Item[]>(() => {
    const out: (Item & { s: number })[] = [];
    const term = q.trim();
    const ix = index?.key === key ? index.value : null;
    if (repo && ix) {
      const base = `/${repo.owner}/${repo.repo}?ref=${repo.sha}${repo.folder ? `&folder=${encodeURIComponent(repo.folder)}` : ""}`;
      const seen = new Set(ix.decls.map((d) => `${d[0]}:${d[3]}`));
      const all = [...ix.decls, ...(repo.fileDecls ?? []).filter((d) => !seen.has(`${d[0]}:${d[3]}`))];
      for (const [name, kind, path, line] of all) {
        const s = score(term, name);
        if (s > 0 && (term || kind === "theorem"))
          out.push({ id: `d:${name}:${line}`, title: name.replace(/^.*\./, ""), sub: `${kind} · ${path}:${line}`, kind, s: s + (kind === "theorem" ? 2 : 0), href: `${base}&file=${encodeURIComponent(path)}&decl=${encodeURIComponent(name)}` });
      }
      for (const path of ix.files) {
        const s = score(term, path);
        if (s > 0) out.push({ id: `f:${path}`, title: path.split("/").pop()!, sub: path, kind: "file", s: s - 5, href: `${base}&file=${encodeURIComponent(path)}` });
      }
    }
    out.sort((a, b) => b.s - a.s);
    const top: Item[] = out.slice(0, term ? 40 : 12);
    if (!repo || !term) {
      for (const r of recentRepos()) if (!term || score(term, r.label)) top.push({ id: `r:${r.href}`, title: r.label, sub: "opened recently", kind: "repository", href: r.href });
      if (!repo)
        for (const e of EXAMPLES) if (!term || score(term, e.title)) top.push({ id: `e:${e.file}`, title: e.title, sub: `${e.owner}/${e.repo}`, kind: "example", href: exampleHref(e) });
    }
    const PAGES = [
      { id: "paste", title: "Paste Lean code", sub: "audit a proof without a repository", href: "/paste", words: "paste lean code snippet" },
      { id: "study", title: "The audit challenge", sub: "judge four proofs, with and without Lean Lens", href: "/study", words: "audit challenge study test" },
      { id: "report", title: "Get Lean's report", sub: "make every label come from Lean", href: "/report", words: "get lean report github workflow export" },
      { id: "about", title: "How trust works", sub: "where each label comes from", href: "/about", words: "how trust works about axioms" },
    ];
    for (const pg of PAGES) if (!term || score(term, pg.words)) top.push({ id: pg.id, title: pg.title, sub: pg.sub, kind: "page", href: pg.href });
    if (term) top.push({ id: "search", title: `Search Mathlib for “${term}”`, sub: "find a lemma by meaning or by name", kind: "search", href: `/search?q=${encodeURIComponent(term)}` });
    return top;
  }, [q, index, key, repo]);

  const go = (it: Item | undefined) => {
    if (!it) return;
    setOpen(false);
    setQ("");
    startNavProgress();
    router.push(it.href);
  };

  if (!open) return null;
  const loading = !!repo && index?.key !== key;
  const active = Math.min(sel, Math.max(0, items.length - 1));

  return (
    <div className="palette-backdrop" role="presentation" onClick={() => setOpen(false)}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Jump to" onClick={(e) => e.stopPropagation()}>
        <div className="palette-input">
          <svg width="18" height="18" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="7" cy="7" r="4.6" stroke="currentColor" strokeWidth="1.6" />
            <path d="M10.4 10.4 14 14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <input
            ref={input}
            value={q}
            placeholder={repo ? `Jump to a theorem, definition or file in ${repo.repo}…` : "Jump to a repository, an example, or search Mathlib…"}
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSel((s) => Math.min(s + 1, items.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSel((s) => Math.max(s - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                go(items[active]);
              }
            }}
            aria-label="Search"
          />
          <kbd>esc</kbd>
        </div>
        <ul className="palette-list" role="listbox">
          {loading && <li className="palette-note">Listing the repository…</li>}
          {!loading && index?.value.partial && q.trim() === "" && (
            <li className="palette-note">This repository is large: all files and this file&apos;s declarations are listed. For anything else, search Mathlib.</li>
          )}
          {items.map((it, i) => (
            <li
              key={it.id}
              role="option"
              aria-selected={i === active}
              className={i === active ? "on" : undefined}
              onMouseEnter={() => setSel(i)}
              onClick={() => go(it)}
            >
              <span className={`palette-kind kind-${it.kind}`}>{it.kind}</span>
              <span className="palette-title">{it.title}</span>
              <span className="palette-sub">{it.sub}</span>
            </li>
          ))}
          {!loading && items.length === 0 && <li className="palette-note">Nothing matches.</li>}
        </ul>
        <div className="palette-foot">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> to move · <kbd>enter</kbd> to open
          </span>
          <span>
            <kbd>⌘</kbd> <kbd>K</kbd> anywhere
          </span>
        </div>
      </div>
    </div>
  );
}
