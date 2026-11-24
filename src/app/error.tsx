"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="page">
      <div className="center-page">
        <h1 className="title">Something went wrong</h1>
        <p className="finding">The page could not be shown. GitHub or an AI service may be slow; trying again usually works.</p>
        <div className="key-actions" style={{ justifyContent: "center" }}>
          <button className="btn btn-primary" onClick={reset}>
            Try again
          </button>
          <Link className="btn btn-secondary" href="/">
            Home
          </Link>
        </div>
      </div>
    </main>
  );
}
