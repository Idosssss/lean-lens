import Link from "next/link";
import { ShortcutsButton } from "./ShortcutsHelp";
import { refQuery, type RepoSnapshot } from "@/lib/repo";
import { SidebarNav, type OutlineItem } from "./SidebarNav";
import { BookIcon, GitHubIcon } from "./icons";

const FULL_TREE_LIMIT = 1500;

export function RepoSidebar({
  snapshot,
  current,
  outline = null,
  currentDecl = null,
}: {
  snapshot: RepoSnapshot;
  current: string | null;
  outline?: OutlineItem[] | null;
  currentDecl?: string | null;
}) {
  const { info, sha, tree, ref } = snapshot;
  const base = `/${info.owner}/${info.repo}`;
  const all = tree.leanFiles.map((f) => f.path);
  const large = all.length > FULL_TREE_LIMIT;
  // Mathlib has thousands of files: show the current folder only, and search on the overview.
  const folder = current ? current.split("/").slice(0, -1).join("/") : "";
  const paths = large ? all.filter((p) => p.split("/").slice(0, -1).join("/") === folder) : all;

  return (
    <>
      <div className="switcher">
        <Link href={`${base}?${refQuery(snapshot)}`} className="switcher-name">
          {/* GitHub serves every owner's avatar at this address; it is decoration, so no alt text. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="switcher-avatar" src={`https://github.com/${info.owner}.png?size=64`} alt="" width={28} height={28} loading="lazy" />
          <span>
            {info.owner}/<b>{info.repo}</b>
          </span>
        </Link>
        <div className="switcher-meta">
          <span className="num">
            {ref === sha ? "" : `${ref} · `}
            <code style={{ fontSize: 12 }}>{sha.slice(0, 7)}</code>
          </span>
          <Link href="/">Change</Link>
        </div>
      </div>
      <div className="side-lists">
        <SidebarNav
          paths={paths}
          current={current}
          hrefFor={{ base, query: refQuery(snapshot) }}
          label={large ? (folder ? `In ${folder}` : "Top level") : `Lean files · ${all.length}`}
          outline={outline}
          currentDecl={currentDecl}
        />
        {large && (
          <Link href={`${base}?${refQuery(snapshot)}`} className="nav-item">
            <span className="label">Search all {all.length.toLocaleString("en-US")} files</span>
          </Link>
        )}
      </div>
      <div className="sidebar-foot">
        <a className="nav-item" href={info.htmlUrl} target="_blank" rel="noreferrer">
          <GitHubIcon />
          <span className="label">Repository on GitHub</span>
        </a>
        <Link href="/about" className="nav-item">
          <BookIcon />
          <span className="label">How trust works</span>
        </Link>
        <ShortcutsButton className="nav-item">
          <span className="side-kbd" aria-hidden="true">?</span>
          <span className="label">Keyboard shortcuts</span>
        </ShortcutsButton>
      </div>
    </>
  );
}
