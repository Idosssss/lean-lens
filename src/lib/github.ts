import { cacheLife } from "next/cache";

/**
 * Read-only access to public GitHub repositories.
 *
 * Lean Lens never runs a repository's code. It only reads text:
 * one API call resolves a branch to a commit, one lists the tree at that commit,
 * and every file is then read from raw.githubusercontent.com, which is pinned to the
 * commit and so can be cached for as long as we like.
 */

export { parseGitHubInput, isValidName, type RepoRef } from "./github-url";

export type GitHubErrorKind = "not_found" | "rate_limited" | "too_large" | "other";

/** Like ExplainError, the kind travels in the message so it survives the cache boundary. */
export class GitHubError extends Error {
  constructor(
    message: string,
    public readonly kind: GitHubErrorKind,
  ) {
    super(`GH:${kind}:${message}`);
  }
}

/**
 * What a cached GitHub call hands back. Cached functions never throw: in a production build an
 * error escaping a "use cache" scope fails the page's Suspense boundary even when the caller
 * catches it (a missing repository showed "Something went wrong" instead of "Repository not
 * found"). So the failure is returned as a value, and thrown again outside the cache.
 */
export type Fetched<T> = { ok: true; value: T } | { ok: false; kind: GitHubErrorKind; message: string };

export function fetchedError(e: unknown): Fetched<never> {
  const gh = githubErrorOf(e);
  if (gh) return { ok: false, ...gh };
  return { ok: false, kind: "other", message: e instanceof Error ? e.message : String(e) };
}

export function unwrap<T>(r: Fetched<T>): T {
  if (r.ok) return r.value;
  throw new GitHubError(r.message, r.kind);
}

/** One cache lifetime per call: a failure is retried soon, a missing repository a little later. */
function failureLife(kind: GitHubErrorKind): void {
  if (kind === "not_found" || kind === "too_large") cacheLife("minutes");
  else cacheLife("seconds");
}

export function githubErrorOf(e: unknown): { kind: GitHubErrorKind; message: string } | null {
  const m = e instanceof Error ? /^GH:(not_found|rate_limited|too_large|other):([\s\S]*)$/.exec(e.message) : null;
  return m ? { kind: m[1] as GitHubErrorKind, message: m[2] } : null;
}

function apiHeaders(accept = "application/vnd.github+json"): HeadersInit {
  const headers: Record<string, string> = {
    Accept: accept,
    "User-Agent": "lean-lens",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  // Optional: a token with no scopes raises the limit from 60 to 5,000 requests an hour.
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return headers;
}

async function apiError(res: Response, what: string): Promise<GitHubError> {
  if (res.status === 404) return new GitHubError(`${what} was not found, or it is private.`, "not_found");
  const remaining = res.headers.get("x-ratelimit-remaining");
  if (res.status === 429 || (res.status === 403 && remaining === "0")) {
    const reset = Number(res.headers.get("x-ratelimit-reset"));
    const minutes = reset ? Math.max(1, Math.ceil((reset * 1000 - Date.now()) / 60000)) : null;
    return new GitHubError(
      `GitHub's limit for anonymous requests is used up${minutes ? `; it resets in about ${minutes} min` : ""}.`,
      "rate_limited",
    );
  }
  return new GitHubError(`GitHub answered ${res.status} while loading ${what}.`, "other");
}

export interface RepoInfo {
  owner: string;
  repo: string;
  defaultBranch: string;
  description: string | null;
  stars: number;
  htmlUrl: string;
}

export async function getRepoInfo(owner: string, repo: string): Promise<RepoInfo> {
  return unwrap(await repoInfoCached(owner, repo));
}

async function repoInfoCached(owner: string, repo: string): Promise<Fetched<RepoInfo>> {
  "use cache: remote";
  try {
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}`, { headers: apiHeaders() });
    if (!res.ok) throw await apiError(res, `${owner}/${repo}`);
    const j = await res.json();
    cacheLife("hours");
    return {
      ok: true,
      value: {
        owner: j.owner?.login ?? owner,
        repo: j.name ?? repo,
        defaultBranch: j.default_branch,
        description: j.description ?? null,
        stars: j.stargazers_count ?? 0,
        htmlUrl: j.html_url,
      },
    };
  } catch (e) {
    const r = fetchedError(e);
    failureLife(r.ok ? "other" : r.kind);
    return r;
  }
}

/** Branch, tag or commit → full commit SHA. Branches move, so this is cached for minutes only. */
export async function resolveCommit(owner: string, repo: string, ref: string): Promise<string> {
  return unwrap(await commitCached(owner, repo, ref));
}

async function commitCached(owner: string, repo: string, ref: string): Promise<Fetched<string>> {
  "use cache: remote";
  try {
    const res = await fetch(
      `https://api.github.com/repos/${owner}/${repo}/commits/${encodeURIComponent(ref)}`,
      { headers: apiHeaders("application/vnd.github.sha") },
    );
    // GitHub answers 422 (or 404) for a name that is not a branch, tag or commit.
    if (res.status === 422 || res.status === 404) throw new GitHubError(`There is no branch, tag or commit called “${ref}” in ${owner}/${repo}.`, "not_found");
    if (!res.ok) throw await apiError(res, `the ref “${ref}”`);
    const sha = (await res.text()).trim();
    if (!/^[0-9a-f]{40}$/.test(sha)) throw new GitHubError(`Could not resolve “${ref}” to a commit.`, "other");
    cacheLife("minutes");
    return { ok: true, value: sha };
  } catch (e) {
    const r = fetchedError(e);
    failureLife(r.ok ? "other" : r.kind);
    return r;
  }
}

export interface ReportCommit {
  /** Who committed the report last, as GitHub shows it. */
  name: string;
  login: string | null;
  /** True when a GitHub Actions workflow committed it: built by CI, not edited by hand. */
  bot: boolean;
  date: string;
  url: string;
}

/**
 * The last commit (at or before `sha`) that touched `.lean-lens/report.json`. A report committed by
 * GitHub Actions was produced by the workflow from that commit's code; one committed by a person
 * may have been built anywhere, or edited. A commit never changes, so this is cached for good.
 */
export async function getReportCommit(owner: string, repo: string, sha: string): Promise<ReportCommit | null> {
  "use cache: remote";
  try {
    const res = await fetch(
      `https://api.github.com/repos/${owner}/${repo}/commits?path=${encodeURIComponent(".lean-lens/report.json")}&sha=${sha}&per_page=1`,
      { headers: apiHeaders() },
    );
    if (!res.ok) {
      // Rate limited or GitHub unwell: not an answer about this commit, so asked again soon.
      cacheLife("minutes");
      return null;
    }
    cacheLife("max");
    const [c] = (await res.json()) as {
      html_url: string;
      author: { login: string; type: string } | null;
      commit: { author: { name: string; date: string } };
    }[];
    if (!c) return null;
    const login = c.author?.login ?? null;
    return {
      name: c.commit.author.name,
      login,
      bot: login === "github-actions[bot]" || c.commit.author.name === "github-actions[bot]",
      date: c.commit.author.date,
      url: c.html_url,
    };
  } catch {
    cacheLife("minutes");
    return null;
  }
}

export interface TreeFile {
  path: string;
  /** Git blob SHA: identical bytes have identical SHAs, at any commit. */
  sha: string;
  size: number;
}

export interface RepoTree {
  leanFiles: TreeFile[];
  /** `.lean-lens/report.json`, written by the export script, if the repository ships one. */
  report: TreeFile | null;
  toolchain: string | null;
  truncated: boolean;
}

/** The whole tree at a commit. A commit never changes, so this is cached for good. */
export async function getTree(owner: string, repo: string, sha: string): Promise<RepoTree> {
  return unwrap(await treeCached(owner, repo, sha));
}

async function treeCached(owner: string, repo: string, sha: string): Promise<Fetched<RepoTree>> {
  "use cache: remote";
  try {
    const tree = await readTree(owner, repo, sha);
    cacheLife("max");
    return { ok: true, value: tree };
  } catch (e) {
    const r = fetchedError(e);
    failureLife(r.ok ? "other" : r.kind);
    return r;
  }
}

async function readTree(owner: string, repo: string, sha: string): Promise<RepoTree> {
  const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/trees/${sha}?recursive=1`, {
    headers: apiHeaders(),
  });
  if (!res.ok) throw await apiError(res, "the file list");
  const j = (await res.json()) as {
    truncated: boolean;
    tree: { path: string; type: string; sha: string; size?: number }[];
  };
  const blobs = j.tree.filter((t) => t.type === "blob");
  const leanFiles = blobs
    .filter((t) => t.path.endsWith(".lean") && !t.path.startsWith(".lake/"))
    .map((t) => ({ path: t.path, sha: t.sha, size: t.size ?? 0 }))
    .sort((a, b) => a.path.localeCompare(b.path));
  const report = blobs.find((t) => t.path === ".lean-lens/report.json");
  let toolchain: string | null = null;
  if (blobs.some((t) => t.path === "lean-toolchain")) {
    const r = await rawFileCached(owner, repo, sha, "lean-toolchain");
    toolchain = (r.ok ? r.value?.trim() : null) || null;
  }
  return {
    leanFiles,
    report: report ? { path: report.path, sha: report.sha, size: report.size ?? 0 } : null,
    toolchain,
    truncated: j.truncated,
  };
}

const MAX_FILE_BYTES = 1_500_000;

/** File text at a commit, from the raw host (no API quota). Cached for good. */
export async function getRawFile(owner: string, repo: string, sha: string, path: string): Promise<string | null> {
  return unwrap(await rawFileCached(owner, repo, sha, path));
}

/** The same, as a value: for other cached functions, which must not throw (see `Fetched`). */
export async function rawFileCached(owner: string, repo: string, sha: string, path: string): Promise<Fetched<string | null>> {
  "use cache: remote";
  const url = `https://raw.githubusercontent.com/${owner}/${repo}/${sha}/${path
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;
  try {
    const res = await fetch(url, { headers: { "User-Agent": "lean-lens" } });
    if (res.status === 404) {
      cacheLife("max"); // absent at this commit, for good
      return { ok: true, value: null };
    }
    if (!res.ok) throw new GitHubError(`Could not read ${path} (${res.status}).`, "other");
    const text = await res.text();
    if (text.length > MAX_FILE_BYTES) {
      cacheLife("max");
      return { ok: false, kind: "too_large", message: `${path} is over 1.5 MB; Lean Lens skips files that large.` };
    }
    cacheLife("max");
    return { ok: true, value: text };
  } catch (e) {
    const r = fetchedError(e);
    failureLife(r.ok ? "other" : r.kind);
    return r;
  }
}

export function githubBlobUrl(owner: string, repo: string, sha: string, path: string, line?: number): string {
  return `https://github.com/${owner}/${repo}/blob/${sha}/${path}${line ? `#L${line}` : ""}`;
}
