"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/** Start the top bar from code that navigates with router.push (forms that validate first). */
export function startNavProgress() {
  window.dispatchEvent(new Event("lean-lens:navigate"));
}

/**
 * A thin bar across the top while the next page loads, as on GitHub. It starts on a click on an
 * internal link or a GET form, and finishes when the address changes.
 */
export function NavProgress() {
  const pathname = usePathname();
  const search = useSearchParams();
  const here = `${pathname}?${search.toString()}`;
  const hereRef = useRef(here);
  const [run, setRun] = useState<{ from: string; id: number } | null>(null);

  useEffect(() => {
    hereRef.current = here;
  }, [here]);

  useEffect(() => {
    const start = () => setRun({ from: hereRef.current, id: Date.now() });
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || !a.href || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return; // same page or a #hash
      if (url.pathname.startsWith("/auth/")) return; // sign-in leaves the site
      start();
    };
    const onSubmit = (e: SubmitEvent) => {
      const f = e.target as HTMLFormElement;
      if (f.dataset.noProgress !== undefined || (f.method || "get").toLowerCase() !== "get") return;
      start();
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    window.addEventListener("lean-lens:navigate", start);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
      window.removeEventListener("lean-lens:navigate", start);
    };
  }, []);

  // Give up quietly if no navigation happens (a link that only scrolled, a cancelled load).
  useEffect(() => {
    if (!run) return;
    const id = setTimeout(() => setRun((r) => (r && r.id === run.id ? null : r)), 15000);
    return () => clearTimeout(id);
  }, [run]);

  if (!run) return null;
  const done = run.from !== here;
  return (
    <div className={`nav-progress${done ? " done" : ""}`} key={run.id} aria-hidden="true">
      <i />
    </div>
  );
}
