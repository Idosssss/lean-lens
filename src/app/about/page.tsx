import type { Metadata } from "next";
import Link from "next/link";
import { Shell } from "@/components/Shell";
import { LegendList } from "@/components/Legend";
import { CodeBlock } from "@/components/CodeBlock";

export const metadata: Metadata = { title: "How trust is checked" };

export default function About() {
  return (
    <Shell>
      <div className="title-row page-head">
        <div>
          <h1 className="title">How trust is checked</h1>
          <p className="finding">Every fact on a Lean Lens page comes from one of three sources, and the page always says which.</p>
        </div>
      </div>

      <div className="grid-main">
        <div className="stack">
          <section className="card" aria-labelledby="sources-h">
            <div className="card-head">
              <h2 id="sources-h">Three sources, in order of trust</h2>
            </div>
            <div className="card-body prose">
              <h2 style={{ marginTop: 4 }}>1. Lean itself</h2>
              <p>
                When a repository ships a report built by Lean, each declaration shows the axioms its proof depends on, exactly what{" "}
                <code>#print axioms</code> prints. A proof with a gap anywhere beneath it depends on <code>sorryAx</code>. Only this source can
                say <em>proved</em>, and it is used only when the report was built from the very same file: Lean Lens compares the git
                hash of the file you are reading with the one in the report.
              </p>
              <h2>2. The text of the code</h2>
              <p>
                Without a report, Lean Lens reads the files and never runs them. It finds each declaration, its statement and its proof,
                and looks for <code>sorry</code>, <code>admit</code>, <code>native_decide</code> and <code>axiom</code>, with comments and
                strings ignored. It follows names through the file and its imports in the same repository to find gaps in the lemmas a
                proof uses. This catches the common cases but cannot see inside dependencies such as Mathlib, and it cannot tell that a
                proof is correct. That is why these labels are grey.
              </p>
              <h2>3. Claude</h2>
              <p>
                The statement in mathematical language, the proof sketch and the possible misreadings are written by Claude from the code
                and the definitions it uses. They help you read, and they can be wrong. They never change a status. Every Lean fragment
                Claude points to is located in the real source before it is highlighted; a fragment that cannot be found is not shown as
                a link.
              </p>
            </div>
          </section>

          <section className="card" aria-labelledby="axioms-h" id="axioms">
            <div className="card-head">
              <h2 id="axioms-h">The three standard axioms</h2>
            </div>
            <div className="card-body prose">
              <p>
                Lean&apos;s kernel checks every step, but it starts from a few axioms, as set theory starts from ZFC. Almost every proof in
                Mathlib uses some of these three, and a mathematician uses all of them without noticing:
              </p>
              <dl className="axiom-list">
                <dt>
                  <code>propext</code>
                </dt>
                <dd>Two statements that imply each other are equal. On paper: “equivalent statements are interchangeable”.</dd>
                <dt>
                  <code>Classical.choice</code>
                </dt>
                <dd>
                  The axiom of choice: from a proof that something exists, pick one. It also gives excluded middle, so proof by
                  contradiction works as usual.
                </dd>
                <dt>
                  <code>Quot.sound</code>
                </dt>
                <dd>Elements related by an equivalence relation become equal in the quotient, as in ℤ/nℤ.</dd>
              </dl>
              <p>
                A proof that uses only these is <em>Proved</em>. Anything else is shown by name: <code>sorryAx</code> means a gap,{" "}
                <code>Lean.ofReduceBool</code> or a <code>native_decide</code> axiom means the compiler, not the kernel, did a step, and an
                axiom the project declares is an assumption to read.
              </p>
            </div>
          </section>

          <section className="card" aria-labelledby="verified-h" id="verified">
            <div className="card-head">
              <h2 id="verified-h">Add a report from Lean to your repository</h2>
            </div>
            <div className="card-body prose">
              <p>Run this once in your project after it builds, and commit the result. It needs nothing beyond Lean and git.</p>
              <ol>
                <li>
                  Download <a href="/LeanLensExport.lean" style={{ textDecoration: "underline" }}>LeanLensExport.lean</a> outside your
                  project, for example to <code>/tmp</code>, so the export does not mark your files as changed.
                </li>
                <li>
                  Build, then export, replacing <code>MyProject</code> with your library&apos;s root module:
                  <CodeBlock
                    lang="shell"
                    title="Terminal"
                    highlight="MyProject"
                    code={`lake build
mkdir -p .lean-lens
lake env lean --run /tmp/LeanLensExport.lean MyProject > .lean-lens/report.json`}
                  />
                </li>
                <li>
                  Commit <code>.lean-lens/report.json</code>. Lean Lens finds it on its own; files you change later fall back to reading
                  the text until you export again.
                </li>
              </ol>
              <p>
                <strong>How a report is tied to the code.</strong> For every file, the report records the git hash of the exact bytes Lean
                compiled. A file is shown as checked by Lean only when that hash equals the hash of the file you are reading; change one
                character and that file falls back to reading the text.
              </p>
              <p>
                <strong>Who built it.</strong> The hash proves the report describes these files, not that Lean wrote it: a report could be
                edited by hand. So each repository page shows who committed the report. With the{" "}
                <Link href="/report">GitHub workflow</Link>, the commit is made by GitHub Actions from that commit&apos;s code, and the
                page says <em>by GitHub Actions</em>; a report committed by a person is labelled with their name.
              </p>
            </div>
          </section>
        </div>

        <div className="stack">
          <section className="card" aria-labelledby="labels-h">
            <div className="card-head">
              <h2 id="labels-h">The labels</h2>
            </div>
            <div className="card-body" style={{ paddingTop: 4 }}>
              <LegendList />
            </div>
          </section>
          <section className="card" aria-labelledby="privacy-h">
            <div className="card-head">
              <h2 id="privacy-h">What is sent where</h2>
            </div>
            <div className="card-body prose" style={{ fontSize: 13.5 }}>
              <p>Files are read from GitHub at a fixed commit. Only public repositories can be opened.</p>
              <p style={{ margin: 0 }}>
                When you open a declaration, its code and the definitions it uses are sent to Anthropic&apos;s API to write the explanation.
                The answer is cached for that commit, so the next reader gets it at once.
              </p>
            </div>
          </section>
        </div>
      </div>
    </Shell>
  );
}
