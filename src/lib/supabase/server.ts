import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { SUPABASE_KEY, SUPABASE_URL, authConfigured } from "./config";

/** A Supabase client acting as the signed-in visitor (row-level security applies). */
export async function supabaseServer() {
  const store = await cookies();
  return createServerClient(SUPABASE_URL, SUPABASE_KEY, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Called from a Server Component, where cookies are read-only. The proxy refreshes them.
        }
      },
    },
  });
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  avatar: string | null;
}

/** The verified current user, or null. Reads cookies, so callers must sit behind Suspense or in a route. */
export async function currentUser(): Promise<SessionUser | null> {
  if (!authConfigured()) return null;
  const sb = await supabaseServer();
  // A malformed or stale session cookie means signed out, never a failed page.
  const u = await sb.auth.getUser().then((r) => r.data.user, () => null);
  if (!u || u.is_anonymous) return null;
  const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
  return {
    id: u.id,
    email: u.email ?? "",
    name: String(meta.full_name ?? meta.name ?? u.email ?? "Signed in"),
    avatar: typeof meta.avatar_url === "string" ? meta.avatar_url : null,
  };
}
