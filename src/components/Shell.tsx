"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { AccountButton } from "./AccountButton";
import { CommandPalette, type PaletteRepo } from "./CommandPalette";
import { ShortcutsButton, ShortcutsHelp } from "./ShortcutsHelp";
import { CloseIcon, Mark, MenuIcon, SidebarIcon } from "./icons";

/** The pages a visitor looks for first; on narrow screens they move into the menu. */
const LINKS = [
  { href: "/search", label: "Find a lemma" },
  { href: "/study", label: "Audit challenge" },
  { href: "/report", label: "Get Lean's report" },
  { href: "/about", label: "How trust works" },
];

/**
 * Reports the current path to the header. It lives in its own Suspense boundary: the path is only
 * known at request time, and reading it in Shell itself would stop pages from being prerendered.
 */
function PathSync({ onPath }: { onPath: (path: string) => void }) {
  const path = usePathname();
  useEffect(() => onPath(path), [path, onPath]);
  return null;
}

export function Brand() {
  return (
    <Link href="/" className="brand" aria-label="Lean Lens, home">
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
export function Shell({ sidebar, children, repo, focus }: { sidebar?: ReactNode; children: ReactNode; repo?: PaletteRepo; focus?: string }) {
  const [open, setOpen] = useState(false);
  const [pathname, setPathname] = useState<string | null>(null);
  const more = useRef<HTMLDetailsElement>(null);
  const here = (href: string) => (pathname === href ? ("page" as const) : undefined);

  // The page menu closes like a real menu: on Escape, on a click outside it, and when the page changes.
  useEffect(() => {
    const close = () => more.current?.removeAttribute("open");
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && more.current?.open) {
        close();
        more.current.querySelector("summary")?.focus();
      }
    };
    const onDown = (e: PointerEvent) => {
      if (more.current?.open && !more.current.contains(e.target as Node)) close();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, []);
  useEffect(() => {
    more.current?.removeAttribute("open");
  }, [pathname]);

  // A focused page (the study) keeps only the brand: no links, search or footer to wander off to mid-task.
  if (focus)
    return (
      <>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <header className="topbar topbar-focus">
          <div className="topbar-inner">
            <Brand />
            <span className="topbar-focus-label">{focus}</span>
          </div>
        </header>
        <main className="page" id="main">
          {children}
        </main>
      </>
    );

  return (
    <>
      <Suspense fallback={null}>
        <PathSync onPath={setPathname} />
      </Suspense>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <div className={`topbar-inner${sidebar ? " wide" : ""}`}>
          {sidebar && (
            <button
              className="icon-btn menu-btn"
              aria-label={open ? "Close files" : "Show files"}
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
            >
              {open ? <CloseIcon /> : <SidebarIcon />}
            </button>
          )}
          <Brand />
          <button type="button" className="search-trigger" onClick={() => window.dispatchEvent(new Event("lean-lens:palette"))} aria-label="Search (⌘K)">
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <circle cx="7" cy="7" r="4.6" stroke="currentColor" strokeWidth="1.6" />
              <path d="M10.4 10.4 14 14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
            <span className="hide-phone">{repo ? "Jump to a file or theorem" : "Search examples and pages"}</span>
            <kbd className="hide-phone">⌘K</kbd>
          </button>
          <nav className="top-links" aria-label="Site">
            {LINKS.map((l, i) => (
              <Link key={l.href} href={l.href} aria-current={here(l.href)} className={i === LINKS.length - 1 ? "top-link-wide top-link-xl" : "top-link-wide"}>
                {l.label}
              </Link>
            ))}
            <Link href="/" className="btn btn-primary btn-small hide-phone">
              Open a repository
            </Link>
            <details className="top-more" ref={more}>
              <summary aria-label="More pages">
                <MenuIcon />
              </summary>
              <div className="top-more-menu" onClick={(e) => (e.currentTarget.parentElement as HTMLDetailsElement).removeAttribute("open")}>
                {LINKS.map((l) => (
                  <Link key={l.href} href={l.href} aria-current={here(l.href)}>
                    {l.label}
                  </Link>
                ))}
                <Link href="/paste" aria-current={here("/paste")}>
                  Paste Lean code
                </Link>
                <Link href="/">Open a repository</Link>
              </div>
            </details>
            <AccountButton />
          </nav>
        </div>
      </header>
      <CommandPalette repo={repo} />
      <ShortcutsHelp />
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
          <main className="canvas" id="main">
            <div className="content">{children}</div>
          </main>
        </div>
      ) : (
        <>
          <main className="page" id="main">{children}</main>
          <footer className="site-foot">
            <span className="foot-brand">
              <Mark size={20} />
              Lean Lens reads public Lean repositories; it never runs them.
            </span>
            <nav aria-label="Footer">
              <Link href="/about">How trust works</Link>
              <Link href="/report">Get Lean&apos;s report</Link>
              <Link href="/paste">Paste Lean code</Link>
              <Link href="/study">The audit challenge</Link>
              <Link href="/translator">Translator coverage</Link>
              <Link href="/accuracy">Text versus Lean</Link>
              <Link href="/privacy">What is stored</Link>
              <a href="https://github.com/Idosssss/lean-lens" target="_blank" rel="noreferrer">
                Source
              </a>
              <ShortcutsButton className="foot-link-btn">Keyboard shortcuts</ShortcutsButton>
            </nav>
          </footer>
        </>
      )}
    </>
  );
}
