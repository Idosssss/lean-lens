import Link from "next/link";
import { EXAMPLES, exampleHref } from "@/lib/examples";
import { BookIcon, HomeIcon, Mark } from "./icons";
import { RecentList } from "./OpenForm";

export function Brand() {
  return (
    <Link href="/" className="brand" style={{ textDecoration: "none" }}>
      <Mark />
      <span>Lean Lens</span>
    </Link>
  );
}

export function HomeSidebar({ current }: { current: "home" | "about" }) {
  return (
    <>
      <Brand />
      <nav className="nav-group">
        <Link href="/" className="nav-item" aria-current={current === "home" ? "page" : undefined}>
          <HomeIcon />
          <span className="label">Open a repository</span>
        </Link>
        <Link href="/about" className="nav-item" aria-current={current === "about" ? "page" : undefined}>
          <BookIcon />
          <span className="label">How trust is checked</span>
        </Link>
      </nav>
      <nav className="nav-group">
        <div className="nav-label">Examples</div>
        {EXAMPLES.map((e) => (
          <Link key={e.file} href={exampleHref(e)} className="nav-item" title={`${e.owner}/${e.repo}`}>
            <span className="label">{e.title}</span>
          </Link>
        ))}
      </nav>
      <RecentList />
    </>
  );
}
