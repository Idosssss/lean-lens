import Link from "next/link";
import { Suspense } from "react";
import { Shell } from "@/components/Shell";
import { HomeSidebar } from "@/components/HomeSidebar";
import { RepoSidebar } from "@/components/RepoSidebar";
import { DeclView, ErrorPanel, FileView, RepoOverview } from "@/components/RepoViews";
import { githubErrorOf, isValidName } from "@/lib/github";
import { loadFileContext, loadRepo, type RepoSnapshot } from "@/lib/repo";

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;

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

  if (!isValidName(owner) || !isValidName(repo)) {
    return <Failure title="Not a repository" message="That address is not a GitHub repository name." />;
  }

  let snapshot: RepoSnapshot;
  try {
    snapshot = await loadRepo(owner, repo, ref);
  } catch (e) {
    const gh = githubErrorOf(e);
    if (gh) {
      const title = gh.kind === "not_found" ? "Repository not found" : gh.kind === "rate_limited" ? "GitHub is busy" : "Could not open the repository";
      return <Failure title={title} message={gh.message} />;
    }
    throw e;
  }

  const sidebar = <RepoSidebar snapshot={snapshot} current={file ?? null} />;
  const repoName = `${snapshot.info.owner}/${snapshot.info.repo}`;

  if (!file) {
    return (
      <Shell sidebar={sidebar} mobileTitle={repoName}>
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
        <Shell sidebar={sidebar} mobileTitle={repoName}>
          <ErrorPanel title="Could not read the file" message={gh.message} />
        </Shell>
      );
    }
    throw e;
  }
  if (!ctx) {
    return (
      <Shell sidebar={sidebar} mobileTitle={repoName}>
        <ErrorPanel title="File not found" message={`${file} is not a Lean file in ${repoName} at commit ${snapshot.sha.slice(0, 7)}.`}>
          <Link className="btn btn-secondary" href={`/${snapshot.info.owner}/${snapshot.info.repo}?ref=${snapshot.sha}`}>
            See all files
          </Link>
        </ErrorPanel>
      </Shell>
    );
  }

  const fileName = file.split("/").pop()!;
  if (declName) {
    const decl = ctx.parsed.decls.find((d) => d.fullName === declName);
    if (decl) {
      return (
        <Shell sidebar={sidebar} mobileTitle={decl.name}>
          <DeclView snapshot={snapshot} ctx={ctx} decl={decl} />
        </Shell>
      );
    }
  }
  return (
    <Shell sidebar={sidebar} mobileTitle={fileName}>
      <FileView snapshot={snapshot} ctx={ctx} />
    </Shell>
  );
}

function Failure({ title, message }: { title: string; message: string }) {
  return (
    <Shell sidebar={<HomeSidebar current="home" />} mobileTitle="Lean Lens">
      <ErrorPanel title={title} message={message}>
        <Link className="btn btn-secondary" href="/">
          Open another repository
        </Link>
      </ErrorPanel>
    </Shell>
  );
}

/** The final layout with flat bars where the values will be; no shimmer, no layout shift. */
function Loading() {
  return (
    <div className="shell">
      <aside className="sidebar" aria-hidden="true">
        <div className="sk lg w60" />
        <div className="sk w90" style={{ height: 52 }} />
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className={`sk ${i % 3 === 0 ? "w60" : "w80"}`} />
        ))}
      </aside>
      <main className="canvas" aria-busy="true" aria-label="Loading the repository">
        <div className="content">
          <div className="sk w40" />
          <div className="sk lg w60" style={{ height: 28, marginTop: 12 }} />
          <div className="sk w80" style={{ marginBottom: 20 }} />
          <div className="card" style={{ height: 96 }} />
          <div className="card" style={{ height: 420, marginTop: 12 }} />
        </div>
      </main>
    </div>
  );
}
