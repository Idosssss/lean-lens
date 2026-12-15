import "server-only";
import { cacheLife } from "next/cache";
import { fetchedError, unwrap, type Fetched } from "./github";
import { getParsedFile, loadRepo } from "./repo";

/** Everything ⌘K can jump to in one repository at one commit. */
export interface RepoIndex {
  files: string[];
  /** [full name, kind, path, line] — compact, since big repositories have thousands. */
  decls: [string, string, string, number][];
  /** True when the repository is too large to list every declaration (only files are listed). */
  partial: boolean;
  /** True when some files could not be read this time: worth asking again later. */
  incomplete?: boolean;
}

const FULL_LIMIT = 150;

export async function repoIndex(owner: string, repo: string, sha: string, folder: string | null = null): Promise<RepoIndex> {
  return unwrap(await repoIndexCached(owner, repo, sha, folder));
}

async function repoIndexCached(owner: string, repo: string, sha: string, folder: string | null): Promise<Fetched<RepoIndex>> {
  "use cache: remote";
  try {
    return { ok: true, value: await buildIndex(owner, repo, sha, folder) };
  } catch (e) {
    // Handed back as a value: an error must not escape a cached function (see `Fetched`).
    cacheLife("seconds");
    return fetchedError(e);
  }
}

/** Runs inside repoIndexCached's cache scope, which is why it sets the cache lifetime. */
async function buildIndex(owner: string, repo: string, sha: string, folder: string | null): Promise<RepoIndex> {
  const snapshot = await loadRepo(owner, repo, sha, folder);
  const files = snapshot.tree.leanFiles.map((f) => f.path);
  if (files.length > FULL_LIMIT) {
    cacheLife("max");
    return { files, decls: [], partial: true };
  }
  let failed = false;
  const parsed = await Promise.all(files.map((p) => getParsedFile(owner, repo, sha, p).catch(() => ((failed = true), null))));
  // Files that could not be read this time are asked for again soon rather than missing for good.
  if (failed) cacheLife("minutes");
  else cacheLife("max");
  const decls: RepoIndex["decls"] = [];
  parsed.forEach((pf, i) => {
    for (const d of pf?.parsed.decls ?? []) if (d.kind !== "example") decls.push([d.fullName, d.kind, files[i], d.startLine]);
  });
  return { files, decls, partial: false, incomplete: failed || undefined };
}
