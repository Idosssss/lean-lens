import Link from "next/link";
import type { Metadata } from "next";
import { pageTitle } from "@/lib/pageTitle";
import { Suspense } from "react";
import { Shell } from "@/components/Shell";
import { RepoSidebar } from "@/components/RepoSidebar";
import type { OutlineItem } from "@/components/SidebarNav";
import { statusOf } from "@/lib/status";
import { createClient } from "@supabase/supabase-js";
import { ProgressBar } from "@/components/Progress";
import { DeclView, ErrorPanel, FileView, RepoOverview, type FileTab, type SharedNote } from "@/components/RepoViews";
import { SUPABASE_KEY, SUPABASE_URL, authConfigured } from "@/lib/supabase/config";
import type { PaletteRepo } from "@/components/CommandPalette";
import { githubErrorOf, isValidName } from "@/lib/github";
import { folderParam, loadFileContext, loadRepo, refQuery, type RepoSnapshot } from "@/lib/repo";
import type { Decl } from "@/lib/lean/parse";

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;

/** A tab title per page, from the address alone (no GitHub request), so tabs and bookmarks can be told apart. */
export async function generateMetadata({ params, searchParams }: PageProps<"/[owner]/[repo]">): Promise<Metadata> {
  const { owner, repo } = await params;
  const sp = await searchParams;
  if (!isValidName(owner) || !isValidName(repo)) return {};
  return { title: pageTitle({ owner, repo, file: one(sp.file), decl: one(sp.decl) }) };
}

export default function Page(props: PageProps<"/[owner]/[repo]">) {
  return (
    <Suspense fallback={<Loading />}>
      <RepoScreen {...props} />
    </Suspense>
  );
}

async function RepoScreen({ params, searchParams }: PageProps<"/[owner]/[repo]">) {
  const { owner, repo } = await params;
  const sp = await searchParams;
  const ref = one(sp.ref);
  const file = one(sp.file);
  const declName = one(sp.decl);
  const view = one(sp.view);
  const tab: FileTab = view === "list" || view === "map" || view === "paper" ? view : "read";
  const shareId = one(sp.share);
  // ?folder=lean/Book opens one folder of a large repository, not the whole of it. A file from
  // outside that folder (an import followed) opens with its own folder.
  let folder = folderParam(one(sp.folder));
  if (folder && file && !file.startsWith(folder + "/")) folder = folderParam(file.split("/").slice(0, -1).join("/"));

  if (!isValidName(owner) || !isValidName(repo)) {
    return <Failure title="Not a repository" message="That address is not a GitHub repository name." examples />;
  }

  let snapshot: RepoSnapshot;
  try {
    snapshot = await loadRepo(owner, repo, ref, folder);
  } catch (e) {
    const gh = githubErrorOf(e);
    if (gh) {
      const missingRef = gh.kind === "not_found" && /^There is no branch/.test(gh.message);
      const missingFolder = gh.kind === "not_found" && /^There is no folder/.test(gh.message);
      const title = missingRef ? "Branch or commit not found" : missingFolder ? "Folder not found" : gh.kind === "not_found" ? "Repository not found" : gh.kind === "rate_limited" ? "GitHub is busy" : "Could not open the repository";
      return <Failure title={title} message={gh.message} examples={gh.kind === "not_found"} />;
    }
    throw e;
  }

  // A repository with no Lean in it (someone tried a favourite project): say so plainly, with
  // repositories that do work, rather than an overview of zero files.
  if (!file && snapshot.tree.leanFiles.length === 0 && !snapshot.tree.truncated) {
    return (
      <Failure
        title="No Lean files here"
        message={`${snapshot.folder ? `The folder ${snapshot.folder} of ` : ""}${snapshot.info.owner}/${snapshot.info.repo} has no .lean files at commit ${snapshot.sha.slice(0, 7)}. Lean Lens reads Lean 4 projects, such as Mathlib or a formalization that uses it.`}
        examples
      />
    );
  }

  const sidebar = <RepoSidebar snapshot={snapshot} current={file ?? null} />;
  const paletteRepo: PaletteRepo = { owner: snapshot.info.owner, repo: snapshot.info.repo, sha: snapshot.sha, ...(snapshot.folder ? { folder: snapshot.folder } : {}) };
  const repoName = `${snapshot.info.owner}/${snapshot.info.repo}`;

  if (!file) {
    return (
      <Shell sidebar={sidebar} repo={paletteRepo}>
        <RepoOverview snapshot={snapshot} />
      </Shell>
    );
  }

  let ctx;
  try {
    ctx = await loadFileContext(snapshot, file);
  } catch (e) {
    const gh = githubErrorOf(e);
    if (gh) {
      return (
        <Shell sidebar={sidebar} repo={paletteRepo}>
          <ErrorPanel title="Could not read the file" message={gh.message} />
        </Shell>
      );
    }
    throw e;
  }
  if (!ctx) {
    return (
      <Shell sidebar={sidebar} repo={paletteRepo}>
        <ErrorPanel title="File not found" message={`${file} is not a Lean file in ${repoName} at commit ${snapshot.sha.slice(0, 7)}.`}>
          <Link className="btn btn-primary" href={`/${snapshot.info.owner}/${snapshot.info.repo}?${refQuery(snapshot)}`}>
            See all files
          </Link>
        </ErrorPanel>
      </Shell>
    );
  }

  // On a file, the sidebar also lists its declarations, each with the label the file view shows.
  const vmap = new Map(ctx.verified?.decls.map((d) => [d.name, d]) ?? []);
  const outline: OutlineItem[] = ctx.parsed.decls
    .filter((d) => d.kind !== "example")
    .map((d) => ({
      fullName: d.fullName,
      name: d.name,
      kind: d.kind,
      line: d.startLine,
      href: `/${snapshot.info.owner}/${snapshot.info.repo}?${new URLSearchParams({ ref: snapshot.sha, ...(snapshot.folder ? { folder: snapshot.folder } : {}), file, decl: d.fullName })}`,
      tone: statusOf(d, vmap.get(d.fullName) ?? null, (ctx.parsed.stray ?? []).length > 0).tone,
    }));
  const sidebarHere = <RepoSidebar snapshot={snapshot} current={file} outline={outline} currentDecl={declName ? (findDecl(ctx.parsed.decls, declName)?.decl.fullName ?? null) : null} />;
  const share = shareId ? await loadShare(shareId) : null;
  paletteRepo.fileDecls = ctx.parsed.decls
    .filter((d) => d.kind !== "example")
    .map((d): [string, string, string, number] => [d.fullName, d.kind, file, d.startLine]);
  if (declName) {
    const found = findDecl(ctx.parsed.decls, declName);
    if (found) {
      return (
        <Shell sidebar={sidebarHere} repo={paletteRepo}>
          <DeclView snapshot={snapshot} ctx={ctx} decl={found.decl} share={share} generated={found.generated ? declName : null} />
        </Shell>
      );
    }
  }
  return (
    <Shell sidebar={sidebarHere} repo={paletteRepo}>
      <FileView snapshot={snapshot} ctx={ctx} tab={tab} share={share} />
    </Shell>
  );
}

function Failure({ title, message, examples = false }: { title: string; message: string; examples?: boolean }) {
  return (
    <Shell>
      <div className="page-head" />
      <ErrorPanel title={title} message={message} examples={examples}>
        <Link className="btn btn-primary" href="/">
          Open another repository
        </Link>
      </ErrorPanel>
    </Shell>
  );
}

/** The final layout with flat bars where the values will be; no shimmer, no layout shift. */
function Loading() {
  const sidebar = (
    <div aria-hidden="true">
      <div className="sk w90" style={{ height: 52 }} />
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className={`sk ${i % 3 === 0 ? "w60" : "w80"}`} />
      ))}
    </div>
  );
  return (
    <Shell sidebar={sidebar}>
      <div aria-busy="true" aria-label="Loading the repository">
        <div className="page-loading">
          <ProgressBar label="Opening the repository" />
          <p className="muted">Reading the repository from GitHub… The first visit to a large repository takes a few seconds; after that it is cached.</p>
        </div>
        <div className="sk w40" />
        <div className="sk lg w60" style={{ height: 34, marginTop: 12 }} />
        <div className="sk w80" style={{ marginBottom: 28 }} />
        <div className="card" style={{ height: 96 }} />
        <div className="card" style={{ height: 420, marginTop: 16 }} />
      </div>
    </Shell>
  );
}

/** A shared note, readable by anyone with its id (through a database function that cannot list shares). */
async function loadShare(id: string): Promise<SharedNote | null> {
  if (!/^[\w-]{10,32}$/.test(id) || !authConfigured()) return null;
  try {
    const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });
    const { data } = await sb.rpc("lean_lens_get_share", { share_id: id });
    return Array.isArray(data) && data[0] ? (data[0] as SharedNote) : null;
  } catch {
    return null;
  }
}

/**
 * Find a declaration by name. Library search tools give full names, which may be written with a
 * shorter name inside a namespace, or not written at all: Mathlib generates additive versions
 * with `@[to_additive Name]`, so the declaration that carries that attribute is the one to read.
 */
function findDecl(decls: Decl[], name: string): { decl: Decl; generated: boolean } | null {
  const exact = decls.find((d) => d.fullName === name);
  if (exact) return { decl: exact, generated: false };
  const suffix = decls.find((d) => name.endsWith(`.${d.fullName}`) || d.fullName.endsWith(`.${name}`));
  if (suffix) return { decl: suffix, generated: false };
  const last = name.split(".").pop() ?? name;
  const gen = decls.find((d) =>
    d.attributes.some((a) => {
      const m = /\bto_additive\s+([\w.'!?]+)/.exec(a);
      return !!m && (m[1] === name || m[1] === last || name.endsWith(`.${m[1]}`));
    }),
  );
  return gen ? { decl: gen, generated: true } : null;
}
