"use client";

import { SUPABASE_KEY, SUPABASE_URL, authConfigured } from "@/lib/supabase/config";

/**
 * Anonymous usage counts for the admin panel (supabase/admin.sql). What is sent: the kind of event,
 * a path or repository, and a random id this browser keeps in localStorage so visitors can be
 * counted. No cookie, no IP address, no browser details. A signed-in visitor's account is attached
 * by the database from the session, never by this code.
 */

export type TrackKind = "view" | "explain" | "ask" | "check" | "paste" | "study" | "search";

const KEY = "lean-lens:visitor";

function visitorId(): string | null {
  try {
    let id = localStorage.getItem(KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

export function track(kind: TrackKind, target: string): void {
  // Local development shares the production database; its visits are not real usage.
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return;
  // Best effort and never in the way: the Supabase library is loaded only when the browser is idle,
  // after the page has rendered, and counting a visit is never worth an error on the page.
  const args = { p_kind: kind, p_target: target.slice(0, 300), p_visitor: visitorId() };
  const quiet = () => undefined;
  const send = () => {
    if (!authConfigured()) return;
    const viaClient = () =>
      import("@/lib/supabase/browser").then(({ supabaseBrowser }) => supabaseBrowser()?.rpc("lean_lens_track", args)).then(quiet, quiet);
    if (/(^|;\s*)sb-/.test(document.cookie)) {
      // Signed in: go through the Supabase client, so the database can attach the account.
      void viaClient();
    } else {
      // Not signed in: one plain request to the same database function, without loading the library;
      // if it is refused for any reason, fall back to the client.
      void fetch(`${SUPABASE_URL}/rest/v1/rpc/lean_lens_track`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY },
        body: JSON.stringify(args),
        keepalive: true,
      })
        .then((r) => {
          if (!r.ok) throw new Error(String(r.status));
        })
        .catch(viaClient);
    }
  };
  if ("requestIdleCallback" in window) window.requestIdleCallback(send, { timeout: 4000 });
  else setTimeout(send, 1500);
}
