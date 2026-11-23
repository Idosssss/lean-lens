import Link from "next/link";
import { Shell } from "@/components/Shell";
import { HomeSidebar } from "@/components/HomeSidebar";
import { OpenForm } from "@/components/OpenForm";
import { LegendList } from "@/components/Legend";
import { EXAMPLES, exampleHref } from "@/lib/examples";

export default function Home() {
  return (
    <Shell sidebar={<HomeSidebar current="home" />} mobileTitle="Lean Lens">
      <div className="title-row">
        <div>
          <h1 className="title">Read a Lean repository like a paper</h1>
          <p className="finding">
            Each theorem in mathematical language beside its Lean code, and a plain account of what Lean has checked and what it has not.
          </p>
        </div>
      </div>

      <div className="stack">
        <section className="card" aria-labelledby="open-h">
          <div className="card-head">
            <h2 id="open-h">Open a repository</h2>
          </div>
          <div className="card-body">
            <OpenForm autoFocus />
          </div>
        </section>

        <section className="card" aria-labelledby="examples-h">
            <div className="card-head">
              <h2 id="examples-h">Start with an example</h2>
              <span className="note num">{EXAMPLES.length} files</span>
            </div>
            <table className="table">
              <thead>
                <tr>
                  <th>Result</th>
                  <th className="hide-phone">Repository</th>
                </tr>
              </thead>
              <tbody>
                {EXAMPLES.map((e) => (
                  <tr key={e.file} className="rowlink">
                    <td>
                      <Link href={exampleHref(e)} style={{ fontWeight: 500 }}>
                        {e.title}
                      </Link>
                      <div className="decl-doc">{e.what}</div>
                    </td>
                    <td className="hide-phone">
                      <code style={{ fontSize: 12.5 }}>
                        {e.owner}/{e.repo}
                      </code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
        </section>

        <section className="card legend-wide" aria-labelledby="legend-h">
            <div className="card-head">
              <h2 id="legend-h">What the labels mean</h2>
            </div>
            <div className="card-body" style={{ paddingTop: 4 }}>
              <LegendList />
              <p className="muted" style={{ fontSize: 13, margin: "10px 0 0" }}>
                <Link href="/about" style={{ textDecoration: "underline", textUnderlineOffset: 3 }}>
                  How each check is made
                </Link>
              </p>
            </div>
        </section>
      </div>
    </Shell>
  );
}
