import "server-only";
import { authConfigured } from "@/lib/supabase/config";
import { supabaseServer } from "@/lib/supabase/server";

/** What lean_lens_admin_overview returns (supabase/admin.sql). */
export interface AdminOverview {
  days: number;
  users: number;
  newUsers: number;
  activeUsers: number;
  views: number;
  visitors: number;
  actions: Partial<Record<"explain" | "ask" | "check" | "paste" | "study" | "search", number>>;
  daily: { day: string; views: number; visitors: number }[];
  repos: { repo: string; views: number; visitors: number }[];
  theorems: { repo: string; decl: string | null; views: number }[];
  pages: { page: string; views: number }[];
  people: {
    email: string | null;
    name: string | null;
    firstSeen: string;
    lastSeen: string;
    signIns: number;
    views: number;
    saved: number;
    hasKey: boolean;
    admin: boolean;
  }[];
  recent: { at: string; kind: string; target: string | null; who: string | null }[];
  library: {
    publicExplanations: number;
    savedExplanations: number;
    saved: number;
    shares: number;
    watches: number;
    keys: number;
    studyResponses: number;
  };
  translator: { statements: number; complete: number } | null;
}

/** Whether the signed-in visitor is on lean_lens_admins. Checked by the database, never by the browser. */
export async function isAdmin(): Promise<boolean> {
  if (!authConfigured()) return false;
  const sb = await supabaseServer();
  const { data, error } = await sb.rpc("lean_lens_is_admin");
  return !error && data === true;
}

/** The admin panel's numbers, or null for anyone who is not an admin. */
export async function adminOverview(days: number): Promise<AdminOverview | null> {
  if (!authConfigured()) return null;
  const sb = await supabaseServer();
  const { data, error } = await sb.rpc("lean_lens_admin_overview", { p_days: days });
  if (error || !data) return null;
  return data as AdminOverview;
}
