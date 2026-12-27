"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { SignInButton } from "@/components/SignIn";
import {
  abilityShift,
  aidUse,
  byFamiliarity,
  featureCounts,
  pairedComparison,
  reasonCounts,
  summaryOf,
  toCsv,
  wilson,
  type ConditionStats,
  type StudySummary,
} from "@/lib/study/analysis";
import { LOCAL_RESPONSES, REASONS, STUDY_VERSION, inRound, type Aid, type StudyResponse } from "@/lib/study/items";

type Access =
  | { state: "loading" }
  | { state: "signed-out" }
  | { state: "no-database" }
  | { state: "denied"; message: string }
  | { state: "summary"; summary: StudySummary }
  | { state: "ok"; rows: StudyResponse[] };

const noSubscribe = () => () => {};
const readLocal = () => {
  try {
    return localStorage.getItem(LOCAL_RESPONSES) ?? "[]";
  } catch {
    return "[]";
  }
};

const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "–");
const fmt = (x: number | null, digits = 1) => (x === null ? "–" : x.toFixed(digits));

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function Row({ label, plain, lens, hint }: { label: string; plain: string; lens: string; hint?: string }) {
  return (
    <tr>
      <td>
        {label}
        {hint && <div className="note">{hint}</div>}
      </td>
      <td className="right num">{plain}</td>
      <td className="right num">{lens}</td>
    </tr>
  );
}

function Comparison({ plain, lens }: { plain: ConditionStats; lens: ConditionStats }) {
  return (
    <table className="table">
      <thead>
        <tr>
          <th></th>
          <th className="right">Plain code</th>
          <th className="right">Lean Lens</th>
        </tr>
      </thead>
      <tbody>
        <Row label="Judged correctly" plain={`${pct(plain.correct, plain.judged)} (${plain.correct}/${plain.judged})`} lens={`${pct(lens.correct, lens.judged)} (${lens.correct}/${lens.judged})`} />
        <Row
          label="Flawed proofs caught (sensitivity)"
          hint="Answered “Flawed” to a proof that does not prove its claim"
          plain={`${pct(plain.flawedCaught, plain.flawed)} (${plain.flawedCaught}/${plain.flawed})`}
          lens={`${pct(lens.flawedCaught, lens.flawed)} (${lens.flawedCaught}/${lens.flawed})`}
        />
        <Row
          label="Sound proofs accepted (specificity)"
          hint="Answered “Proves the claim” to a proof that does"
          plain={`${pct(plain.soundTrusted, plain.sound)} (${plain.soundTrusted}/${plain.sound})`}
          lens={`${pct(lens.soundTrusted, lens.sound)} (${lens.soundTrusted}/${lens.sound})`}
        />
        <Row label="Answered “Not sure”" hint="Counted as not right" plain={`${pct(plain.unsure, plain.judged)} (${plain.unsure}/${plain.judged})`} lens={`${pct(lens.unsure, lens.judged)} (${lens.unsure}/${lens.judged})`} />
        <Row label="Confidence when right" hint="1 to 5" plain={fmt(plain.meanConfidenceRight)} lens={fmt(lens.meanConfidenceRight)} />
        <Row label="Confidence when wrong" hint="Lower is better calibrated" plain={fmt(plain.meanConfidenceWrong)} lens={fmt(lens.meanConfidenceWrong)} />
        <Row label="Median time per proof" hint="From v6, without time the tab was hidden" plain={plain.medianSeconds === null ? "–" : `${Math.round(plain.medianSeconds)} s`} lens={lens.medianSeconds === null ? "–" : `${Math.round(lens.medianSeconds)} s`} />
      </tbody>
    </table>
  );
}

/** One measure for both conditions: a bar each, its 95% interval, and its value written beside it. */
function ChartRow({ label, hint, lens, plain }: { label: string; hint: string; lens: [number, number]; plain: [number, number] }) {
  const bar = (name: string, cls: string, [k, n]: [number, number]) => {
    const ci = wilson(k, n);
    const p = n ? k / n : 0;
    const text = n ? `${Math.round(100 * p)}% (${k}/${n})` : "–";
    return (
      <div className="cc-bar-row" key={cls}>
        <span className="cc-series">{name}</span>
        <div className="cc-track" tabIndex={0} aria-label={`${label}, ${name}: ${text}${ci ? `, 95% interval ${Math.round(100 * ci.lo)}–${Math.round(100 * ci.hi)}%` : ""}`}>
          {n > 0 && <span className={`cc-bar ${cls}`} style={{ width: `${Math.max(1, 100 * p)}%` }} />}
          {ci && <span className="cc-ci" style={{ left: `${100 * ci.lo}%`, width: `${100 * (ci.hi - ci.lo)}%` }} />}
          <span className="cc-tip" role="tooltip">
            {name}: {text}
            {ci ? ` · 95% interval ${Math.round(100 * ci.lo)}–${Math.round(100 * ci.hi)}%` : ""}
          </span>
        </div>
        <span className="cc-value num">{text}</span>
      </div>
    );
  };
  return (
    <div className="cc-group">
      <div className="cc-label">
        {label}
        <span className="note">{hint}</span>
      </div>
      {bar("Lean Lens", "cc-lens", lens)}
      {bar("Plain code", "cc-plain", plain)}
    </div>
  );
}

/** Plain code versus Lean Lens on the three measures, with 95% Wilson intervals. */
function ConditionChart({ plain, lens }: { plain: ConditionStats; lens: ConditionStats }) {
  return (
    <figure className="cc" aria-label="Share judged correctly, with Lean Lens and with plain code">
      <div className="cc-legend" aria-hidden="true">
        <span><i className="cc-swatch cc-lens" /> Lean Lens</span>
        <span><i className="cc-swatch cc-plain" /> Plain code</span>
        <span className="note">Thin line: 95% interval</span>
      </div>
      <ChartRow label="Judged correctly" hint="All proofs" lens={[lens.correct, lens.judged]} plain={[plain.correct, plain.judged]} />
      <ChartRow label="Flawed proofs caught" hint="Sensitivity: “Flawed” on a flawed proof" lens={[lens.flawedCaught, lens.flawed]} plain={[plain.flawedCaught, plain.flawed]} />
      <ChartRow label="Sound proofs accepted" hint="Specificity: “Proves the claim” on a sound proof" lens={[lens.soundTrusted, lens.sound]} plain={[plain.soundTrusted, plain.sound]} />
    </figure>
  );
}

/** For researchers: did the same people do better with Lean Lens? A sign test over participants. */
function Paired({ rows }: { rows: StudyResponse[] }) {
  const { better, worse, same, p } = pairedComparison(rows);
  if (better + worse + same === 0) return null;
  return (
    <p className="cc-paired">
      Of {better + worse + same} participants, <strong>{better}</strong> did better with Lean Lens, <strong>{worse}</strong> with plain code, and{" "}
      {same} the same.{" "}
      {p === null
        ? "No one did better in either condition yet."
        : `Two-sided sign test: p = ${p < 0.001 ? "< 0.001" : p.toFixed(3)}${p < 0.05 ? ", unlikely to be chance alone." : ", which could still be chance."}`}{" "}
      <span className="note">Each person judges only two proofs per condition, so with fewer than about 20 participants read any difference, or its absence, with care.</span>
    </p>
  );
}

const AID_NAMES: Record<Aid, string> = {
  seen: "Scrolled the reading into view",
  statement: "The statement and its parts",
  findings: "Warnings and hidden assumptions",
  traps: "Places to check",
  definitions: "Definitions it relies on",
  glossary: "Glossary on a keyword",
};

const share = ([k, n]: [number, number]) => (n ? `${pct(k, n)} (${k}/${n})` : "–");

/** For researchers: the measures that need a participant's background or their per-proof details. */
function ResearcherView({ rows }: { rows: StudyResponse[] }) {
  const fam = byFamiliarity(rows);
  const reasons = reasonCounts(rows).filter((r) => r.plain.flawed + r.plain.sound + r.lens.flawed + r.lens.sound > 0);
  const aids = aidUse(rows);
  const ability = abilityShift(rows);
  return (
    <>
      <section className="card" aria-labelledby="fam-h">
        <div className="card-head">
          <h2 id="fam-h">By Lean familiarity</h2>
          <span className="note">None: never used Lean · Some: tried it or uses it</span>
        </div>
        <div className="study-table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th></th>
                <th className="right">Right, plain</th>
                <th className="right">Right, Lean Lens</th>
                <th className="right">Flaws caught, plain</th>
                <th className="right">Flaws caught, Lean Lens</th>
              </tr>
            </thead>
            <tbody>
              {fam.map((f) => (
                <tr key={f.group}>
                  <td>
                    {f.group}
                    <div className="note">
                      {f.participants} {f.participants === 1 ? "participant" : "participants"}
                    </div>
                  </td>
                  <td className="right num">{share([f.plain.correct, f.plain.judged])}</td>
                  <td className="right num">{share([f.lens.correct, f.lens.judged])}</td>
                  <td className="right num">{share([f.plain.flawedCaught, f.plain.flawed])}</td>
                  <td className="right num">{share([f.lens.flawedCaught, f.lens.flawed])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="study-results-grid">
        <section className="card" aria-labelledby="reasons-h">
          <div className="card-head">
            <h2 id="reasons-h">Reasons given for “Flawed”</h2>
            <span className="note">From v6; a right reason separates detection from a lucky guess</span>
          </div>
          {reasons.length === 0 ? (
            <div className="card-body">
              <p className="muted">No “Flawed” answers yet.</p>
            </div>
          ) : (
            <div className="study-table-scroll">
              <table className="table">
                <thead>
                  <tr>
                    <th>Reason</th>
                    <th className="right">Plain: flawed · sound</th>
                    <th className="right">Lean Lens: flawed · sound</th>
                  </tr>
                </thead>
                <tbody>
                  {reasons.map((r) => (
                    <tr key={r.tag}>
                      <td>{r.tag === "none" ? <span className="muted">No reason given</span> : REASONS[r.tag]}</td>
                      <td className="right num">
                        {r.plain.flawed} · {r.plain.sound}
                      </td>
                      <td className="right num">
                        {r.lens.flawed} · {r.lens.sound}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card" aria-labelledby="aids-h">
          <div className="card-head">
            <h2 id="aids-h">Lean Lens aids used</h2>
            <span className="note">From v6; counted without asking, on proofs judged with Lean Lens</span>
          </div>
          {aids[0].judged === 0 ? (
            <div className="card-body">
              <p className="muted">No proofs judged with Lean Lens since v6.</p>
            </div>
          ) : (
            <div className="study-table-scroll">
              <table className="table">
                <thead>
                  <tr>
                    <th>Aid</th>
                    <th className="right">Used on</th>
                    <th className="right">Right when used</th>
                    <th className="right">Right otherwise</th>
                  </tr>
                </thead>
                <tbody>
                  {aids.map((a) => (
                    <tr key={a.aid}>
                      <td>{AID_NAMES[a.aid]}</td>
                      <td className="right num">{share([a.used, a.judged])}</td>
                      <td className="right num">{share(a.rightWith)}</td>
                      <td className="right num">{share(a.rightWithout)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {ability.n > 0 && (
        <p className="note study-small">
          Self-assessed ability to judge a Lean proof (1–5), before → after: {fmt(ability.before)} → {fmt(ability.after)}, over {ability.n}{" "}
          {ability.n === 1 ? "participant" : "participants"}. The aids are observational: who points at what is not randomized.
        </p>
      )}
    </>
  );
}

/** The numbers every signed-in visitor may see: no individual response is needed to draw them. */
function SummaryView({ summary, rows }: { summary: StudySummary; rows?: StudyResponse[] }) {
  return (
    <>
      <div className="card kpis">
        <div className="kpi">
          <div className="kpi-label">Participants</div>
          <div className="kpi-value num">{summary.participants}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Correct, plain code</div>
          <div className="kpi-value num">{pct(summary.plain.correct, summary.plain.judged)}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Correct, Lean Lens</div>
          <div className="kpi-value num">{pct(summary.lens.correct, summary.lens.judged)}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Trust in Lean, before → after</div>
          <div className="kpi-value num">
            {fmt(summary.trust.before)} → {fmt(summary.trust.after)}
          </div>
          <div className="kpi-sub">Mean on a 1–5 scale</div>
        </div>
      </div>

      {summary.participants < 10 && <p className="note study-small">With fewer than ten participants, read these numbers as a description of who took part, not as evidence.</p>}

      <section className="card" aria-labelledby="cmp-h">
        <div className="card-head">
          <h2 id="cmp-h">Plain code versus Lean Lens</h2>
          <span className="note">Every participant saw both, on different proofs</span>
        </div>
        <div className="card-body">
          <ConditionChart plain={summary.plain} lens={summary.lens} />
          {rows && <Paired rows={rows} />}
        </div>
        <Comparison plain={summary.plain} lens={summary.lens} />
      </section>

      <section className="card" aria-labelledby="items-h">
        <div className="card-head">
          <h2 id="items-h">By proof and kind of flaw</h2>
        </div>
        <div className="study-table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th>Proof</th>
              <th>Proves the claim?</th>
              <th className="right">Right, plain</th>
              <th className="right">Right, Lean Lens</th>
            </tr>
          </thead>
          <tbody>
            {summary.items.map((i) => (
              <tr key={i.id}>
                <td>
                  <code>{i.id}</code>
                  <div className="note">{i.kind}</div>
                </td>
                <td>
                  <span className={`pill ${i.correct === "yes" ? "pill-positive" : "pill-negative"}`}>{i.correct === "yes" ? "Yes" : "No"}</span>
                </td>
                <td className="right num">{i.plain.n ? `${i.plain.right}/${i.plain.n}` : "–"}</td>
                <td className="right num">{i.lens.n ? `${i.lens.right}/${i.lens.n}` : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </section>
    </>
  );
}

export function StudyResults() {
  const localRaw = useSyncExternalStore(noSubscribe, readLocal, () => "[]");
  const localRows = useMemo(() => {
    try {
      const xs = JSON.parse(localRaw) as StudyResponse[];
      return Array.isArray(xs) ? xs : [];
    } catch {
      return [];
    }
  }, [localRaw]);

  // Researchers (checked by the server in the database) see every response; any other signed-in
  // visitor sees the summary, which holds no individual response.
  const [access, setAccess] = useState<Access>({ state: "loading" });
  useEffect(() => {
    let live = true;
    (async () => {
      let next: Access;
      try {
        const res = await fetch("/api/study/results", { cache: "no-store" });
        const body = (await res.json().catch(() => ({}))) as { rows?: StudyResponse[]; error?: string };
        if (res.ok) next = { state: "ok", rows: body.rows ?? [] };
        else if (res.status === 401) next = { state: "signed-out" };
        else if (res.status === 503) next = { state: "no-database" };
        else if (res.status === 403) {
          const s = await fetch("/api/study/summary", { cache: "no-store" });
          const sb = (await s.json().catch(() => ({}))) as { summary?: StudySummary; error?: string };
          next = s.ok && sb.summary ? { state: "summary", summary: sb.summary } : { state: "denied", message: sb.error ?? "Could not load the results." };
        } else next = { state: "denied", message: body.error ?? "Could not load the responses." };
      } catch {
        next = { state: "denied", message: "Could not reach the server." };
      }
      if (live) setAccess(next);
    })();
    return () => {
      live = false;
    };
  }, []);

  // Answers kept on this device are shown only once access is settled: to researchers, or on a
  // development server with no database.
  const remote = access.state === "ok" ? access.rows : null;
  const showLocal = access.state === "ok" || access.state === "no-database";
  const visibleLocal = useMemo(() => (showLocal ? localRows : []), [showLocal, localRows]);

  // Server rows and rows kept on this device, each response once.
  const everyRow = useMemo(() => {
    const byId = new Map<string, StudyResponse>();
    for (const r of [...(remote ?? []), ...visibleLocal]) if (!byId.has(r.id)) byId.set(r.id, r);
    return [...byId.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  }, [remote, visibleLocal]);

  // Only the round that was sent out counts, unless a researcher asks for the pilots too.
  const [pilots, setPilots] = useState(false);
  const rows = useMemo(() => (pilots ? everyRow : everyRow.filter(inRound)), [pilots, everyRow]);
  const left = everyRow.length - everyRow.filter(inRound).length;

  const features = featureCounts(rows);
  const missing = rows.filter((r) => r.after.missing).map((r) => ({ id: r.id, role: r.about.role, text: r.after.missing }));

  return (
    <div className="study-results">
      <div className="card study-token">
        <div className="card-body">
          {access.state === "loading" && <p className="note">Checking access…</p>}
          {access.state === "signed-out" && (
            <>
              <p className="note">Sign in with your Google account to see a summary of the results. Individual responses are visible only to the study&apos;s researchers.</p>
              <SignInButton className="btn btn-primary">Sign in with Google</SignInButton>
            </>
          )}
          {access.state === "denied" && (
            <p className="notice" role="alert">
              {access.message}
            </p>
          )}
          {access.state === "no-database" && <p className="note">No database is set up on this server; only answers saved on this device are shown.</p>}
          {access.state === "ok" && (
            <p className="note">
              {access.rows.length} from the server, {localRows.length} saved on this device.
            </p>
          )}
          {access.state === "summary" && (
            <p className="note">You see the summary. Individual responses, background answers and comments are visible only to the study&apos;s researchers.</p>
          )}
        </div>
      </div>

      {access.state === "summary" &&
        (access.summary.participants === 0 ? <p className="muted study-empty">No responses yet.</p> : <SummaryView summary={access.summary} />)}

      {showLocal && left > 0 && (
        <label className="study-check study-pilots">
          <input type="checkbox" checked={pilots} onChange={(e) => setPilots(e.target.checked)} />
          <span>
            Include {left} earlier {left === 1 ? "response" : "responses"} from before this round ({STUDY_VERSION})
          </span>
        </label>
      )}

      {!showLocal ? null : rows.length === 0 ? (
        <p className="muted study-empty">No responses yet.</p>
      ) : (
        <>
          <SummaryView summary={summaryOf(rows)} rows={rows} />
          <ResearcherView rows={rows} />

          <div className="study-results-grid">
            <section className="card" aria-labelledby="feat-h">
              <div className="card-head">
                <h2 id="feat-h">What helped</h2>
              </div>
              <div className="card-body">
                {features.length === 0 ? (
                  <p className="muted">Nobody chose a feature yet.</p>
                ) : (
                  <ul className="study-bars">
                    {features.map((f) => (
                      <li key={f.feature}>
                        <span>{f.feature}</span>
                        <span className="study-bar" style={{ width: `${(100 * f.count) / rows.length}%` }} />
                        <span className="num muted">{f.count}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            <section className="card" aria-labelledby="missing-h">
              <div className="card-head">
                <h2 id="missing-h">What is still missing</h2>
                <span className="note">{missing.length} answers</span>
              </div>
              <div className="card-body">
                {missing.length === 0 ? (
                  <p className="muted">No answers yet.</p>
                ) : (
                  <ul className="study-quotes">
                    {missing.map((m) => (
                      <li key={m.id}>
                        <p>{m.text}</p>
                        <span className="note">{m.role || "No role given"}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </div>

          <div className="study-actions">
            <button type="button" className="btn btn-primary" onClick={() => download(`lean-lens-study-${today()}.csv`, toCsv(rows), "text/csv;charset=utf-8")}>
              Download CSV
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => download(`lean-lens-study-${today()}.json`, JSON.stringify(rows, null, 2), "application/json")}
            >
              Download JSON
            </button>
            <span className="note">One CSV row per judged proof.</span>
          </div>
        </>
      )}
    </div>
  );
}

/** Date for export file names; read on click, never during render (prerender-safe). */
function today(): string {
  return new Date().toISOString().slice(0, 10);
}
