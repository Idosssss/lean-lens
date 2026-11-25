import type { Metadata } from "next";
import Link from "next/link";
import { CopyCode } from "@/components/CopyCode";
import { Shell } from "@/components/Shell";
import data from "@/data/benchmark.json";

export const metadata: Metadata = {
  title: "Text versus Lean",
  description: "What reading Lean as text misses, measured against Lean's compiled environment.",
};

type Target = (typeof data.targets)[number];
type Cause = "field" | "copied" | "syntax" | "alias" | "other";

const sum = (f: (t: Target) => number) => data.targets.reduce((a, t) => a + f(t), 0);
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "–");
const fmt = (n: number) => n.toLocaleString("en");

const CAUSES: { key: Cause; label: string; text: string }[] = [
  { key: "field", label: "Fields of structures and classes", text: "Each field of a structure becomes its own declaration, with its own statement." },
  { key: "copied", label: "Copies made by an attribute", text: "@[to_additive] turns a lemma about products into one about sums; @[to_dual] flips an order." },
  { key: "syntax", label: "Notation and syntax", text: "notation, syntax and macro lines declare parsers and helpers." },
  { key: "alias", label: "Aliases", text: "alias gives an existing theorem a second name, sometimes two." },
  { key: "other", label: "Other generated declarations", text: "Mostly instances written by deriving, such as decidable equality." },
];

export default function AccuracyPage() {
  const compiled = sum((t) => t.compiled);
  const matched = sum((t) => t.matched);
  const noText = sum((t) => t.compiledOnly.count);
  const textOnly = sum((t) => t.textOnly.count);
  const instC = sum((t) => t.instances.compiled);
  const instT = sum((t) => t.instances.textFound);
  const writtenC = sum((t) => t.sorry.writtenCompiled);
  const writtenAgree = sum((t) => t.sorry.writtenAgree);
  const depends = sum((t) => t.sorry.dependsCompiled);
  const follow = sum((t) => t.sorry.dependsFoundByTextFollowing);
  const privateDecls = sum((t) => t.private);
  const withSorry = data.targets.filter((t) => t.sorry.dependsCompiled > 0);
  const instEx = data.targets.flatMap((t) => t.instances.examples.map((e) => ({ ...e, t: t.label }))).slice(0, 3);

  return (
    <Shell>
      <div className="page-head plain-page accuracy-page">
        <span className="eyebrow">Measured, not claimed</span>
        <h1 className="title">Text versus Lean</h1>
        <p className="finding">
          Without a report, Lean Lens reads a repository as text. To see what that misses, both readers ran on the same {data.targets.length}{" "}
          targets ({fmt(sum((t) => t.files))} files, {fmt(sum((t) => t.lines))} lines): the text parser every page uses, and{" "}
          <Link href="/LeanLensExport.lean">Lean&apos;s compiled environment</Link>.
        </p>

        <div className="kpis accuracy-kpis card">
          <div className="kpi">
            <div className="kpi-label">Declarations Lean compiled</div>
            <div className="kpi-value num">{fmt(compiled)}</div>
            <div className="kpi-sub">{pct(matched, compiled)} are written in the text</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">No text of their own</div>
            <div className="kpi-value num">{fmt(noText)}</div>
            <div className="kpi-sub">made by Lean from other code</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Instance arguments</div>
            <div className="kpi-value num">{pct(instT, instC)}</div>
            <div className="kpi-sub">of {fmt(instC)} visible in the statement</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">sorry, written</div>
            <div className="kpi-value num">{pct(writtenAgree, matched)}</div>
            <div className="kpi-sub">agreement between the two</div>
          </div>
        </div>

        <section className="card" aria-labelledby="targets-h">
          <div className="card-head">
            <h2 id="targets-h">Target by target</h2>
            <span className="note">
              Lean {data.leanVersion.replace(/^.*:/, "")} · Mathlib {data.mathlib.slice(0, 7)} · CSLib {data.cslib.slice(0, 7)} · {data.generated}
            </span>
          </div>
          <div className="card-body table-scroll">
            <table className="table accuracy-table">
              <thead>
                <tr>
                  <th>Target</th>
                  <th className="num-col">Files</th>
                  <th className="num-col">Compiled</th>
                  <th className="num-col">Written in text</th>
                  <th className="num-col">No text of own</th>
                  <th className="num-col">Instance args visible</th>
                  <th className="num-col">Depend on sorry: Lean / text</th>
                </tr>
              </thead>
              <tbody>
                {data.targets.map((t) => (
                  <tr key={t.module}>
                    <td>
                      <div className="acc-target">{t.label}</div>
                      <div className="acc-why">{t.why}</div>
                    </td>
                    <td className="num">{fmt(t.files)}</td>
                    <td className="num">{fmt(t.compiled)}</td>
                    <td className="num">{pct(t.matched, t.compiled)}</td>
                    <td className="num">{fmt(t.compiledOnly.count)}</td>
                    <td className="num">{pct(t.instances.textFound, t.instances.compiled)}</td>
                    <td className="num">
                      {t.sorry.dependsCompiled} / {t.sorry.dependsFoundByTextFollowing}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="accuracy-findings">
          <section className="card" aria-labelledby="f1-h">
            <div className="card-head">
              <h2 id="f1-h">Declarations with no text of their own</h2>
            </div>
            <div className="card-body">
              <p className="acc-lead">
                {fmt(noText)} of Lean&apos;s declarations are not written anywhere as <code>theorem</code> or <code>def</code>, so a text
                reader cannot list them. In the other direction, only {textOnly} written declarations had no compiled counterpart.
              </p>
              <ul className="acc-causes">
                {CAUSES.map((c) => {
                  const n = sum((t) => t.compiledOnly[c.key].count);
                  // The example comes from the target where this cause is most common.
                  const top = [...data.targets].sort((a, b) => b.compiledOnly[c.key].count - a.compiledOnly[c.key].count)[0];
                  const ex = top?.compiledOnly[c.key].examples[0];
                  return (
                    <li key={c.key}>
                      <span className="acc-count num">{fmt(n)}</span>
                      <span>
                        <span className="acc-cause">{c.label}</span>
                        <span className="acc-why">
                          {c.text}
                          {ex ? (
                            <>
                              {" "}
                              E.g. <code>{ex.replace(/^.*\./, "")}</code>.
                            </>
                          ) : null}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </section>

          <section className="card" aria-labelledby="f2-h">
            <div className="card-head">
              <h2 id="f2-h">Assumptions hide in variable lines</h2>
            </div>
            <div className="card-body prose">
              <p>
                Of the {fmt(instC)} instance arguments Lean elaborated for declarations both readers saw, only {pct(instT, instC)} are written
                in the declaration itself. The rest come from <code>variable [Group G]</code> lines higher up in the file, which someone
                reading one theorem does not see. This is why the hidden-assumptions card uses Lean&apos;s list whenever a report exists.
              </p>
              {instEx.length > 0 && (
                <ul className="acc-examples">
                  {instEx.map((x) => (
                    <li key={x.name}>
                      <code>{x.name.replace(/^.*\./, "")}</code> takes <code>{x.compiled.join(" ")}</code>,{" "}
                      {x.text ? `${x.text} written in it` : "none written in it"}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <section className="card" aria-labelledby="f3-h">
            <div className="card-head">
              <h2 id="f3-h">Where sorry is written, both agree</h2>
            </div>
            <div className="card-body prose">
              <p>
                On every one of the {fmt(matched)} declarations both readers saw, they agree on whether <code>sorry</code> is written in it
                ({writtenC} are). Only {withSorry.map((t) => t.label).join(", ") || "none of the targets"} contains any: {depends} declarations
                depend on <code>sorry</code>, and following names through the file finds {follow}.
              </p>
              <p>
                Mathlib and CSLib contain no <code>sorry</code>, so this benchmark cannot show one reached through another file. The seven{" "}
                <Link href="/paste">case studies</Link> and the <Link href="/report#audit-h">#audit</Link> tests cover that case.
              </p>
            </div>
          </section>

          <section className="card" aria-labelledby="f4-h">
            <div className="card-head">
              <h2 id="f4-h">It found a bug in the export</h2>
            </div>
            <div className="card-body prose">
              <p>
                Lean stores a <code>private</code> theorem under an internal name, and the export used to skip internal names. So{" "}
                {fmt(privateDecls)} private declarations in these targets were missing from reports, and a <code>sorry</code> in a private
                helper was blamed on the theorem that used it. The export and <code>#audit</code> now read the name as written; every report
                made since includes them.
              </p>
            </div>
          </section>
        </div>

        <section className="card" aria-labelledby="repro-h" style={{ marginTop: 16 }}>
          <div className="card-head">
            <h2 id="repro-h">Run it yourself</h2>
          </div>
          <div className="card-body prose">
            <p>
              The script is <code>bench/benchmark.mjs</code> in the repository. Point it at a Lake project that has the targets built; it runs
              the export and the text parser and writes the numbers on this page.
            </p>
            <CopyCode code="node --experimental-strip-types bench/benchmark.mjs ../my-lake-project" label="Run the benchmark" />
          </div>
        </section>
      </div>
    </Shell>
  );
}
