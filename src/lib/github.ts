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
  "use cache: remote";
  cacheLife("hours");
  const res = await fetch(`https://api.github.com/repos/${owner}/${repo}`, { headers: apiHeaders() });
  if (!res.ok) throw await apiError(res, `${owner}/${repo}`);
  const j = await res.json();
  return {
    owner: j.owner?.login ?? owner,
    repo: j.name ?? repo,
    defaultBranch: j.default_branch,
    description: j.description ?? null,
    stars: j.stargazers_count ?? 0,
    htmlUrl: j.html_url,
  };
}

/** Branch, tag or commit → full commit SHA. Branches move, so this is cached for minutes only. */
export async function resolveCommit(owner: string, repo: string, ref: string): Promise<string> {
  "use cache: remote";
  cacheLife("minutes");
  const res = await fetch(
    `https://api.github.com/repos/${owner}/${repo}/commits/${encodeURIComponent(ref)}`,
    { headers: apiHeaders("application/vnd.github.sha") },
  );
  if (!res.ok) throw await apiError(res, `the ref “${ref}”`);
  const sha = (await res.text()).trim();
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new GitHubError(`Could not resolve “${ref}” to a commit.`, "other");
  return sha;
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
  cacheLife("max");
  try {
    const res = await fetch(
      `https://api.github.com/repos/${owner}/${repo}/commits?path=${encodeURIComponent(".lean-lens/report.json")}&sha=${sha}&per_page=1`,
      { headers: apiHeaders() },
    );
    if (!res.ok) return null;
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
  "use cache: remote";
  cacheLife("max");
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
    toolchain = (await getRawFile(owner, repo, sha, "lean-toolchain"))?.trim() || null;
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
  "use cache: remote";
  cacheLife("max");
  const url = `https://raw.githubusercontent.com/${owner}/${repo}/${sha}/${path
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;
  const res = await fetch(url, { headers: { "User-Agent": "lean-lens" } });
  if (res.status === 404) return null;
  if (!res.ok) throw new GitHubError(`Could not read ${path} (${res.status}).`, "other");
  const text = await res.text();
  if (text.length > MAX_FILE_BYTES) throw new GitHubError(`${path} is over 1.5 MB; Lean Lens skips files that large.`, "too_large");
  return text;
}

export function githubBlobUrl(owner: string, repo: string, sha: string, path: string, line?: number): string {
  return `https://github.com/${owner}/${repo}/blob/${sha}/${path}${line ? `#L${line}` : ""}`;
}
