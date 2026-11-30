"use client";

import { supabaseBrowser } from "@/lib/supabase/browser";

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
  const sb = supabaseBrowser();
  if (!sb) return;
  // Best effort: counting a visit is never worth an error on the page.
  void sb.rpc("lean_lens_track", { p_kind: kind, p_target: target.slice(0, 300), p_visitor: visitorId() }).then(
    () => undefined,
    () => undefined,
  );
}
