"use client";

import type { ReactNode } from "react";

/**
 * Starts Google sign-in with a full page load (the route answers with a redirect to Google, which a
 * client-side navigation cannot follow) and comes back to `next`, or to the current page.
 */
export function SignInButton({ className, children, next }: { className?: string; children: ReactNode; next?: string }) {
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        const url = new URL("/auth/login", location.origin);
        url.searchParams.set("next", next ?? location.pathname + location.search);
        location.assign(url.href); // absolute: a full page load, by design
      }}
    >
      {children}
    </button>
  );
}
