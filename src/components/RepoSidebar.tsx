import Link from "next/link";
import type { RepoSnapshot } from "@/lib/repo";
import { FileTree } from "./FileTree";
import { Brand } from "./HomeSidebar";
import { BookIcon, GitHubIcon } from "./icons";

const FULL_TREE_LIMIT = 1500;

export function RepoSidebar({ snapshot, current }: { snapshot: RepoSnapshot; current: string | null }) {
  const { info, sha, tree, ref } = snapshot;
  const base = `/${info.owner}/${info.repo}`;
  const all = tree.leanFiles.map((f) => f.path);
  const large = all.length > FULL_TREE_LIMIT;
  // Mathlib has thousands of files: show the current folder only, and search on the overview.
  const folder = current ? current.split("/").slice(0, -1).join("/") : "";
  const paths = large ? all.filter((p) => p.split("/").slice(0, -1).join("/") === folder) : all;

  return (
    <>
      <Brand />
      <div className="switcher">
        <Link href={`${base}?ref=${sha}`} className="switcher-name">
          {info.owner}/{info.repo}
        </Link>
        <div className="switcher-meta">
          <span className="num">
            {ref === sha ? "" : `${ref} · `}
            <code style={{ fontSize: 12 }}>{sha.slice(0, 7)}</code>
          </span>
          <Link href="/">Change</Link>
        </div>
      </div>
      <div>
        <div className="nav-label">{large ? (folder ? `In ${folder}` : "Top level") : `Lean files · ${all.length}`}</div>
        <FileTree paths={paths} current={current} hrefFor={{ base, ref: sha }} />
        {large && (
          <Link href={`${base}?ref=${sha}`} className="nav-item">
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
          <span className="label">How trust is checked</span>
        </Link>
      </div>
    </>
  );
}
