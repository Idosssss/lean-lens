"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { buildDirs, levelOf, searchFiles, soleFolder, type FinderFile, type Level } from "@/lib/filetree";
import { ChevronIcon, FileIcon, FolderIcon } from "./icons";

export type { FinderFile };

const SHOW = 200;

const size = (kb: number) =>
  kb >= 1024 * 1024 ? `${(kb / 1024 / 1024).toFixed(1)} GB` : kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb.toFixed(1)} KB`;

/** A large repository: the folders are fetched as they are opened, and the filter runs on the server. */
export interface RemoteFiles {
  owner: string;
  repo: string;
  total: number;
  /** Only this folder of the repository is open. */
  folder?: string;
  /** The top folder's contents, and the folder opened on arrival with its contents, from the server. */
  levels: Record<string, Level>;
}

/**
 * The repository's Lean files as folders that open in place, as on GitHub. Typing a filter lists the
 * matching paths instead: a large library is searched, not browsed.
 */
export function FileFinder({ files, base, sha, remote, folder }: { files: FinderFile[]; base: string; sha: string; remote?: RemoteFiles; folder?: string }) {
  const [q, setQ] = useState("");
  const root = useMemo(() => (remote ? null : buildDirs(files)), [files, remote]);
  const [levels, setLevels] = useState<Record<string, Level | "loading" | "failed">>(() => remote?.levels ?? {});
  const level = (path: string): Level | "loading" | "failed" | null => (root ? levelOf(root, path) : levels[path] ?? null);
  const total = remote?.total ?? files.length;
  // Without a report the column would be a dash on every row; with one, only covered files are marked.
  const anyReport = useMemo(() => files.some((f) => f.verified), [files]);

  // The first screen shows files: a repository whose files all sit in one folder opens that folder.
  const [open, setOpen] = useState<Set<string>>(() => {
    const top = root ? levelOf(root, "") : remote?.levels[""];
    const only = top ? soleFolder(top) : null;
    return new Set(only ? [only] : []);
  });

  const api = (params: Record<string, string>) =>
    `/api/files?${new URLSearchParams({ owner: remote!.owner, repo: remote!.repo, sha, ...(remote!.folder ? { folder: remote!.folder } : {}), ...params })}`;

  const toggle = (p: string) => {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
    if (remote && !levels[p]) {
      setLevels((l) => ({ ...l, [p]: "loading" }));
      fetch(api({ dir: p }))
        .then((r) => (r.ok ? (r.json() as Promise<Level>) : Promise.reject()))
        .then((lv) => setLevels((l) => ({ ...l, [p]: lv })))
        .catch(() => setLevels((l) => ({ ...l, [p]: "failed" })));
    }
  };

  // The filter: in the browser for a small repository, on the server (after a pause in typing) for a large one.
  const local = useMemo(() => (remote ? null : searchFiles(files, q, SHOW)), [files, q, remote]);
  const [found, setFound] = useState<{ q: string; matches: FinderFile[]; total: number } | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    if (!remote || !q.trim()) return;
    const n = ++seq.current;
    const t = setTimeout(() => {
      fetch(api({ q }))
        .then((r) => (r.ok ? (r.json() as Promise<{ matches: FinderFile[]; total: number }>) : Promise.reject()))
        .then((res) => n === seq.current && setFound({ q, ...res }))
        .catch(() => n === seq.current && setFound({ q, matches: [], total: 0 }));
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- api() depends only on remote and sha
  }, [q, remote, sha]);
  const searching = !!q.trim();
  const result = local ?? (found && found.q === q ? found : null);
  const cols = anyReport ? 3 : 2;

  const fileRow = (f: FinderFile, depth: number, label: React.ReactNode) => (
    <tr key={f.path} className="rowlink">
      <td style={{ overflowWrap: "anywhere", paddingLeft: depth ? `calc(var(--pad) + ${depth * 20}px)` : undefined }}>
        <Link href={`${base}?ref=${sha}${folder ? `&folder=${encodeURIComponent(folder)}` : ""}&file=${encodeURIComponent(f.path)}`} className="tree-file" title={f.path}>
          {depth > 0 && <FileIcon size={14} className="tree-icon" />}
          <code>{label}</code>
        </Link>
      </td>
      {anyReport && <td className="hide-phone">{f.verified && <span className="pill pill-neutral">Covered</span>}</td>}
      <td className="right num muted">{size(f.kb)}</td>
    </tr>
  );

  const note = (key: string, depth: number, text: string) => (
    <tr key={key}>
      <td colSpan={cols} style={{ paddingLeft: `calc(var(--pad) + ${depth * 20}px)` }}>
        <span className="muted">{text}</span>
      </td>
    </tr>
  );

  // Rows for one folder's contents: folders first, then files, each sorted by name (numbers in order).
  const rows = (path: string, depth: number): React.ReactNode[] => {
    const lv = level(path);
    if (lv === "loading" || lv === null) return [note(`${path}:loading`, depth, "Opening…")];
    if (lv === "failed") return [note(`${path}:failed`, depth, "This folder could not be opened. Close it and try again.")];
    return [
      ...lv.dirs.map((d) => {
        const isOpen = open.has(d.path);
        return (
          <Fragment key={d.path}>
            <tr className="rowlink folder-row">
              <td style={{ paddingLeft: `calc(var(--pad) + ${depth * 20}px)` }}>
                <button type="button" className="tree-folder" onClick={() => toggle(d.path)} aria-expanded={isOpen} title={d.path}>
                  <ChevronIcon size={14} open={isOpen} />
                  <FolderIcon size={15} className="tree-icon" />
                  <span className="tree-name">{d.label}</span>
                  <span className="count num">
                    {d.count.toLocaleString("en-US")} {d.count === 1 ? "file" : "files"}
                  </span>
                </button>
              </td>
              {anyReport && <td className="hide-phone" />}
              <td className="right num muted">{size(d.kb)}</td>
            </tr>
            {isOpen && rows(d.path, depth + 1)}
          </Fragment>
        );
      }),
      ...lv.files.map((f) => fileRow(f, depth, f.path.slice(f.path.lastIndexOf("/") + 1))),
    ];
  };

  const flat = (f: FinderFile) =>
    fileRow(
      f,
      0,
      // A break opportunity after each "/", so a long path wraps between folders, not inside a name.
      f.path.split("/").map((part, i, all) => (
        <span key={i}>
          {part}
          {i < all.length - 1 && (
            <>
              /<wbr />
            </>
          )}
        </span>
      )),
    );

  const top = level("");
  const folders = !!top && typeof top === "object" && top.dirs.length > 0;
  return (
    <>
      <div className="card-head">
        <h2 id="files-h">Lean files</h2>
        <span className="note num">
          {searching && result ? `${result.total.toLocaleString("en-US")} of ${total.toLocaleString("en-US")}` : total.toLocaleString("en-US")}
        </span>
      </div>
      <div className="finder-bar" style={{ padding: "12px var(--pad) 4px" }}>
        <label htmlFor="file-filter" className="sr-only">
          Filter files
        </label>
        <input
          id="file-filter"
          className="input input-small"
          placeholder="Filter by path, e.g. prime infinite"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
        {!searching && folders && open.size > 0 && (
          <button type="button" className="btn-text" onClick={() => setOpen(new Set())}>
            Close all folders
          </button>
        )}
      </div>
      <table className="table file-tree">
        <thead>
          <tr>
            <th>{searching ? "Path" : "Name"}</th>
            {anyReport && <th className="hide-phone">Lean report</th>}
            <th className="right">Size</th>
          </tr>
        </thead>
        <tbody aria-live={searching ? "polite" : undefined}>
          {!searching
            ? rows("", 0)
            : !result
              ? note("searching", 0, "Searching…")
              : result.matches.length === 0
                ? note("none", 0, `No file path contains “${q.trim()}”.`)
                : result.matches.map(flat)}
        </tbody>
      </table>
      {searching && result && result.total > result.matches.length && (
        <p className="muted" style={{ fontSize: 13, padding: "10px var(--pad) 16px", margin: 0 }}>
          Showing the first {result.matches.length.toLocaleString("en-US")}. Narrow the filter to see the rest.
        </p>
      )}
    </>
  );
}
