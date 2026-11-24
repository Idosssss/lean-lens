import type { Metadata } from "next";
import Link from "next/link";
import { Shell } from "@/components/Shell";
import { CopyCode } from "@/components/CopyCode";

export const metadata: Metadata = { title: "Get Lean's report" };

const STEPS: { title: string; text: string; code?: string }[] = [
  {
    title: "Build the project",
    text: "From the root of your repository. If it uses Mathlib, fetch the prebuilt cache first so this takes minutes, not hours.",
    code: "lake exe cache get   # only if the project uses Mathlib\nlake build",
  },
  {
    title: "Download the export script",
    text: "One Lean file. It reads the built project and writes a report; it changes nothing in your code.",
    code: "curl -sSfLO https://lean-lens.vercel.app/LeanLensExport.lean",
  },
  {
    title: "Run it",
    text: "Replace MyProject with your library's root module (the name in lakefile, e.g. LeanProject).",
    code: "mkdir -p .lean-lens\nlake env lean --run LeanLensExport.lean MyProject > .lean-lens/report.json",
  },
  {
    title: "Commit the report",
    text: "Lean Lens finds it on its own the next time anyone opens the repository.",
    code: 'git add .lean-lens/report.json\ngit commit -m "Add Lean Lens report"\ngit push',
  },
];

export default function ReportPage() {
  return (
    <Shell>
      <div className="page-head plain-page report-page">
        <span className="eyebrow">For project owners</span>
        <h1 className="title">Get Lean&apos;s report</h1>
        <p className="finding">
          Without a report, Lean Lens reads your files as text: grey labels that say what is written, not what Lean accepted. With one, every
          label comes from Lean itself.
        </p>

        <ol className="report-steps">
          {STEPS.map((s, i) => (
            <li key={s.title} className="card">
              <span className="report-num" aria-hidden="true">
                {i + 1}
              </span>
              <div className="report-body">
                <h2>{s.title}</h2>
                <p>{s.text}</p>
                {s.code && <CopyCode code={s.code} label={s.title} />}
              </div>
            </li>
          ))}
        </ol>

        <section className="card report-gain" aria-labelledby="gain-h">
          <div className="card-head">
            <h2 id="gain-h">What changes on your pages</h2>
          </div>
          <div className="card-body">
            <table className="table report-table">
              <thead>
                <tr>
                  <th>On the page</th>
                  <th>From the text</th>
                  <th>With Lean&apos;s report</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Status of a theorem</td>
                  <td>“No sorry in text”</td>
                  <td>
                    <span className="pill pill-positive">Proved</span> or <span className="pill pill-negative">Uses sorry</span>, checked by Lean
                  </td>
                </tr>
                <tr>
                  <td>Where a sorry comes from</td>
                  <td>names followed through the text</td>
                  <td>the exact path through Lean&apos;s dependency graph</td>
                </tr>
                <tr>
                  <td>Axioms</td>
                  <td>only those written as <code>axiom</code></td>
                  <td>every axiom the proof rests on, as <code>#print axioms</code> gives them</td>
                </tr>
                <tr>
                  <td>Hidden assumptions</td>
                  <td>read from the brackets in the text</td>
                  <td>the instance arguments Lean actually elaborated</td>
                </tr>
                <tr>
                  <td>Files that do not build</td>
                  <td>a guess from stray text</td>
                  <td>only built files have a report</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="card" aria-labelledby="trust-h" style={{ marginTop: 16 }}>
          <div className="card-head">
            <h2 id="trust-h">How a report is trusted</h2>
          </div>
          <div className="card-body prose">
            <p>
              The report records the git hash of every file it checked. Lean Lens uses it for a file only when that hash matches the file being
              shown, so after you change a file its labels go back to “from the text” until you run the export again. An old report can never
              vouch for new code.
            </p>
            <p>
              The script is short and readable: <Link href="/LeanLensExport.lean">LeanLensExport.lean</Link>. It uses Lean&apos;s own{" "}
              <code>collectAxioms</code> and the compiled environment, nothing else.
            </p>
          </div>
        </section>
      </div>
    </Shell>
  );
}
