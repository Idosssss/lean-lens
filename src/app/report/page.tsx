import type { Metadata } from "next";
import Link from "next/link";
import { Shell } from "@/components/Shell";
import { CodeBlock } from "@/components/CodeBlock";
import { LeanSnippet } from "@/components/LeanSnippet";
import { AUDIT_CODE, ReportGuide } from "@/components/ReportGuide";

export const metadata: Metadata = {
  title: "Get Lean's report",
  description: "Add a Lean report to your repository so every label on Lean Lens comes from Lean itself.",
};

const CHANGES: { what: string; text: string; lean: React.ReactNode }[] = [
  {
    what: "A theorem's status",
    text: "“No sorry in text”, in grey",
    lean: (
      <>
        <span className="pill pill-positive">Proved</span> or <span className="pill pill-negative">Uses sorry</span>, checked by Lean
      </>
    ),
  },
  { what: "Where a sorry comes from", text: "names followed through the text", lean: "the exact path through Lean's dependency graph" },
  { what: "Axioms", text: "only those written as axiom", lean: "every axiom the proof rests on, as Lean itself lists them" },
  { what: "Hidden assumptions", text: "read from the brackets in the text", lean: "the structures Lean actually assumed, for example that a type is a field" },
  { what: "Definitions the statement uses", text: "names matched in the text", lean: "the exact list, from the statement as Lean understood it" },
  {
    what: "Vacuous statements",
    text: "not detected",
    lean: "hypotheses Lean proves contradictory, and definitions it proves true for every input or for none (Lean tries a few quick proofs, and checks each one it finds)",
  },
  { what: "Files that do not build", text: "a guess from stray text", lean: "only files that built have a report" },
];

const NOTES_CODE = `{
  "version": 1,
  "notes": {
    "MyProject.main_theorem": {
      "author": "Your Name",
      "idea": "Build a number that no prime up to $n$ divides: $n! + 1$.",
      "role": "The step where the bound turns into a contradiction.",
      "example": "For $n = 6$: $6! + 1 = 721 = 7 \\cdot 103$, and $7 > 6$.",
      "hypotheses": { "hn": "Without it, $n = 1$ has no prime factor." }
    }
  }
}`;

export default function ReportPage() {
  return (
    <Shell>
      <div className="rp">
        <header className="rp-hero">
          <div className="rp-hero-text">
            <h1 className="rp-title">Get Lean&apos;s report</h1>
            <p className="rp-sub">
              Without one, Lean Lens reads your files as text and its labels stay grey. With one, every label comes from Lean itself, and
              only for the exact code it checked.
            </p>
          </div>
          <figure className="rp-demo" aria-label="The same theorem before and after a report">
            <div className="rp-demo-card">
              <LeanSnippet code="theorem infinite_primes (n : ℕ) : ∃ p, n ≤ p ∧ p.Prime" className="rp-demo-code" />
              <div className="rp-demo-row">
                <span className="rp-demo-when">Text only</span>
                <span className="pill pill-neutral">No sorry in text</span>
              </div>
              <div className="rp-demo-row rp-demo-after">
                <span className="rp-demo-when">With a report</span>
                <span className="pill pill-positive">Proved</span>
                <span className="source-tag">from Lean</span>
              </div>
            </div>
            <figcaption>Same theorem, same page. The green label is only ever given by Lean.</figcaption>
          </figure>
        </header>

        <ReportGuide />

        <section className="rp-section" aria-labelledby="changes-h">
          <h2 id="changes-h" className="rp-h2">What changes on your pages</h2>
          <div className="card rp-table-card">
            <table className="table rp-table">
              <thead>
                <tr>
                  <th scope="col">On the page</th>
                  <th scope="col">From the text</th>
                  <th scope="col">With Lean&apos;s report</th>
                </tr>
              </thead>
              <tbody>
                {CHANGES.map((c) => (
                  <tr key={c.what}>
                    <th scope="row">{c.what}</th>
                    <td className="rp-text" data-label="From the text">{c.text}</td>
                    <td data-label="With Lean's report">{c.lean}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="rp-pair">
          <section className="card rp-note" aria-labelledby="trust-h">
            <h2 id="trust-h" className="rp-h3">How a report is trusted</h2>
            <p>
              The report records the git hash of every file it checked. Lean Lens uses it for a file only when that hash matches the file on
              screen, so an old report can never vouch for new code.
            </p>
            <p>
              The script is short and readable: <Link href="/LeanLensExport.lean">LeanLensExport.lean</Link>. It uses Lean&apos;s own{" "}
              <code>collectAxioms</code> on the compiled project, nothing else. Each repository page also shows who committed the report.
            </p>
            <p>
              <Link href="/accuracy">How much the text alone misses</Link>, measured on ten projects.
            </p>
          </section>

          <section className="card rp-note" aria-labelledby="notes-h">
            <h2 id="notes-h" className="rp-h3">Explain your proofs, in your own words</h2>
            <p>
              Lean checks a proof; it cannot say why it works. Add <code>.lean-lens/notes.json</code> to your repository and Lean Lens shows your
              notes beside each theorem, with your name: the idea of the proof, why a lemma is there, why a hypothesis is needed, a small example.
              They are read at the commit being shown, so a note travels with its code, and they never change a label.
            </p>
            <CodeBlock lang="yaml" title=".lean-lens/notes.json" code={NOTES_CODE} />
          </section>

          <section className="card rp-note" aria-labelledby="audit-h">
            <h2 id="audit-h" className="rp-h3">For Lean users: the same checks in your editor</h2>
            <p>
              Copy <Link href="/LeanLensAudit.lean">LeanLensAudit.lean</Link> into your project and write <code>#audit</code> before a theorem.
              The infoview lists its hidden assumptions, its axioms, the shortest path to any sorry, and the definitions it relies on, and says
              when Lean can prove its hypotheses contradictory or a definition it uses true for every input.
            </p>
            <CodeBlock lang="lean" title="Lean" code={AUDIT_CODE} highlight="MyProject" />
          </section>
        </div>
      </div>
    </Shell>
  );
}
