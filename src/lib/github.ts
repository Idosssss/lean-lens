import { cacheLife } from "next/cache";
import { githubFetch } from "./offline";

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
    const res = await githubFetch(`https://api.github.com/repos/${owner}/${repo}`, { headers: apiHeaders() });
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
    const res = await githubFetch(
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
    const res = await githubFetch(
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
    // A list still cut short (GitHub's hourly limit stopped its completion) is tried again later.
    if (tree.truncated) cacheLife("hours");
    else cacheLife("max");
    return { ok: true, value: tree };
  } catch (e) {
    const r = fetchedError(e);
    failureLife(r.ok ? "other" : r.kind);
    return r;
  }
}

type TreeEntry = { path: string; type: string; sha: string; size?: number };

async function treeListing(owner: string, repo: string, sha: string, recursive: boolean): Promise<{ truncated: boolean; tree: TreeEntry[] }> {
  const res = await githubFetch(`https://api.github.com/repos/${owner}/${repo}/git/trees/${sha}${recursive ? "?recursive=1" : ""}`, {
    headers: apiHeaders(),
  });
  if (!res.ok) throw await apiError(res, "the file list");
  return (await res.json()) as { truncated: boolean; tree: TreeEntry[] };
}

/** Requests spent completing one cut-short listing. Each is cached with the commit, so this is paid once. */
const TREE_BUDGET = 60;
/** Folders that never hold a project's own Lean files. */
const SKIP_DIRS = /^(\.lake|\.git|\.github|node_modules|\.cache|build)$/;

/**
 * GitHub cuts a recursive listing short at about 100,000 entries (openai/math has 211,642 Lean
 * files). What was cut is recovered folder by folder: a folder's own listing, then each subfolder's
 * recursive listing, splitting again where a subfolder is too large itself. Within a budget of
 * requests; past it, the entries the first listing did give are kept.
 */
async function completeTree(owner: string, repo: string, rootSha: string, partial: TreeEntry[]): Promise<{ entries: TreeEntry[]; truncated: boolean }> {
  let budget = TREE_BUDGET;
  let gaveUp = false;
  const out: TreeEntry[] = [];
  const walk = async (prefix: string, sha: string): Promise<void> => {
    if (budget-- <= 0) return void (gaveUp = true);
    const level = await treeListing(owner, repo, sha, false);
    const dirs: TreeEntry[] = [];
    for (const t of level.tree) {
      if (t.type === "blob") out.push({ ...t, path: prefix + t.path });
      else if (t.type === "tree" && !SKIP_DIRS.test(t.path)) dirs.push(t);
    }
    await Promise.all(
      dirs.map(async (d) => {
        if (budget-- <= 0) return void (gaveUp = true);
        const sub = await treeListing(owner, repo, d.sha, true);
        if (!sub.truncated) {
          for (const t of sub.tree) if (t.type === "blob") out.push({ ...t, path: `${prefix}${d.path}/${t.path}` });
        } else await walk(`${prefix}${d.path}/`, d.sha);
      }),
    );
  };
  try {
    await walk("", rootSha);
  } catch {
    // A refused request (the hourly limit) leaves the rest as the first listing gave it.
    gaveUp = true;
  }
  if (!gaveUp) return { entries: out, truncated: false };
  const have = new Set(out.map((t) => t.path));
  return { entries: [...out, ...partial.filter((t) => t.type === "blob" && !have.has(t.path))], truncated: true };
}

/**
 * One folder of a repository at a commit (openai/math/lean/Book, not all 211,642 files): a listing
 * per step of the path, then the folder's own recursive listing. Paths stay the repository's, so
 * files and links are the same as when the whole repository is open. The toolchain and Lean's
 * report still come from the repository's root.
 */
export async function getFolderTree(owner: string, repo: string, sha: string, folder: string): Promise<RepoTree> {
  return unwrap(await folderTreeCached(owner, repo, sha, folder));
}

async function folderTreeCached(owner: string, repo: string, sha: string, folder: string): Promise<Fetched<RepoTree>> {
  "use cache: remote";
  try {
    const tree = await readFolderTree(owner, repo, sha, folder);
    if (tree.truncated) cacheLife("hours");
    else cacheLife("max");
    return { ok: true, value: tree };
  } catch (e) {
    const r = fetchedError(e);
    failureLife(r.ok ? "other" : r.kind);
    return r;
  }
}

async function readFolderTree(owner: string, repo: string, sha: string, folder: string): Promise<RepoTree> {
  const root = await treeListing(owner, repo, sha, false);
  const segs = folder.split("/").filter(Boolean);
  let level = root.tree;
  let folderSha = sha;
  for (let i = 0; i < segs.length; i++) {
    const d = level.find((t) => t.type === "tree" && t.path === segs[i]);
    if (!d) throw new GitHubError(`There is no folder ${folder} in ${owner}/${repo} at commit ${sha.slice(0, 7)}.`, "not_found");
    folderSha = d.sha;
    if (i < segs.length - 1) level = (await treeListing(owner, repo, d.sha, false)).tree;
  }
  const j = await treeListing(owner, repo, folderSha, true);
  if (j.truncated) {
    const done = await completeTree(owner, repo, folderSha, j.tree);
    j.tree = done.entries;
    j.truncated = done.truncated;
  }
  const prefix = folder.replace(/^\/+|\/+$/g, "") + "/";
  const blobs = j.tree.filter((t) => t.type === "blob").map((t) => ({ ...t, path: prefix + t.path }));
  // The root's own files: lean-toolchain, and .lean-lens/report.json one folder down.
  const rootBlobs = root.tree.filter((t) => t.type === "blob");
  const lensDir = root.tree.find((t) => t.type === "tree" && t.path === ".lean-lens");
  if (lensDir) {
    const l = await treeListing(owner, repo, lensDir.sha, false).catch(() => null);
    for (const t of l?.tree ?? []) if (t.type === "blob") rootBlobs.push({ ...t, path: `.lean-lens/${t.path}` });
  }
  return finishTree(owner, repo, sha, [...blobs, ...rootBlobs], j.truncated);
}

async function readTree(owner: string, repo: string, sha: string): Promise<RepoTree> {
  const j = await treeListing(owner, repo, sha, true);
  if (j.truncated) {
    const done = await completeTree(owner, repo, sha, j.tree);
    j.tree = done.entries;
    j.truncated = done.truncated;
  }
  return finishTree(owner, repo, sha, j.tree.filter((t) => t.type === "blob"), j.truncated);
}

async function finishTree(owner: string, repo: string, sha: string, blobs: TreeEntry[], truncated: boolean): Promise<RepoTree> {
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
    truncated,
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
    const res = await githubFetch(url, { headers: { "User-Agent": "lean-lens" } });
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
