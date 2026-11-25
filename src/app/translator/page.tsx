import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Shell } from "@/components/Shell";
import { readCoverage } from "@/lib/gaps";

export const metadata: Metadata = { title: "Translator coverage" };

export default function TranslatorPage() {
  return (
    <Shell>
      <div className="page-head plain-page coverage-page">
        <span className="eyebrow">Rules, not AI</span>
        <h1 className="title">Translator coverage</h1>
        <p className="finding">
          Every statement on Lean Lens is first translated into mathematics by fixed rules, instantly and without AI. Here is how often those
          rules manage on their own, and which Lean names they still miss, measured on the statements readers have opened.
        </p>
        <Suspense fallback={<div className="card" style={{ height: 120, marginTop: 24 }} aria-busy="true" />}>
          <Coverage />
        </Suspense>
        <section className="card" aria-labelledby="how-h" style={{ marginTop: 16 }}>
          <div className="card-head">
            <h2 id="how-h">How the translator works</h2>
          </div>
          <div className="card-body prose">
            <p>
              A small parser reads the Lean statement with the usual precedence of logic and arithmetic, then prints it as LaTeX using a table of
              Mathlib names: <code>Nat.Prime p</code> becomes “p is prime”, <code>Finset.range (n + 1)</code> becomes{" "}
              {"{0, …, n}"}, a limit written with <code>Tendsto</code> becomes a limit. Binders become “Let …”, hypotheses “Assume …”, the
              conclusion “Then …”.
            </p>
            <p>
              A name with no rule is shown as itself and counted here, never guessed. Each row below is a candidate for a new rule; the more
              places it appears in, the more statements one rule would improve.
            </p>
          </div>
        </section>
      </div>
    </Shell>
  );
}

async function Coverage() {
  const { statements, complete, gaps } = await readCoverage();
  const pct = statements ? Math.round((100 * complete) / statements) : 0;
  return (
    <>
      <section className="card kpis" aria-label="Coverage" style={{ marginTop: 24 }}>
        <div className="kpi">
          <div className="kpi-label">Statements seen</div>
          <div className="kpi-value">{statements.toLocaleString("en-US")}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Translated completely by rules</div>
          <div className="kpi-value">{statements ? `${pct}%` : "–"}</div>
          <div className="kpi-sub">{complete.toLocaleString("en-US")} statements</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Names without a rule</div>
          <div className="kpi-value">{gaps.length.toLocaleString("en-US")}</div>
          <div className="kpi-sub">the most common shown below</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">AI calls needed</div>
          <div className="kpi-value">0</div>
          <div className="kpi-sub">for any of this</div>
        </div>
      </section>

      <section className="card" aria-labelledby="gaps-h" style={{ marginTop: 16 }}>
        <div className="card-head">
          <h2 id="gaps-h">Most common gaps</h2>
          <span className="note">a new rule for the top row would help the most statements</span>
        </div>
        {gaps.length === 0 ? (
          <div className="card-body">
            <p className="empty">
              Nothing recorded yet. Open a few files, for example the <Link href="/#examples">examples</Link>, and the gaps appear here.
            </p>
          </div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Lean name or symbol</th>
                <th className="right">Statements</th>
                <th className="hide-phone">Seen in, for example</th>
              </tr>
            </thead>
            <tbody>
              {gaps.map((g) => (
                <tr key={g.term}>
                  <td>
                    <code className="decl-name">{g.term}</code>
                  </td>
                  <td className="right num">{g.places}</td>
                  <td className="hide-phone">
                    <code className="gap-example">{g.example.replace(/\s+/g, " ").slice(0, 110)}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
