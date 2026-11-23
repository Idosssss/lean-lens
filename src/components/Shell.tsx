"use client";

import { useState, type ReactNode } from "react";
import { CloseIcon, MenuIcon } from "./icons";

/** Sidebar on the page ground; on tablets and phones it folds into a 48px bar with a full-screen sheet. */
export function Shell({ sidebar, mobileTitle, children }: { sidebar: ReactNode; mobileTitle: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="shell">
      <div className="mobile-bar">
        <button className="icon-btn" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? <CloseIcon /> : <MenuIcon />}
        </button>
        <span className="mobile-title">{mobileTitle}</span>
      </div>
      <aside
        className={`sidebar${open ? " open" : ""}`}
        aria-label="Navigation"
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
  );
}
