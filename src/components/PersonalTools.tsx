"use client";

import { SignInButton } from "./SignIn";
import { useState, useTransition } from "react";
import { createShare, setSaved, watchRepo, type ItemAddress } from "@/app/actions";

/** Where to sign in and come back to this exact page. Read at click time from the address bar. */
function useLoginHref() {
  return () => `/auth/login?next=${encodeURIComponent(location.pathname + location.search)}`;
}

/** Save or unsave a repository, file or declaration. Signed-out readers are sent to sign in. */
export function SaveButton({ item, initial, signedIn }: { item: ItemAddress; initial: boolean; signedIn: boolean }) {
  const [saved, setSavedState] = useState(initial);
  const [pending, start] = useTransition();
  const login = useLoginHref();
  return (
    <button
      type="button"
      className={`btn ${saved ? "btn-primary" : "btn-secondary"}`}
      aria-pressed={saved}
      disabled={pending}
      onClick={() => {
        if (!signedIn) return void (location.href = login());
        start(async () => {
          const r = await setSaved(item, !saved);
          if (r.ok) setSavedState(r.saved);
        });
      }}
    >
      {saved ? "Saved" : "Save"}
    </button>
  );
}

export function WatchButton({ owner, repo, initial, signedIn }: { owner: string; repo: string; initial: boolean; signedIn: boolean }) {
  const [watching, setWatching] = useState(initial);
  const [pending, start] = useTransition();
  const login = useLoginHref();
  return (
    <button
      type="button"
      className="btn btn-secondary"
      aria-pressed={watching}
      disabled={pending}
      title="See in your account when sorries are fixed or new results land"
      onClick={() => {
        if (!signedIn) return void (location.href = login());
        start(async () => {
          const r = await watchRepo(owner, repo, !watching);
          if (r.ok) setWatching(r.watching);
        });
      }}
    >
      {pending ? "…" : watching ? "Watching" : "Watch"}
    </button>
  );
}

/** Private notes on a declaration, kept with the saved item. */
export function NotesCard({ item, initialNote, initialSaved, signedIn }: { item: ItemAddress; initialNote: string; initialSaved: boolean; signedIn: boolean }) {
  const [note, setNote] = useState(initialNote);
  const [savedNote, setSavedNote] = useState(initialNote);
  const [status, setStatus] = useState<string | null>(initialSaved ? null : null);
  const [pending, start] = useTransition();
  
  return (
    <section className="card" aria-labelledby="notes-h">
      <div className="card-head">
        <h2 id="notes-h">Your notes</h2>
        <span className="note">Private to you</span>
      </div>
      <div className="card-body">
        {signedIn ? (
          <>
            <textarea
              className="input textarea"
              rows={4}
              value={note}
              placeholder="What this means, what to check, questions for later…"
              onChange={(e) => setNote(e.target.value)}
              aria-label="Your notes on this declaration"
            />
            <div className="key-actions" style={{ marginTop: 8 }}>
              <button
                type="button"
                className="btn btn-primary btn-small"
                disabled={pending || note === savedNote}
                onClick={() =>
                  start(async () => {
                    const r = await setSaved(item, true, note);
                    if (r.ok) {
                      setSavedNote(note);
                      setStatus("Saved to your account");
                    } else setStatus(r.error);
                  })
                }
              >
                {pending ? "Saving…" : "Save note"}
              </button>
              {status && <span className="muted" style={{ fontSize: 13 }}>{status}</span>}
            </div>
          </>
        ) : (
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            <SignInButton className="btn-text">Sign in</SignInButton>{" "}
            to keep notes on any theorem; they appear in your account.
          </p>
        )}
      </div>
    </section>
  );
}

/** Create a link to this declaration with a note and the lines it is about. */
export function ShareButton({
  address,
  lines,
  signedIn,
}: {
  address: { owner: string; repo: string; sha: string; path: string; decl: string };
  lines: { from: number; to: number };
  signedIn: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [from, setFrom] = useState(lines.from);
  const [to, setTo] = useState(lines.to);
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const login = useLoginHref();

  return (
    <>
      <button
        type="button"
        className="btn btn-secondary"
        onClick={() => {
          if (!signedIn) return void (location.href = login());
          setOpen(true);
        }}
      >
        Share
      </button>
      {open && (
        <div className="dialog-backdrop" role="presentation" onClick={() => setOpen(false)}>
          <div className="dialog card" role="dialog" aria-modal="true" aria-labelledby="share-h" onClick={(e) => e.stopPropagation()}>
            <div className="card-head">
              <h2 id="share-h">Share this {address.decl ? "theorem" : "file"}</h2>
              <button type="button" className="btn-text" onClick={() => setOpen(false)}>
                Close
              </button>
            </div>
            <div className="card-body">
              {link ? (
                <>
                  <p style={{ margin: "0 0 8px" }}>Anyone with this link sees the code at this commit, your note, and the lines marked.</p>
                  <div className="open-form">
                    <input className="input" readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Share link" />
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => navigator.clipboard?.writeText(link).then(() => setCopied(true))}
                    >
                      {copied ? "Copied" : "Copy"}
                    </button>
                  </div>
                </>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    start(async () => {
                      setError(null);
                      const r = await createShare({ ...address, note, lineFrom: from, lineTo: to });
                      if (r.ok) setLink(`${location.origin}/s/${r.id}`);
                      else setError(r.error);
                    });
                  }}
                >
                  <label className="field-label" htmlFor="share-note">
                    Note for the reader
                  </label>
                  <textarea
                    id="share-note"
                    className="input textarea"
                    rows={4}
                    maxLength={4000}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="e.g. Is the hypothesis on line 12 really needed? $n \ge 2$ seems enough."
                  />
                  <div className="share-lines">
                    <label className="field-label" htmlFor="share-from">
                      Mark lines
                    </label>
                    <input id="share-from" className="input input-small" type="number" min={1} value={from} onChange={(e) => setFrom(Number(e.target.value))} />
                    <span className="muted">to</span>
                    <input aria-label="Last line" className="input input-small" type="number" min={from} value={to} onChange={(e) => setTo(Number(e.target.value))} />
                  </div>
                  {error && <p className="form-error">{error}</p>}
                  <div className="key-actions" style={{ marginTop: 14 }}>
                    <button className="btn btn-primary" type="submit" disabled={pending}>
                      {pending ? "Creating…" : "Create link"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
