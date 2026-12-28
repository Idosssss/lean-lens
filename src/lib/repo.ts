import { cacheLife } from "next/cache";
import { fetchedError, rawFileCached, unwrap, getReportCommit, getRepoInfo, getFolderTree, getTree, resolveCommit, type Fetched, type ReportCommit, type RepoInfo, type RepoTree, type TreeFile } from "./github";
import { DEFINITION_KINDS, parseLean, type Decl, type ParsedFile, type ScopedCommand } from "./lean/parse";
import { resolveName, scopeOf } from "./lean/names";
import { getVerifiedReport, verifiedFileFor, type ReportSource, type VerifiedFile, type VerifiedReport } from "./verified";

/** Parse a file at a commit. Pinned to a commit, so the parse is cached for good. */
/**
 * Bump when the shape or meaning of parseLean's output changes: parsed files are cached for good,
 * and the revision is part of the cache key, so entries from an older parser are never read.
 * 2: notation commands and namespace/section scope ids.
 * 3: section doc comments (the paper view's headings).
 */
const PARSER_REVISION = 3;

export async function getParsedFile(owner: string, repo: string, sha: string, path: string): Promise<{ text: string; parsed: ParsedFile } | null> {
  return unwrap(await parsedFileAt(owner, repo, sha, path, PARSER_REVISION));
}

type Parsed = { text: string; parsed: ParsedFile } | null;

async function parsedFileAt(owner: string, repo: string, sha: string, path: string, revision: number): Promise<Fetched<Parsed>> {
  "use cache: remote";
  void revision; // only part of the cache key
  // A failed read is handed back as a value, never thrown, and kept only briefly (see `Fetched`).
  const r = await rawFileCached(owner, repo, sha, path);
  if (!r.ok) {
    if (r.kind === "too_large") cacheLife("max");
    else cacheLife("seconds");
    return r;
  }
  cacheLife("max");
  try {
    return { ok: true, value: r.value === null ? null : { text: r.value, parsed: parseLean(r.value) } };
  } catch (e) {
    return fetchedError(e);
  }
}

export interface RepoSnapshot {
  info: RepoInfo;
  sha: string;
  ref: string;
  tree: RepoTree;
  report: { report: VerifiedReport; source: ReportSource; committed: ReportCommit | null } | null;
  /** Only this folder is open (a part of a large repository), or null for the whole repository. */
  folder: string | null;
}

/** A folder from the address, tidied, or null if there is none or it is not a plain path. */
export function folderParam(raw: string | undefined): string | null {
  const f = (raw ?? "").trim().replace(/^\/+|\/+$/g, "");
  if (!f || f.length > 300 || /(^|\/)\.\.?(\/|$)|[\\?#]/.test(f)) return null;
  return f;
}

/** The query that pins a page to this commit, and to the open folder if only one is open. */
export function refQuery(snapshot: Pick<RepoSnapshot, "sha" | "folder">): string {
  return `ref=${snapshot.sha}${snapshot.folder ? `&folder=${encodeURIComponent(snapshot.folder)}` : ""}`;
}

/** Library roots never inside a project: an import of these is not looked up in the repository. */
const LIBRARY_ROOTS = /^(Mathlib|Std|Batteries|Lean|Init|Lake|Aesop|Qq|ProofWidgets|Plausible|ImportGraph|LeanSearchClient|Cli|Archive|Counterexamples|Duper|Canonical|LeanCopilot)(\.|$)/;

/** Where a package's sources may start, for a file under this folder: the folder, each folder above it, the root. */
function sourceRoots(folder: string): string[] {
  const parts = folder.split("/");
  const out: string[] = [];
  for (let i = Math.min(parts.length, 4); i >= 1; i--) out.push(parts.slice(0, i).join("/") + "/");
  return [...out, ""];
}

export async function loadRepo(owner: string, repo: string, ref?: string, folder?: string | null): Promise<RepoSnapshot> {
  // With a ref in the address, the commit is looked up alongside the repository's details.
  // A full commit SHA (every link Lean Lens makes carries one) needs no lookup at all.
  const pinned = ref && /^[0-9a-f]{40}$/.test(ref) ? ref : null;
  const [info, early] = await Promise.all([getRepoInfo(owner, repo), pinned ? Promise.resolve(pinned) : ref ? resolveCommit(owner, repo, ref) : Promise.resolve(null)]);
  const useRef = ref || info.defaultBranch;
  const sha = early ?? (await resolveCommit(info.owner, info.repo, useRef));
  const tree = folder ? await getFolderTree(info.owner, info.repo, sha, folder) : await getTree(info.owner, info.repo, sha);
  const found = await getVerifiedReport(info.owner, info.repo, sha, tree);
  const committed = found?.source === "repository" ? await getReportCommit(info.owner, info.repo, sha) : null;
  const report = found ? { ...found, committed } : null;
  return { info, sha, ref: useRef, tree, report, folder: folder ?? null };
}

/** `Foo.Bar.Baz` → the tree file `Foo/Bar/Baz.lean`, also under a source folder such as `src/`. */
export function moduleFile(tree: RepoTree, module: string): TreeFile | null {
  const rel = module.replace(/\./g, "/") + ".lean";
  return tree.leanFiles.find((f) => f.path === rel) ?? tree.leanFiles.find((f) => f.path.endsWith("/" + rel)) ?? null;
}

export interface IndexedDecl {
  fullName: string;
  name: string;
  kind: Decl["kind"];
  path: string;
  line: number;
  isDefinition: boolean;
  signatureTokens: string[];
  bodyTokens: string[];
  /** The namespace its own text is read in (see `scopeOf`). */
  namespace: string;
  /** Declared `protected`: its last part alone never means it. */
  isProtected: boolean;
  /** `sorry` or `admit` is written in it (text check). */
  hasSorry: boolean;
}

export interface FileContext {
  file: TreeFile;
  text: string;
  parsed: ParsedFile;
  /** In-repo files this file imports, parsed, for resolving names. */
  imported: { module: string; path: string; parsed: ParsedFile }[];
  /** Modules imported from outside the repository (dependencies). */
  external: string[];
  verified: VerifiedFile | null;
  index: Map<string, IndexedDecl>;
}

/** Files read to resolve names: the direct imports and theirs, nearest first. Each is cached per commit. */
const MAX_IMPORTS = 40;

export async function loadFileContext(snapshot: RepoSnapshot, path: string): Promise<FileContext | null> {
  const { info, sha, tree } = snapshot;
  const file = tree.leanFiles.find((f) => f.path === path);
  if (!file) return null;
  const main = await getParsedFile(info.owner, info.repo, sha, path);
  if (!main) return null;

  // The repository's files this one imports, and the files those import in turn: a definition three
  // imports away (NAE.lean → … → Boolean.lean) is still this repository's, not another library's.
  // Read level by level, nearest first, each level at once, up to a budget.
  const imported: FileContext["imported"] = [];
  const external: string[] = [];
  const seen = new Set<string>([path]);
  let level = main.parsed.imports;
  for (let depth = 0; level.length && imported.length < MAX_IMPORTS; depth++) {
    const wave: { module: string; paths: string[] }[] = [];
    for (const m of level) {
      const f = moduleFile(tree, m);
      if (f) {
        if (seen.has(f.path)) continue;
        seen.add(f.path);
        wave.push({ module: m, paths: [f.path] });
        continue;
      }
      // With one folder open, a file it imports from elsewhere in the repository is not in the
      // tree. Lean finds Foo.Bar at Foo/Bar.lean under the package's source folder, which is the
      // root or a folder above the open one: try each, nearest first.
      const guesses = snapshot.folder && !LIBRARY_ROOTS.test(m) ? sourceRoots(snapshot.folder).map((r) => r + m.replace(/\./g, "/") + ".lean").filter((p) => !seen.has(p)) : [];
      if (guesses.length) wave.push({ module: m, paths: guesses });
      else if (depth === 0) external.push(m);
    }
    const loaded = await Promise.all(
      wave.slice(0, MAX_IMPORTS - imported.length).map(async (x) => {
        const tries = await Promise.all(x.paths.map((p) => getParsedFile(info.owner, info.repo, sha, p).catch(() => null)));
        const i = tries.findIndex(Boolean);
        return { module: x.module, path: i >= 0 ? x.paths[i] : "", res: i >= 0 ? tries[i] : null, guessed: x.paths.length > 1 || !tree.leanFiles.some((t) => t.path === x.paths[0]) };
      }),
    );
    level = [];
    for (const l of loaded)
      if (l.res) {
        if (seen.has(l.path) && l.guessed) continue;
        seen.add(l.path);
        imported.push({ module: l.module, path: l.path, parsed: l.res.parsed });
        level.push(...l.res.parsed.imports);
      } else if (l.guessed && depth === 0) external.push(l.module);
  }

  const index = new Map<string, IndexedDecl>();
  const add = (p: string, parsed: ParsedFile) => {
    for (const d of parsed.decls) {
      if (d.fullName.includes("@")) continue;
      if (!index.has(d.fullName))
        index.set(d.fullName, {
          fullName: d.fullName,
          name: d.name,
          kind: d.kind,
          path: p,
          line: d.startLine,
          isDefinition: DEFINITION_KINDS.includes(d.kind),
          signatureTokens: d.signatureTokens,
          bodyTokens: d.bodyTokens,
          namespace: scopeOf(d),
          isProtected: d.modifiers.includes("protected"),
          hasSorry: d.flags.some((f) => f.kind === "sorry" || f.kind === "admit"),
        });
    }
  };
  add(path, main.parsed);
  for (const im of imported) add(im.path, im.parsed);

  return {
    file,
    text: main.text,
    parsed: main.parsed,
    imported,
    external,
    verified: verifiedFileFor(snapshot.report?.report, path, file.sha),
    index,
  };
}

/** Resolve a token the way Lean does (see `resolveName`: the enclosing namespaces come first), then dot notation. */
export function resolveToken(token: string, namespace: string, opens: string[], index: Map<string, IndexedDecl>): IndexedDecl | null {
  const named = resolveName(token, namespace, opens, (n) => index.get(n), (d) => d.isProtected);
  if (named) return named;
  // Generalized field notation: `lts.IsTerminal` means `LTS.IsTerminal lts`.
  if (token.includes(".")) {
    const last = token.split(".").pop()!;
    const hits = [...index.values()].filter((d) => d.fullName.endsWith("." + last) && /^\p{Ll}/u.test(token));
    if (hits.length === 1) return hits[0];
  }
  return null;
}

const CORE_NAMES = new Set([
  "Prop", "Type", "Sort", "True", "False", "Nat", "Int", "Bool", "List", "Fin", "Unit", "Option", "Eq", "Ne",
  "Iff", "And", "Or", "Not", "Exists", "Function", "Decidable", "Inhabited", "Nonempty", "Subtype", "Prod", "Sum",
  // The number systems, written as Mathlib writes them: everyone knows them, there is nothing to look up.
  "ℕ", "ℤ", "ℚ", "ℝ", "ℂ", "String", "Char", "Float",
]);

/** Names bound by binders or `variable`s: these are the statement's own variables, not definitions. */
function boundNames(texts: string[]): Set<string> {
  const out = new Set<string>();
  for (const t of texts) {
    for (const m of t.matchAll(/[({\[⦃]\s*([^:(){}\[\]⦃⦄]+?)\s*:/g)) {
      for (const n of m[1].split(/\s+/)) if (n) out.add(n);
    }
    for (const m of t.matchAll(/[∀∃λ]\s*([^,:]+?)\s*[,:]/g)) for (const n of m[1].split(/\s+/)) if (n) out.add(n);
  }
  return out;
}

export interface ReadFirst {
  decl: IndexedDecl;
  depth: number;
  via: string | null;
}

export interface DeclAnalysis {
  /** Definitions in this repository the statement depends on, nearest first. */
  readFirst: ReadFirst[];
  /** Names in the statement that live outside this repository (dependencies or core). */
  outside: string[];
  /** Declarations of this repository used anywhere in the declaration. */
  uses: IndexedDecl[];
  /** Declarations in this file that use this one. */
  usedBy: { name: string; line: number }[];
  /** Declarations it uses, directly or through others in this repository, that have sorry written in them. */
  sorryBelow: { decl: IndexedDecl; via: string | null }[];
}

export function analyzeDecl(ctx: FileContext, decl: Decl): DeclAnalysis {
  const { index, parsed } = ctx;
  const opens = parsed.opens;
  const bound = boundNames([decl.binders, decl.type, ...parsed.variables.map((v) => v.text)]);

  const readFirst: ReadFirst[] = [];
  const seen = new Set<string>([decl.fullName]);
  let frontier: { token: string; via: string | null; ns: string }[] = decl.signatureTokens.map((t) => ({ token: t, via: null, ns: scopeOf(decl) }));
  const outside = new Set<string>();
  for (let depth = 1; depth <= 3 && frontier.length; depth++) {
    const next: typeof frontier = [];
    for (const f of frontier) {
      if (bound.has(f.token) && depth === 1) continue;
      const hit = resolveToken(f.token, f.ns, opens, index);
      if (!hit) {
        if (depth === 1 && !CORE_NAMES.has(f.token) && (/^\p{Lu}/u.test(f.token) || f.token.includes(".")) && !/^\p{Ll}[\p{L}\p{N}_']*\./u.test(f.token))
          outside.add(f.token);
        continue;
      }
      if (seen.has(hit.fullName) || !hit.isDefinition) continue;
      seen.add(hit.fullName);
      readFirst.push({ decl: hit, depth, via: f.via });
      for (const t of [...hit.signatureTokens, ...hit.bodyTokens]) next.push({ token: t, via: hit.fullName, ns: hit.namespace });
    }
    frontier = next;
    if (readFirst.length >= 12) break;
  }

  const uses: IndexedDecl[] = [];
  const usedSeen = new Set<string>();
  for (const t of [...decl.signatureTokens, ...decl.bodyTokens]) {
    const hit = resolveToken(t, scopeOf(decl), opens, index);
    if (hit && hit.fullName !== decl.fullName && !usedSeen.has(hit.fullName)) {
      usedSeen.add(hit.fullName);
      uses.push(hit);
    }
  }

  const usedBy = parsed.decls
    .filter((d) => d !== decl)
    .filter((d) =>
      [...d.signatureTokens, ...d.bodyTokens].some((t) => resolveToken(t, scopeOf(d), opens, index)?.fullName === decl.fullName),
    )
    .map((d) => ({ name: d.fullName, line: d.startLine }));

  // Follow uses through the repository (depth 4) looking for written sorries.
  const sorryBelow: DeclAnalysis["sorryBelow"] = [];
  const visited = new Set<string>([decl.fullName]);
  let layer: { d: IndexedDecl; via: string | null }[] = uses.map((u) => ({ d: u, via: null }));
  for (let depth = 0; depth < 4 && layer.length; depth++) {
    const nextLayer: typeof layer = [];
    for (const { d, via } of layer) {
      if (visited.has(d.fullName)) continue;
      visited.add(d.fullName);
      if (d.hasSorry) sorryBelow.push({ decl: d, via });
      for (const t of [...d.signatureTokens, ...d.bodyTokens]) {
        const hit = resolveToken(t, d.namespace, opens, index);
        if (hit && !visited.has(hit.fullName)) nextLayer.push({ d: hit, via: via ?? d.fullName });
      }
    }
    layer = nextLayer;
  }

  return { readFirst, outside: [...outside].slice(0, 12), uses, usedBy, sorryBelow };
}

/** Variables in scope at a declaration: these silently become arguments of the statement. */
/** Written earlier, inside blocks that are all still open at the declaration (Lean's scoping of `variable` and local notation). */
const inScope = (decl: Decl) => (v: ScopedCommand) => v.line < decl.startLine && v.scope.every((id, i) => decl.scope[i] === id);

export function variablesInScope(parsed: ParsedFile, decl: Decl): string[] {
  return parsed.variables.filter(inScope(decl)).map((v) => v.text);
}

/** Notation and macros declared earlier in the file, which can change what the statement's symbols mean. */
export function notationsInScope(parsed: ParsedFile, decl: Decl): string[] {
  return parsed.notations.filter(inScope(decl)).map((v) => v.text);
}
