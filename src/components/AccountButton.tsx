"use client";

import { SignInButton } from "./SignIn";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { authConfigured } from "@/lib/supabase/config";

type Who = { name: string; avatar: string | null; admin: boolean } | null;

/**
 * Sign-in state in the top bar, read in the browser so that public pages stay static and fast.
 * The server re-checks the session on every action, and /admin re-checks the admin list itself;
 * this is display only.
 */
const noSubscribe = () => () => {};
/** Supabase keeps its session in cookies named `sb-…`; without one there is nobody signed in. */
const hasSessionCookie = () => /(^|;\s*)sb-/.test(document.cookie);

export function AccountButton() {
  const [who, setWho] = useState<Who | "unknown">(() => (authConfigured() ? "unknown" : null));
  // Visitors who are not signed in (most of them) never load the Supabase library at all.
  const signedInMaybe = useSyncExternalStore(noSubscribe, hasSessionCookie, () => true);

  useEffect(() => {
    if (!signedInMaybe || !authConfigured()) return;
    let alive = true;
    let unsubscribe = () => {};
    // Loaded after the page, so its ~250 KB never delay the first paint.
    void import("@/lib/supabase/browser").then(({ supabaseBrowser }) => {
      const sb = supabaseBrowser();
      if (!sb || !alive) return;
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
      unsubscribe = () => data.subscription.unsubscribe();
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [signedInMaybe]);

  if (who === "unknown" && !signedInMaybe) return <SignInButton className="btn btn-secondary btn-small">Sign in</SignInButton>;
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
          <path d="M8 1.6 2.9 3.5v3.9c0 3.1 2.1 5.5 5.1 6.9 3-1.4 5.1-3.8 5.1-6.9V3.5L8 1.6Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
          <path d="m5.8 8 1.6 1.6 2.9-3.1" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="account-split-label">Admin</span>
      </Link>
      <Link href="/account" className="account-split-avatar" aria-label={`Your account (${who.name})`} title={who.name}>
        {avatar}
      </Link>
    </span>
  );
}
