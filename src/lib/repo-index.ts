import "server-only";
import { cacheLife } from "next/cache";
import { getParsedFile, loadRepo } from "./repo";

/** Everything ⌘K can jump to in one repository at one commit. */
export interface RepoIndex {
  files: string[];
  /** [full name, kind, path, line] — compact, since big repositories have thousands. */
  decls: [string, string, string, number][];
  /** True when the repository is too large to list every declaration (only files are listed). */
  partial: boolean;
}

const FULL_LIMIT = 150;

export async function repoIndex(owner: string, repo: string, sha: string): Promise<RepoIndex> {
  "use cache: remote";
  cacheLife("max");
  const snapshot = await loadRepo(owner, repo, sha);
  const files = snapshot.tree.leanFiles.map((f) => f.path);
  if (files.length > FULL_LIMIT) return { files, decls: [], partial: true };
  const parsed = await Promise.all(files.map((p) => getParsedFile(owner, repo, sha, p).catch(() => null)));
  const decls: RepoIndex["decls"] = [];
  parsed.forEach((pf, i) => {
    for (const d of pf?.parsed.decls ?? []) if (d.kind !== "example") decls.push([d.fullName, d.kind, files[i], d.startLine]);
  });
  return { files, decls, partial: false };
}
