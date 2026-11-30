"use client";

import { SignInButton } from "./SignIn";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { authConfigured } from "@/lib/supabase/config";

type Who = { name: string; avatar: string | null; admin: boolean } | null;

/**
 * Sign-in state in the top bar, read in the browser so that public pages stay static and fast.
 * The server re-checks the session on every action, and /admin re-checks the admin list itself;
 * this is display only.
 */
export function AccountButton() {
  const [who, setWho] = useState<Who | "unknown">(() => (authConfigured() ? "unknown" : null));

  useEffect(() => {
    const sb = supabaseBrowser();
    if (!sb) return;
    let alive = true;
    const read = async (u: { user_metadata?: Record<string, unknown>; email?: string; is_anonymous?: boolean } | null | undefined) => {
      if (!u || u.is_anonymous) {
        if (alive) setWho(null);
        return;
      }
      const base = {
        name: String(u.user_metadata?.full_name ?? u.user_metadata?.name ?? u.email ?? "Account"),
        avatar: typeof u.user_metadata?.avatar_url === "string" ? (u.user_metadata.avatar_url as string) : null,
      };
      if (alive) setWho({ ...base, admin: false });
      const { data } = await sb.rpc("lean_lens_is_admin");
      if (alive && data === true) setWho({ ...base, admin: true });
    };
    sb.auth.getSession().then(({ data }) => read(data.session?.user));
    const { data } = sb.auth.onAuthStateChange((_e, session) => void read(session?.user));
    return () => {
      alive = false;
      data.subscription.unsubscribe();
    };
  }, []);

  if (who === "unknown") return <span className="account-slot" aria-hidden="true" />;
  if (!who) return <SignInButton className="btn btn-secondary btn-small">Sign in</SignInButton>;
  const initials = who.name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const avatar = who.avatar ? (
    // eslint-disable-next-line @next/next/no-img-element -- Google avatar, external and tiny
    <img src={who.avatar} alt="" width={32} height={32} referrerPolicy="no-referrer" />
  ) : (
    <span>{initials}</span>
  );
  if (!who.admin)
    return (
      <Link href="/account" className="avatar-btn" aria-label={`Your account (${who.name})`} title={who.name}>
        {avatar}
      </Link>
    );
  // Admins get one joined control: the panel on the left, their account on the right.
  return (
    <span className="account-split">
      <Link href="/admin" className="account-split-admin" title="Open the admin panel">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="1.75" y="1.75" width="5.5" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
          <rect x="8.75" y="1.75" width="5.5" height="4" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
          <rect x="8.75" y="7.25" width="5.5" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
          <rect x="1.75" y="10.25" width="5.5" height="4" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
        </svg>
        <span className="account-split-label">Admin</span>
      </Link>
      <Link href="/account" className="account-split-avatar" aria-label={`Your account (${who.name})`} title={who.name}>
        {avatar}
      </Link>
    </span>
  );
}
