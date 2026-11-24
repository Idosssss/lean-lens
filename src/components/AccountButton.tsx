"use client";

import { SignInButton } from "./SignIn";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { authConfigured } from "@/lib/supabase/config";

type Who = { name: string; avatar: string | null } | null;

/**
 * Sign-in state in the top bar, read in the browser so that public pages stay static and fast.
 * The server re-checks the session on every action; this is display only.
 */
export function AccountButton() {
  const [who, setWho] = useState<Who | "unknown">(() => (authConfigured() ? "unknown" : null));

  useEffect(() => {
    const sb = supabaseBrowser();
    if (!sb) return;
    const read = (u: { user_metadata?: Record<string, unknown>; email?: string; is_anonymous?: boolean } | null | undefined) =>
      setWho(
        u && !u.is_anonymous
          ? {
              name: String(u.user_metadata?.full_name ?? u.user_metadata?.name ?? u.email ?? "Account"),
              avatar: typeof u.user_metadata?.avatar_url === "string" ? (u.user_metadata.avatar_url as string) : null,
            }
          : null,
      );
    sb.auth.getSession().then(({ data }) => read(data.session?.user));
    const { data } = sb.auth.onAuthStateChange((_e, session) => read(session?.user));
    return () => data.subscription.unsubscribe();
  }, []);

  if (who === "unknown") return <span className="account-slot" aria-hidden="true" />;
  if (!who)
    return (
      <SignInButton className="btn btn-secondary btn-small">Sign in</SignInButton>
    );
  const initials = who.name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <Link href="/account" className="avatar-btn" aria-label={`Your account (${who.name})`} title={who.name}>
      {who.avatar ? (
        // eslint-disable-next-line @next/next/no-img-element -- Google avatar, external and tiny
        <img src={who.avatar} alt="" width={32} height={32} referrerPolicy="no-referrer" />
      ) : (
        <span>{initials}</span>
      )}
    </Link>
  );
}
