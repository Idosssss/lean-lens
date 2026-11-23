"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ChevronIcon, FileIcon, FolderIcon } from "./icons";

interface Node {
  name: string;
  path: string;
  children: Map<string, Node>;
  isFile: boolean;
}

function build(paths: string[]): Node {
  const root: Node = { name: "", path: "", children: new Map(), isFile: false };
  for (const p of paths) {
    const parts = p.split("/");
    let cur = root;
    parts.forEach((part, i) => {
      const sub = parts.slice(0, i + 1).join("/");
      if (!cur.children.has(part)) cur.children.set(part, { name: part, path: sub, children: new Map(), isFile: i === parts.length - 1 });
      cur = cur.children.get(part)!;
    });
  }
  return root;
}

function sorted(n: Node): Node[] {
  return [...n.children.values()].sort((a, b) => (a.isFile === b.isFile ? a.name.localeCompare(b.name) : a.isFile ? 1 : -1));
}

export function FileTree({ paths, current, hrefFor }: { paths: string[]; current: string | null; hrefFor: { base: string; ref: string } }) {
  const root = useMemo(() => build(paths), [paths]);
  const initiallyOpen = useMemo(() => {
    const s = new Set<string>();
    if (current) {
      const parts = current.split("/");
      for (let i = 1; i < parts.length; i++) s.add(parts.slice(0, i).join("/"));
    } else {
      // Open a single top-level folder so the first screen shows files, not one closed folder.
      const tops = sorted(root).filter((n) => !n.isFile);
      if (tops.length === 1) s.add(tops[0].path);
    }
    return s;
  }, [current, root]);
  const [open, setOpen] = useState<Set<string>>(initiallyOpen);

  const toggle = (p: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });

  const render = (n: Node) =>
    sorted(n).map((c) =>
      c.isFile ? (
        <Link
          key={c.path}
          href={`${hrefFor.base}?ref=${hrefFor.ref}&file=${encodeURIComponent(c.path)}`}
          className="nav-item"
          aria-current={c.path === current ? "page" : undefined}
          title={c.path}
        >
          <FileIcon />
          <span className="label">{c.name.replace(/\.lean$/, "")}</span>
        </Link>
      ) : (
        <div key={c.path}>
          <button className="nav-item" onClick={() => toggle(c.path)} aria-expanded={open.has(c.path)} title={c.path}>
            <ChevronIcon open={open.has(c.path)} />
            <span className="label">{c.name}</span>
            <span className="count num">{countFiles(c)}</span>
          </button>
          {open.has(c.path) && <div className="tree-children">{render(c)}</div>}
        </div>
      ),
    );

  return <nav className="nav-group">{render(root)}</nav>;
}

function countFiles(n: Node): number {
  let k = 0;
  for (const c of n.children.values()) k += c.isFile ? 1 : countFiles(c);
  return k;
}

export { FolderIcon };
