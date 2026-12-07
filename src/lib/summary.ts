import "server-only";
import { cacheLife } from "next/cache";
import { getParsedFile, type RepoSnapshot } from "./repo";
import { nonStandardAxioms, verifiedFileFor } from "./verified";

export interface RepoSummary {
  files: number;
  /** Counted only for repositories small enough to read in full; null otherwise. */
  decls: number | null;
  sorries: number | null;
  proved: number | null;
}

const FULL_READ_LIMIT = 300;
const PROP = new Set(["theorem", "lemma"]);

/**
 * The numbers a watcher cares about at one commit. Cached per commit; repositories with more than
 * 300 Lean files are summarised by file count only, to keep a page load bounded.
 */
export async function repoSummaryAt(owner: string, repo: string, sha: string, paths: { path: string; sha: string }[], hasReport: boolean): Promise<RepoSummary> {
  "use cache: remote";
  if (paths.length > FULL_READ_LIMIT) {
    cacheLife("max");
    return { files: paths.length, decls: null, sorries: null, proved: null };
  }
  let decls = 0;
  let sorries = 0;
  let failed = false;
  const files = await Promise.all(paths.map((p) => getParsedFile(owner, repo, sha, p.path).catch(() => ((failed = true), null))));
  // A commit never changes, but a file that could not be read this time would be missing for good.
  if (failed) cacheLife("minutes");
  else cacheLife("max");
  for (const f of files) {
    if (!f) continue;
    for (const d of f.parsed.decls) {
      if (d.kind === "example") continue;
      decls++;
      if (d.flags.some((x) => x.kind === "sorry" || x.kind === "admit")) sorries++;
    }
  }
  return { files: paths.length, decls, sorries, proved: hasReport ? -1 : null };
}

export async function repoSummary(snapshot: RepoSnapshot): Promise<RepoSummary> {
  const { info, sha, tree, report } = snapshot;
  const s = await repoSummaryAt(
    info.owner,
    info.repo,
    sha,
    tree.leanFiles.map((f) => ({ path: f.path, sha: f.sha })),
    !!report,
  );
  if (s.proved === -1 && report) {
    let proved = 0;
    for (const f of tree.leanFiles) {
      const v = verifiedFileFor(report.report, f.path, f.sha);
      if (!v) continue;
      for (const d of v.decls) if (PROP.has(d.kind) && !d.sorry && nonStandardAxioms(d.axioms).length === 0) proved++;
    }
    return { ...s, proved };
  }
  return s;
}
