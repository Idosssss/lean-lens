"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

const RETRY_KEY = "lean-lens:auto-retry";

/**
 * Most errors here are passing: a page left open across a new deploy asks the new server for
 * pieces of the old version, or GitHub or LeanSearch answered slowly on a first visit. A fresh
 * load fixes both, so the page reloads once on its own; the message only shows if that fails too.
 */
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [retrying, setRetrying] = useState(true);

  useEffect(() => {
    console.error(error);
    let last = 0;
    try {
      last = Number(sessionStorage.getItem(RETRY_KEY) ?? 0);
    } catch {
      /* storage unavailable: no automatic retry */
    }
    // Reload at most once every 30 seconds, so a real failure cannot loop.
    if (Date.now() - last > 30_000) {
      try {
        sessionStorage.setItem(RETRY_KEY, String(Date.now()));
        location.reload();
        return;
      } catch {
        /* fall through to the message */
      }
    }
    const id = setTimeout(() => setRetrying(false), 0);
    return () => clearTimeout(id);
  }, [error]);

  if (retrying) {
    return (
      <main className="page">
        <div className="center-page">
          <span className="spinner" aria-hidden="true" />
          <p className="finding">Loading again…</p>
        </div>
      </main>
    );
  }

  return (
    <main className="page">
      <div className="center-page">
        <h1 className="title">Something went wrong</h1>
        <p className="finding">The page could not be shown, even after a second try. GitHub or LeanSearch may be slow right now.</p>
        <div className="key-actions" style={{ justifyContent: "center" }}>
          <button
            className="btn btn-primary"
            onClick={() => {
              reset();
              location.reload();
            }}
          >
            Try again
          </button>
          <Link className="btn btn-secondary" href="/">
            Home
          </Link>
        </div>
        {error.digest && <p className="error-code">Error code {error.digest}: send it along if this keeps happening.</p>}
      </div>
    </main>
  );
}
