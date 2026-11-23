import { cacheLife } from "next/cache";
import { getRawFile, type RepoTree } from "./github";
import leanProjectReport from "@/data/verified/idosssss__lean_project.json";

/**
 * Verified mode: facts that come from Lean itself, not from reading text.
 *
 * A report is written by `export/LeanLensExport.lean`, run inside the repository after
 * `lake build`. It records, for every declaration, the axioms its proof depends on
 * (`#print axioms`), and, for every file, the git blob SHA of the source it was built from.
 * A report applies to a file only when that SHA matches the file being viewed, so a stale
 * report can never vouch for code it did not check.
 */

export interface VerifiedDecl {
  name: string;
  kind: string;
  line: number;
  type: string;
  axioms: string[];
  sorry: boolean;
}

export interface VerifiedFile {
  path: string;
  module: string;
  blobSha: string;
  decls: VerifiedDecl[];
}

export interface VerifiedReport {
  tool: "lean-lens-export";
  version: 1;
  leanVersion: string;
  commit: string;
  dirty: boolean;
  generatedAt: string;
  root: string;
  files: VerifiedFile[];
}

export const STANDARD_AXIOMS = ["propext", "Classical.choice", "Quot.sound"];

/** Reports bundled with the site for the demo repositories, keyed by lower-case `owner/repo`. */
const BUNDLED: Record<string, VerifiedReport> = {
  "idosssss/lean_project": leanProjectReport as VerifiedReport,
};

export type ReportSource = "repository" | "bundled";

export async function getVerifiedReport(
  owner: string,
  repo: string,
  sha: string,
  tree: RepoTree,
): Promise<{ report: VerifiedReport; source: ReportSource } | null> {
  if (tree.report) {
    const r = await readRepoReport(owner, repo, sha);
    if (r) return { report: r, source: "repository" };
  }
  const bundled = BUNDLED[`${owner}/${repo}`.toLowerCase()];
  return bundled ? { report: bundled, source: "bundled" } : null;
}

async function readRepoReport(owner: string, repo: string, sha: string): Promise<VerifiedReport | null> {
  "use cache: remote";
  cacheLife("max");
  const text = await getRawFile(owner, repo, sha, ".lean-lens/report.json");
  if (!text) return null;
  try {
    const j = JSON.parse(text);
    return j?.tool === "lean-lens-export" && Array.isArray(j.files) ? (j as VerifiedReport) : null;
  } catch {
    return null;
  }
}

/** The report's entry for a file, only if it was built from exactly these bytes. */
export function verifiedFileFor(report: VerifiedReport | null | undefined, path: string, blobSha: string): VerifiedFile | null {
  const f = report?.files.find((x) => x.path === path);
  return f && f.blobSha === blobSha ? f : null;
}

export function nonStandardAxioms(axioms: string[]): string[] {
  return axioms.filter((a) => !STANDARD_AXIOMS.includes(a));
}
