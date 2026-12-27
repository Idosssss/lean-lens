import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Shell } from "@/components/Shell";
import { KeyManager, type KeyRow } from "@/components/KeyManager";
import { AccountLists } from "@/components/AccountLists";
import { listKeys } from "@/lib/ai/credentials";
import { keyStorageConfigured } from "@/lib/crypto";
import { authConfigured } from "@/lib/supabase/config";
import { currentUser, supabaseServer } from "@/lib/supabase/server";
import { repoSummary, type RepoSummary } from "@/lib/summary";
import { loadRepo } from "@/lib/repo";

export const metadata: Metadata = { title: "Your account" };

export default function AccountPage(props: PageProps<"/account">) {
  return (
    <Shell>
      <Suspense fallback={<AccountSkeleton />}>
        <Account {...props} />
      </Suspense>
    </Shell>
  );
}

async function Account({ searchParams }: PageProps<"/account">) {
  const sp = await searchParams;
  const user = await currentUser();
  if (!user) {
    return (
      <div className="signin-panel">
        <h1 className="title">Sign in to Lean Lens</h1>
        <p className="finding">
          Save repositories and theorems with your own notes, share a theorem with a note attached, watch projects for new proofs, and turn on
          AI notes: free, or with your own key.
        </p>
        {sp.error && (
          <p className="notice" role="alert" style={{ marginTop: 16 }}>
            {sp.error === "auth-off" ? "Sign-in is not set up on this server." : "Sign-in did not complete. Please try again."}
          </p>
        )}
        {/* A full page load, not a client navigation: the route answers with a redirect to Google. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a className="btn btn-primary google-btn" href="/auth/login?next=/account" aria-disabled={!authConfigured()}>
          <GoogleG /> Continue with Google
        </a>
        <p className="form-hint">
          Only your name, email and picture are read from Google. <Link href="/privacy">What is stored</Link>
        </p>
      </div>
    );
  }

  const sb = await supabaseServer();
  const [keys, saved, watches, shares] = await Promise.all([
    listKeys(),
    sb.from("lean_lens_saved").select("id, kind, owner, repo, path, decl, note, updated_at").eq("user_id", user.id).order("updated_at", { ascending: false }),
    sb.from("lean_lens_watches").select("owner, repo, seen_sha, seen_summary, updated_at").eq("user_id", user.id).order("updated_at", { ascending: false }),
    sb.from("lean_lens_shares").select("id, owner, repo, path, decl, note, created_at").eq("user_id", user.id).order("created_at", { ascending: false }),
  ]);

  return (
    <>
      <div className="title-row page-head">
        <div className="profile">
          {user.avatar ? (
            // eslint-disable-next-line @next/next/no-img-element -- Google avatar
            <img src={user.avatar} alt="" width={56} height={56} referrerPolicy="no-referrer" className="profile-img" />
          ) : null}
          <div>
            <h1 className="title">{user.name}</h1>
            <p className="finding" style={{ marginTop: 2 }}>
              {user.email}
            </p>
          </div>
        </div>
        <form action="/auth/signout" method="post">
          <button className="btn btn-secondary" type="submit">
            Sign out
          </button>
        </form>
      </div>

      <div className="stack">
        <section className="card" aria-labelledby="keys-h">
          <div className="card-head">
            <h2 id="keys-h">AI</h2>
            <span className="note">Encrypted on the server; never shown again after you save them</span>
          </div>
          <div className="card-body">
            <p className="muted" style={{ margin: "0 0 14px", fontSize: 14 }}>
              AI adds the idea of a proof, likely misreadings, and answers to your questions. It uses your own account, never ours.
            </p>
            {sp.error === "ai" && (
              <p className="notice" role="alert" style={{ marginBottom: 14 }}>
                OpenRouter did not finish connecting. Try again, or paste a key below.
              </p>
            )}
            <KeyManager initial={keys as KeyRow[]} storageReady={keyStorageConfigured()} />
          </div>
        </section>

        <AccountLists
          saved={saved.data ?? []}
          shares={shares.data ?? []}
          watches={(watches.data ?? []).map((w) => ({
            ...w,
            seen_summary: w.seen_summary as RepoSummary,
            current: (
              <Suspense fallback={<span className="muted">Checking…</span>}>
                <WatchStatus owner={w.owner} repo={w.repo} seenSha={w.seen_sha} seen={w.seen_summary as RepoSummary} />
              </Suspense>
            ),
          }))}
        />
      </div>
    </>
  );
}

/** What changed in a watched project since the reader last marked it seen. */
async function WatchStatus({ owner, repo, seenSha, seen }: { owner: string; repo: string; seenSha: string; seen: RepoSummary }) {
  const change = await watchChange(owner, repo, seenSha, seen);
  if (change === null) return <span className="muted">Could not reach GitHub</span>;
  if (change === "same") return <span className="muted">No new commits</span>;
  return (
    <span>
      <span className="pill pill-warning">New commits</span> <span className="muted">{change.length ? change.join(" · ") : "same counts"}</span>
    </span>
  );
}

async function watchChange(owner: string, repo: string, seenSha: string, seen: RepoSummary): Promise<string[] | "same" | null> {
  try {
    const snapshot = await loadRepo(owner, repo);
    if (snapshot.sha === seenSha) return "same";
    const now = await repoSummary(snapshot);
    const parts: string[] = [];
    const delta = (a: number, b: number, word: string) => `${a - b > 0 ? "+" : ""}${a - b} ${word}`;
    if (now.sorries !== null && seen.sorries !== null && now.sorries !== seen.sorries) {
      const d = seen.sorries - now.sorries;
      parts.push(d > 0 ? `${d} fewer sorry` : `${-d} more sorry`);
    }
    if (now.proved !== null && seen.proved !== null && now.proved !== seen.proved) parts.push(delta(now.proved, seen.proved, "proved"));
    if (now.decls !== null && seen.decls !== null && now.decls !== seen.decls) parts.push(delta(now.decls, seen.decls, "declarations"));
    if (now.files !== seen.files) parts.push(delta(now.files, seen.files, "files"));
    return parts;
  } catch {
    return null;
  }
}

function AccountSkeleton() {
  return (
    <div className="page-head" aria-busy="true">
      <div className="sk lg w40" style={{ height: 34 }} />
      <div className="sk w60" />
      <div className="card" style={{ height: 320, marginTop: 24 }} />
    </div>
  );
}

function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
