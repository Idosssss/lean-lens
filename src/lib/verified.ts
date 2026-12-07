import { cacheLife } from "next/cache";
import { rawFileCached, type RepoTree } from "./github";
import leanProjectReport from "@/data/verified/idosssss__lean_project.json";
import mathlibReport from "@/data/verified/leanprover-community__mathlib4.json";
import cslibReport from "@/data/verified/leanprover__cslib.json";
import pfrReport from "@/data/verified/teorth__pfr.json";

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
  /** Version 2: `sorry` is written in this declaration itself. */
  sorryHere?: boolean;
  /** Version 2: declarations of the project this one refers to (the exact dependency graph). */
  uses?: string[];
  /** Version 2: instance arguments, as Lean prints them. */
  instances?: string[];
  /** Version 2: universe parameters. */
  universes?: string[];
  /** Declarations of the project its statement (not its proof) refers to. */
  statementUses?: string[];
  /** For a theorem with a complete proof: the hypotheses the proof never uses (`[type]` if anonymous). */
  unusedHypotheses?: string[];
  /**
   * For a theorem: the tactic with which Lean derived `False` from its hypotheses (the kernel
   * checked the proof), so the theorem is vacuous; null when the bounded tactics found nothing.
   */
  contradiction?: string | null;
  /** For a predicate: Lean proved it holds for every input, or for none (kernel-checked). */
  triviality?: { verdict: "always" | "never"; tactic: string } | null;
}

export interface VerifiedFile {
  path: string;
  module: string;
  blobSha: string;
  decls: VerifiedDecl[];
}

export interface VerifiedReport {
  tool: "lean-lens-export";
  version: 1 | 2;
  leanVersion: string;
  commit: string;
  dirty: boolean;
  generatedAt: string;
  root: string;
  files: VerifiedFile[];
}

export const STANDARD_AXIOMS = ["propext", "Classical.choice", "Quot.sound"];

/**
 * Axioms that mean compiled code was trusted (native_decide): `Lean.ofReduceBool` and
 * `Lean.trustCompiler` in older Lean; from Lean 4.2x, one axiom per use, named
 * `<theorem>._native.native_decide.ax_…`.
 */
export function isCompilerAxiom(name: string): boolean {
  return name === "Lean.ofReduceBool" || name === "Lean.trustCompiler" || /\._native\.native_decide\./.test(name);
}

/**
 * Reports bundled with the site for the demo repositories, keyed by lower-case `owner/repo`. All but
 * lean_project's are written by the "Bundled Lean reports" workflow (lean/bundled-reports.json) at
 * the commits the home page pins; the per-file hash check keeps each off every other file.
 */
const BUNDLED: Record<string, VerifiedReport> = {
  "idosssss/lean_project": leanProjectReport as VerifiedReport,
  "leanprover-community/mathlib4": mathlibReport as VerifiedReport,
  "leanprover/cslib": cslibReport as VerifiedReport,
  "teorth/pfr": pfrReport as VerifiedReport,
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
  const r = await rawFileCached(owner, repo, sha, ".lean-lens/report.json");
  // Never thrown from a cached function (see `Fetched` in github.ts); a failed read is retried soon.
  if (!r.ok && r.kind !== "too_large") {
    cacheLife("seconds");
    return null;
  }
  cacheLife("max");
  const text = r.ok ? r.value : null;
  if (!text) return null;
  try {
    const j = JSON.parse(text);
    return j?.tool === "lean-lens-export" && Array.isArray(j.files) ? (j as VerifiedReport) : null;
  } catch {
    return null;
  }
}

/**
 * Lean's entry for a declaration in another file of the repository, only if that file is exactly
 * the one Lean checked (same blob SHA in the tree being shown).
 */
export function verifiedDeclAt(
  report: VerifiedReport | null | undefined,
  tree: RepoTree,
  path: string,
  name: string,
): VerifiedDecl | null {
  const blob = tree.leanFiles.find((f) => f.path === path)?.sha;
  if (!blob) return null;
  return verifiedFileFor(report, path, blob)?.decls.find((d) => d.name === name) ?? null;
}

/** Lean's entry for a declaration of the repository, found by name, under the same rule. */
export function verifiedDeclByName(
  report: VerifiedReport | null | undefined,
  tree: RepoTree,
  name: string,
): { decl: VerifiedDecl; path: string } | null {
  const file = report?.files.find((f) => f.decls.some((d) => d.name === name));
  if (!file) return null;
  const decl = verifiedDeclAt(report, tree, file.path, name);
  return decl ? { decl, path: file.path } : null;
}

/** The report's entry for a file, only if it was built from exactly these bytes. */
export function verifiedFileFor(report: VerifiedReport | null | undefined, path: string, blobSha: string): VerifiedFile | null {
  const f = report?.files.find((x) => x.path === path);
  return f && f.blobSha === blobSha ? f : null;
}

export function nonStandardAxioms(axioms: string[]): string[] {
  return axioms.filter((a) => !STANDARD_AXIOMS.includes(a));
}

export interface SorryStep {
  name: string;
  path: string;
  line: number;
  /** True for the last step: the declaration where `sorry` is written. */
  here: boolean;
}

/**
 * The exact path from a declaration to a `sorry` under it, from a version-2 report: the shortest
 * chain through `uses` that ends at a declaration with `sorry` written in it. Null when the report
 * has no graph, or the declaration does not depend on `sorry`.
 */
export function sorryPath(report: VerifiedReport | null | undefined, start: string, opts: { skipSelf?: boolean } = {}): SorryStep[] | null {
  if (!report || report.version < 2) return null;
  const byName = new Map<string, { d: VerifiedDecl; path: string }>();
  for (const f of report.files) for (const d of f.decls) byName.set(d.name, { d, path: f.path });
  const first = byName.get(start);
  if (!first || !first.d.sorry) return null;
  const prev = new Map<string, string | null>([[start, null]]);
  const queue = [start];
  while (queue.length) {
    const cur = queue.shift()!;
    const node = byName.get(cur);
    if (!node) continue;
    if (node.d.sorryHere && !(opts.skipSelf && cur === start)) {
      const chain: string[] = [];
      for (let n: string | null = cur; n; n = prev.get(n) ?? null) chain.unshift(n);
      return chain.map((n) => {
        const x = byName.get(n)!;
        return { name: n, path: x.path, line: x.d.line, here: n === cur };
      });
    }
    for (const u of node.d.uses ?? []) {
      if (prev.has(u)) continue;
      const next = byName.get(u);
      if (!next || !next.d.sorry) continue; // only follow what really depends on sorry
      prev.set(u, cur);
      queue.push(u);
    }
  }
  return null;
}

/**
 * The exact path from a declaration to an axiom the project declares itself (not one of the
 * standard three, not sorryAx): the shortest chain through `uses`, following only declarations
 * whose axioms include it, to one that refers to the axiom directly. The last step is the axiom.
 * Null for an axiom declared outside the project, which the report's graph does not contain.
 */
export function axiomPath(report: VerifiedReport | null | undefined, start: string, axiom: string): SorryStep[] | null {
  if (!report || report.version < 2) return null;
  const byName = new Map<string, { d: VerifiedDecl; path: string }>();
  for (const f of report.files) for (const d of f.decls) byName.set(d.name, { d, path: f.path });
  const target = byName.get(axiom);
  if (!target || !byName.get(start)?.d.axioms.includes(axiom)) return null;
  const prev = new Map<string, string | null>([[start, null]]);
  const queue = [start];
  while (queue.length) {
    const cur = queue.shift()!;
    const node = byName.get(cur);
    if (!node) continue;
    if (cur === axiom || (node.d.uses ?? []).includes(axiom)) {
      if (cur !== axiom) prev.set(axiom, cur);
      const chain: string[] = [];
      for (let n: string | null = axiom; n; n = prev.get(n) ?? null) chain.unshift(n);
      return chain.map((n) => {
        const x = byName.get(n)!;
        return { name: n, path: x.path, line: x.d.line, here: n === axiom };
      });
    }
    for (const u of node.d.uses ?? []) {
      if (prev.has(u)) continue;
      if (!byName.get(u)?.d.axioms.includes(axiom)) continue;
      prev.set(u, cur);
      queue.push(u);
    }
  }
  return null;
}
