import Link from "next/link";
import { Shell } from "@/components/Shell";
import { OpenForm, RecentList } from "@/components/OpenForm";
import { LegendList } from "@/components/Legend";
import { ChatIcon, CheckIcon, ChevronIcon, FileIcon } from "@/components/icons";
import { EXAMPLES, exampleHref } from "@/lib/examples";

const SOURCES = [
  {
    tile: "tile-green",
    icon: <CheckIcon size={18} />,
    title: "Lean",
    text: "When a repository ships a report built by Lean, each result shows exactly which axioms its proof rests on. Only Lean can say “proved”.",
  },
  {
    tile: "tile-blue",
    icon: <FileIcon size={18} />,
    title: "The text",
    text: "Every file is read with comments and strings ignored, to find sorry, admit, axioms and native_decide, also in the lemmas a proof uses.",
  },
  {
    tile: "tile-gray",
    icon: <ChatIcon size={18} />,
    title: "Claude",
    text: "Writes the statement in mathematical language and a short proof sketch. It explains; it never changes a label.",
  },
];

export default function Home() {
  return (
    <Shell>
      <section className="hero">
        <h1 className="hero-title">Read a Lean repository like a paper</h1>
        <p className="hero-sub">
          Paste a GitHub link. Each theorem appears in mathematical language beside its Lean code, with a plain account of what Lean
          has checked and what it has not.
        </p>
        <div className="open">
          <OpenForm autoFocus />
          <RecentList />
        </div>
      </section>

      <section className="section" id="examples" aria-labelledby="examples-h">
        <div className="section-head">
          <h2 className="section-title" id="examples-h">
            Start with an example
          </h2>
        </div>
        <div className="card">
          <ul className="examples">
            {EXAMPLES.map((e) => (
              <li key={e.file}>
                <Link href={exampleHref(e)} className="example">
                  <div>
                    <div className="example-title">{e.title}</div>
                    <div className="example-what">{e.what}</div>
                  </div>
                  <div className="example-repo">
                    <span className="hide-phone">
                      {e.owner}/{e.repo}
                    </span>
                    <ChevronIcon />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="section" aria-labelledby="sources-h">
        <div className="section-head">
          <h2 className="section-title" id="sources-h">
            Every fact says where it came from
          </h2>
        </div>
        <p className="section-sub">Three sources, in order of trust. A page never mixes them up.</p>
        <div className="sources">
          {SOURCES.map((s) => (
            <div className="card source" key={s.title}>
              <span className={`tile ${s.tile}`} aria-hidden="true">
                {s.icon}
              </span>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="section" aria-labelledby="legend-h">
        <div className="section-head">
          <h2 className="section-title" id="legend-h">
            What the labels mean
          </h2>
          <Link href="/about">How each check is made</Link>
        </div>
        <div className="card legend-wide">
          <div className="card-body" style={{ paddingTop: 6, paddingBottom: 10 }}>
            <LegendList />
          </div>
        </div>
      </section>
    </Shell>
  );
}
