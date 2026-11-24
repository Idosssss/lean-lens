"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { AccountButton } from "./AccountButton";
import { CloseIcon, Mark, MenuIcon } from "./icons";

export function Brand() {
  return (
    <Link href="/" className="brand">
      <Mark />
      <span className="wordmark">
        Lean<span>Lens</span>
      </span>
    </Link>
  );
}

/**
 * A light top bar on every page. Repository pages add a file sidebar under it;
 * on tablets and phones the sidebar folds into a sheet opened from the bar.
 */
export function Shell({ sidebar, children }: { sidebar?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <header className="topbar">
        <div className={`topbar-inner${sidebar ? " wide" : ""}`}>
          {sidebar && (
            <button
              className="icon-btn menu-btn"
              aria-label={open ? "Close files" : "Show files"}
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
            >
              {open ? <CloseIcon /> : <MenuIcon />}
            </button>
          )}
          <Brand />
          <nav className="top-links" aria-label="Site">
            <Link href="/search">Find a lemma</Link>
            <Link href="/about" className="hide-phone">
              How trust works
            </Link>
            <Link href="/" className="btn btn-primary btn-small hide-phone">
              Open a repository
            </Link>
            <AccountButton />
          </nav>
        </div>
      </header>
      {sidebar ? (
        <div className="shell">
          <aside
            className={`sidebar${open ? " open" : ""}`}
            aria-label="Files"
            onClick={(e) => {
              if ((e.target as HTMLElement).closest("a")) setOpen(false);
            }}
          >
            {sidebar}
          </aside>
          <main className="canvas">
            <div className="content">{children}</div>
          </main>
        </div>
      ) : (
        <>
          <main className="page">{children}</main>
          <footer className="site-foot">
            <span className="foot-brand">
              <Mark size={20} />
              Lean Lens reads public Lean repositories; it never runs them.
            </span>
            <nav aria-label="Footer">
              <Link href="/about">How trust works</Link>
              <Link href="/report">Get Lean&apos;s report</Link>
              <Link href="/privacy">What is stored</Link>
              <a href="https://github.com/Idosssss/lean-lens" target="_blank" rel="noreferrer">
                Source
              </a>
            </nav>
          </footer>
        </>
      )}
    </>
  );
}
