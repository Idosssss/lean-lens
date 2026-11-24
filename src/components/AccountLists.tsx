"use client";

import Link from "next/link";
import { useState, useTransition, type ReactNode } from "react";
import { deleteShare, markWatchSeen, setSaved, watchRepo } from "@/app/actions";

interface SavedRow {
  id: string;
  kind: string;
  owner: string;
  repo: string;
  path: string;
  decl: string;
  note: string;
  updated_at: string;
}
interface WatchRow {
  owner: string;
  repo: string;
  seen_sha: string;
  updated_at: string;
  current: ReactNode;
}
interface ShareRow {
  id: string;
  owner: string;
  repo: string;
  path: string;
  decl: string;
  note: string;
  created_at: string;
}

const date = (s: string) => new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

function hrefOf(r: { owner: string; repo: string; path: string; decl: string }) {
  const qs = new URLSearchParams();
  if (r.path) qs.set("file", r.path);
  if (r.decl) qs.set("decl", r.decl);
  const q = qs.toString();
  return `/${r.owner}/${r.repo}${q ? `?${q}` : ""}`;
}

/** Saved items, watched projects and share links, with their small actions. */
export function AccountLists({ saved, watches, shares }: { saved: SavedRow[]; watches: WatchRow[]; shares: ShareRow[] }) {
  const [pending, start] = useTransition();
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [copied, setCopied] = useState<string | null>(null);
  const hide = (id: string) => setHidden((h) => new Set(h).add(id));

  return (
    <>
      <section className="card" aria-labelledby="saved-h">
        <div className="card-head">
          <h2 id="saved-h">Saved</h2>
          <span className="note num">{saved.length}</span>
        </div>
        {saved.length === 0 ? (
          <div className="card-body">
            <p className="empty">Nothing saved yet. Use Save on a repository, file or theorem; your notes appear here.</p>
          </div>
        ) : (
          <ul className="rows">
            {saved
              .filter((s) => !hidden.has(s.id))
              .map((s) => (
                <li key={s.id} className="row">
                  <div className="row-main">
                    <Link href={hrefOf(s)} className="row-title">
                      {s.decl ? <code>{s.decl}</code> : s.path ? <code>{s.path.split("/").pop()}</code> : `${s.owner}/${s.repo}`}
                    </Link>
                    <div className="row-sub">
                      {s.owner}/{s.repo}
                      {s.path && !s.decl ? ` · ${s.path}` : ""} · {date(s.updated_at)}
                    </div>
                    {s.note && <p className="row-note">{s.note}</p>}
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-small"
                    disabled={pending}
                    onClick={() =>
                      start(async () => {
                        const r = await setSaved({ kind: s.kind as "repo", owner: s.owner, repo: s.repo, path: s.path, decl: s.decl }, false);
                        if (r.ok) hide(s.id);
                      })
                    }
                  >
                    Remove
                  </button>
                </li>
              ))}
          </ul>
        )}
      </section>

      <section className="card" aria-labelledby="watch-h">
        <div className="card-head">
          <h2 id="watch-h">Watching</h2>
          <span className="note">Changes since you last looked</span>
        </div>
        {watches.length === 0 ? (
          <div className="card-body">
            <p className="empty">Watch a repository from its page to see here when sorries are fixed or new results land.</p>
          </div>
        ) : (
          <ul className="rows">
            {watches
              .filter((w) => !hidden.has(`w:${w.owner}/${w.repo}`))
              .map((w) => (
                <li key={`${w.owner}/${w.repo}`} className="row">
                  <div className="row-main">
                    <Link href={`/${w.owner}/${w.repo}`} className="row-title">
                      {w.owner}/{w.repo}
                    </Link>
                    <div className="row-sub">
                      Last seen at <code>{w.seen_sha.slice(0, 7)}</code> on {date(w.updated_at)}
                    </div>
                    <div style={{ marginTop: 6, fontSize: 14 }}>{w.current}</div>
                  </div>
                  <div className="row-actions">
                    <button type="button" className="btn btn-secondary btn-small" disabled={pending} onClick={() => start(async () => void (await markWatchSeen(w.owner, w.repo)))}>
                      Mark seen
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-small"
                      disabled={pending}
                      onClick={() =>
                        start(async () => {
                          const r = await watchRepo(w.owner, w.repo, false);
                          if (r.ok) hide(`w:${w.owner}/${w.repo}`);
                        })
                      }
                    >
                      Stop
                    </button>
                  </div>
                </li>
              ))}
          </ul>
        )}
      </section>

      <section className="card" aria-labelledby="shares-h">
        <div className="card-head">
          <h2 id="shares-h">Shared links</h2>
          <span className="note">Anyone with a link can open it</span>
        </div>
        {shares.length === 0 ? (
          <div className="card-body">
            <p className="empty">Share a theorem from its page, with a note and the lines you mean.</p>
          </div>
        ) : (
          <ul className="rows">
            {shares
              .filter((s) => !hidden.has(`s:${s.id}`))
              .map((s) => (
                <li key={s.id} className="row">
                  <div className="row-main">
                    <Link href={`/s/${s.id}`} className="row-title">
                      {s.decl ? <code>{s.decl}</code> : <code>{s.path.split("/").pop()}</code>}
                    </Link>
                    <div className="row-sub">
                      {s.owner}/{s.repo} · {date(s.created_at)}
                    </div>
                    {s.note && <p className="row-note">{s.note}</p>}
                  </div>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn btn-secondary btn-small"
                      onClick={() => {
                        navigator.clipboard?.writeText(`${location.origin}/s/${s.id}`).then(() => setCopied(s.id));
                      }}
                    >
                      {copied === s.id ? "Copied" : "Copy link"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-small"
                      disabled={pending}
                      onClick={() =>
                        start(async () => {
                          const r = await deleteShare(s.id);
                          if (r.ok) hide(`s:${s.id}`);
                        })
                      }
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ))}
          </ul>
        )}
      </section>
    </>
  );
}
