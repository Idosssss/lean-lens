"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

export interface FinderFile {
  path: string;
  kb: number;
  verified: boolean;
}

const SHOW = 200;

/** The repository's Lean files with a filter; large libraries are searched, not scrolled. */
export function FileFinder({ files, base, sha }: { files: FinderFile[]; base: string; sha: string }) {
  const [q, setQ] = useState("");
  const matches = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return terms.length ? files.filter((f) => terms.every((t) => f.path.toLowerCase().includes(t))) : files;
  }, [q, files]);
  // Without a report the column would be a dash on every row; with one, only covered files are marked.
  const anyReport = useMemo(() => files.some((f) => f.verified), [files]);

  return (
    <>
      <div className="card-head">
        <h2 id="files-h">Lean files</h2>
        <span className="note num">
          {q ? `${matches.length.toLocaleString("en-US")} of ${files.length.toLocaleString("en-US")}` : files.length.toLocaleString("en-US")}
        </span>
      </div>
      <div style={{ padding: "12px var(--pad) 4px" }}>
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
      </div>
      <table className="table">
        <thead>
          <tr>
            <th>Path</th>
            {anyReport && <th className="hide-phone">Lean report</th>}
            <th className="right">Size</th>
          </tr>
        </thead>
        <tbody>
          {matches.slice(0, SHOW).map((f) => (
            <tr key={f.path} className="rowlink">
              <td style={{ overflowWrap: "anywhere" }}>
                <Link href={`${base}?ref=${sha}&file=${encodeURIComponent(f.path)}`}>
                  {/* A break opportunity after each "/", so a long path wraps between folders, not inside a name. */}
                  <code>
                    {f.path.split("/").map((part, i, all) => (
                      <span key={i}>
                        {part}
                        {i < all.length - 1 && (
                          <>
                            /<wbr />
                          </>
                        )}
                      </span>
                    ))}
                  </code>
                </Link>
              </td>
              {anyReport && <td className="hide-phone">{f.verified && <span className="pill pill-neutral">Covered</span>}</td>}
              <td className="right num muted">{f.kb.toFixed(1)} KB</td>
            </tr>
          ))}
          {matches.length === 0 && (
            <tr>
              <td colSpan={anyReport ? 3 : 2}>
                <span className="muted">No file path contains “{q}”.</span>
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {matches.length > SHOW && (
        <p className="muted" style={{ fontSize: 13, padding: "10px var(--pad) 16px", margin: 0 }}>
          Showing the first {SHOW}. Narrow the filter to see the rest.
        </p>
      )}
    </>
  );
}
