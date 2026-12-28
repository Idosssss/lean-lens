import Link from "next/link";
import sim from "@/data/study-simulation.json";
import { conditionStats, featureCounts, itemStats, trustShift, wilson } from "@/lib/study/analysis";
import type { Condition, StudyResponse } from "@/lib/study/items";
import { Kpi, Table } from "./parts";

/**
 * A dry run of the study with AI participants: language models role-playing Technion MSc
 * mathematics students, shown exactly the proofs and Lean Lens readings a real participant sees.
 * Kept in its own file and section so it can never be mixed into the real responses.
 */
const rows = sim.responses as StudyResponse[];

/** What the dry run says about Lean Lens itself, read from the participants' written answers. */
const FINDINGS = [
  {
    title: "Accuracy hit the ceiling",
    text: "Every simulated student judged every proof correctly, with and without Lean Lens, so this run cannot show an accuracy effect. Real students will make mistakes; the AI ones read Lean far better than the personas claim to.",
  },
  {
    title: "A definition that can never hold was not flagged",
    text: "In the dense-integers proof the definition asks for a < b and b < a at once. All three readers found it themselves, and both who saw it with Lean Lens said the reading should have warned them.",
    fixed: "Fixed: the reading now says two conditions can never hold together, and marks every theorem that relies on such a definition.",
  },
  {
    title: "“Nothing suspicious” read as a guarantee",
    text: "On the uniform-continuity proof the reading showed ∀x ∀ε ∃δ without a warning. The reader caught it, but asked for a note when quantifiers come in a non-standard order and said the label sounded like proof of correctness.",
    fixed: "Fixed: a definition named “uniform” whose ∃ comes after a ∀ over a point now gets a warning, and so does every theorem that uses it.",
  },
];

/** Short names for the table: the claim each proof is about. */
const NAMES: Record<string, string> = {
  "two-ab": "2ab ≤ a² + b²",
  euclid: "Infinitely many primes",
  "odd-sum": "1 + 3 + … + (2n − 1) = n²",
  "even-square": "n even ⇒ n² even",
  "pinned-variable": "Primes ≡ 1 mod 4 are sums of two squares",
  "off-by-one": "The queue stays below capacity",
  "gauss-range": "1 + 2 + … + n = n(n + 1)/2",
  "uniform-continuity": "x² is uniformly continuous",
  "dense-integers": "ℤ is dense in ℝ",
  "half-cast": "n/2 + n/2 = n",
  "sin-bounded": "sin is bounded on ℝ",
  "double-uniform": "2x is uniformly continuous",
  "dense-rationals": "ℚ is dense in ℝ",
  "exists-implies": "Large primes ≡ 3 mod 4 exist",
};

function pct(k: number, n: number): string {
  const w = wilson(k, n);
  return w ? `95% interval ${Math.round(w.lo * 100)}–${Math.round(w.hi * 100)}%` : "no answers";
}

function avg(pick: (r: StudyResponse) => number): string {
  return (rows.reduce((a, r) => a + pick(r), 0) / rows.length).toFixed(1);
}

function meanConfidence(condition: Condition): string {
  const xs = rows.flatMap((r) => r.items).filter((i) => i.condition === condition);
  return xs.length ? (xs.reduce((a, i) => a + i.confidence, 0) / xs.length).toFixed(1) : "–";
}

export function SimulatedStudy() {
  const lens = conditionStats(rows, "lens");
  const plain = conditionStats(rows, "plain");
  const trust = trustShift(rows);
  const items = itemStats(rows).filter((i) => i.plain.n + i.lens.n > 0);
  const persona = new Map(sim.personas.map((p) => [p.n, p]));

  return (
    <section className="card admin-sim" aria-labelledby="sim-h">
      <div className="card-head">
        <h2 id="sim-h">
          Simulated study <span className="admin-sim-tag">AI participants, not real people</span>
        </h2>
        <span className="note">
          {rows.length} role-plays, {new Date(sim.ranAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
        </span>
      </div>
      <p className="admin-sim-lede">
        A dry run of <Link href="/study">the study</Link> before inviting real people. Each participant was a language model playing a Technion MSc
        mathematics student with a stated field and Lean experience. It saw the same four proofs as a real participant, two as plain code and two
        with Lean Lens, and answered the same questions. Use it to test the study and the tool, not as evidence about mathematicians.
      </p>

      <div className="admin-kpis admin-sim-kpis">
        <Kpi label="Right with Lean Lens" value={`${lens.correct}/${lens.judged}`} note={pct(lens.correct, lens.judged)} />
        <Kpi label="Right with plain code" value={`${plain.correct}/${plain.judged}`} note={pct(plain.correct, plain.judged)} />
        <Kpi
          label="Median time per proof"
          value={`${lens.medianSeconds ?? "–"} s · ${plain.medianSeconds ?? "–"} s`}
          note="Lean Lens · plain code, as the participants estimated it"
        />
        <Kpi label="Confidence, 1 to 5" value={`${meanConfidence("lens")} · ${meanConfidence("plain")}`} note="Lean Lens · plain code" />
      </div>

      <div className="admin-grid admin-sim-grid">
        <div>
          <h3 className="admin-sim-h3">Each proof</h3>
          <Table
            head={["Proof", "Plain code", "Lean Lens"]}
            rows={items.map((i) => [
              <span key="k" className="admin-person">
                <span className="admin-name">{NAMES[i.id] ?? i.id}</span>
                <span className="admin-dim">{i.correct === "yes" ? "Sound" : `Flawed: ${i.kind.charAt(0).toLowerCase()}${i.kind.slice(1)}`}</span>
              </span>,
              i.plain.n ? `${i.plain.right} of ${i.plain.n}` : "–",
              i.lens.n ? `${i.lens.right} of ${i.lens.n}` : "–",
            ])}
          />
        </div>
        <div>
          <h3 className="admin-sim-h3">What helped</h3>
          <Table head={["Feature", "Chosen by"]} rows={featureCounts(rows).map((f) => [f.feature, f.count])} />
          <p className="admin-sim-note">
            Trust in machine-checked proofs went from {trust.before?.toFixed(1)} to {trust.after?.toFixed(1)} out of 5. “Lean Lens made it easier”
            averaged {avg((r) => r.after.easier ?? 0)} and “I would use it” {avg((r) => r.after.wouldUse ?? 0)}, both out of 5.
          </p>
        </div>
      </div>

      <h3 className="admin-sim-h3">What it suggests</h3>
      <ol className="admin-sim-findings">
        {FINDINGS.map((f) => (
          <li key={f.title}>
            <b>{f.title}.</b> {f.text}
            {"fixed" in f && <span className="admin-sim-fixed">{f.fixed}</span>}
          </li>
        ))}
      </ol>

      <h3 className="admin-sim-h3">What they said was missing</h3>
      <ul className="admin-sim-quotes">
        {rows.map((r, i) => {
          const p = persona.get(i + 1);
          return (
            <li key={r.id}>
              <q>{r.after.missing}</q>
              <span className="admin-dim">
                {p?.field} · Lean: {p?.lean.toLowerCase()}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
