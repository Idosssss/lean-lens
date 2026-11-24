"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { CloseIcon, Mark, MenuIcon } from "./icons";

export function Brand() {
  return (
    <Link href="/" className="brand">
      <Mark />
      <span>Lean Lens</span>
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
            <Link href="/#examples" className="hide-phone">
              Examples
            </Link>
            <Link href="/about">How trust works</Link>
            <Link href="/" className="btn btn-primary btn-small hide-phone">
              Open a repository
            </Link>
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
        <main className="page">{children}</main>
      )}
    </>
  );
}
