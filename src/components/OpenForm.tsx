"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useSyncExternalStore } from "react";
import { parseGitHubInput } from "@/lib/github-url";
import { startNavProgress } from "./NavProgress";

const RECENT_KEY = "lean-lens:recent";

export function hrefForInput(raw: string): string | null {
  const r = parseGitHubInput(raw);
  if (!r) return null;
  const qs = new URLSearchParams();
  if (r.ref) qs.set("ref", r.ref);
  if (r.path?.endsWith(".lean")) qs.set("file", r.path);
  else if (r.path) qs.set("folder", r.path);
  const q = qs.toString();
  return `/${r.owner}/${r.repo}${q ? `?${q}` : ""}`;
}

export function OpenForm({ autoFocus }: { autoFocus?: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <form
      data-no-progress
      onSubmit={(e) => {
        e.preventDefault();
        const href = hrefForInput(value);
        if (!href) {
          setError("That does not look like a GitHub repository. Try owner/repo or a github.com link.");
          return;
        }
        setError(null);
        setPending(true);
        remember(value.trim());
        startNavProgress();
        router.push(href);
      }}
    >
      <label htmlFor="repo-input" className="sr-only">
        GitHub repository or file
      </label>
      <div className="open-form">
        <input
          id="repo-input"
          className="input"
          placeholder="github.com/owner/repo"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoFocus={autoFocus}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={!!error}
          aria-describedby={error ? "repo-error" : "repo-hint"}
        />
        <button className="btn btn-primary" type="submit" disabled={pending}>
          {pending ? (
            <>
              <span className="spinner light" aria-hidden="true" /> Opening…
            </>
          ) : (
            "Open repository"
          )}
        </button>
      </div>
      {error ? (
        <p className="form-error" id="repo-error" role="alert">
          {error}
        </p>
      ) : (
        <p className="form-hint" id="repo-hint">
          Public repositories only. Lean Lens reads the files; it never builds or runs them.
        </p>
      )}
    </form>
  );
}

function remember(input: string) {
  try {
    const list: string[] = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    const next = [input, ...list.filter((x) => x !== input)].slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable: nothing to remember */
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}
function readRecent(): string {
  try {
    return localStorage.getItem(RECENT_KEY) ?? "[]";
  } catch {
    return "[]";
  }
}

export function RecentList() {
  const raw = useSyncExternalStore(subscribe, readRecent, () => "[]");
  const items = useMemo<string[]>(() => {
    try {
      const v = JSON.parse(raw);
      return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
    } catch {
      return [];
    }
  }, [raw]);
  if (items.length === 0) return null;
  return (
    <div className="recent">
      <span>Recently opened:</span>
      {items.map((it) => {
        const href = hrefForInput(it);
        if (!href) return null;
        const r = parseGitHubInput(it)!;
        return (
          <a key={it} className="chip" href={href} title={it}>
            {r.owner}/{r.repo}
          </a>
        );
      })}
    </div>
  );
}
