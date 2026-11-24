import Link from "next/link";
import { Suspense } from "react";
import { getSaved, isWatching } from "@/app/actions";
import { githubBlobUrl } from "@/lib/github";
import { codeLinks } from "@/lib/links";
import { hasInformal, informalFor } from "@/lib/informal";
import { ruleStatement } from "@/lib/lean/latex";
import { proofOutline } from "@/lib/lean/outline";
import type { Decl } from "@/lib/lean/parse";
import { analyzeDecl, moduleFile, variablesInScope, type FileContext, type RepoSnapshot } from "@/lib/repo";
import { firstSentence, statusOf, type Status } from "@/lib/status";
import { nonStandardAxioms, verifiedFileFor } from "@/lib/verified";
import { DeclReader } from "./DeclReader";
import { Doc, Inline } from "./Doc";
import { FileFinder } from "./FileFinder";
import { ExternalIcon, StatusMark } from "./icons";
import { DepMap, type MapNode } from "./DepMap";
import { FileReader, type ReaderCard } from "./FileReader";
import { MathText } from "./MathText";
import { NotesCard, SaveButton, ShareButton, WatchButton } from "./PersonalTools";

export interface SharedNote {
  note: string;
  author_name: string;
  line_from: number | null;
  line_to: number | null;
  created_at: string;
}

const fmtDate = (iso: string) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");

function Pill({ s }: { s: Status }) {
  return (
    <span style={{ whiteSpace: "nowrap" }}>
      <span className={`pill pill-${s.tone}`}>{s.label}</span>
      <span className="source-tag">{s.source === "Lean" ? "Lean" : "text"}</span>
    </span>
  );
}

function fileHref(snapshot: RepoSnapshot, path: string, decl?: string) {
  const q = new URLSearchParams({ ref: snapshot.sha, file: path });
  if (decl) q.set("decl", decl);
  return `/${snapshot.info.owner}/${snapshot.info.repo}?${q}`;
}

function Crumbs({ snapshot, path, decl }: { snapshot: RepoSnapshot; path?: string; decl?: string }) {
  const { info, sha } = snapshot;
  return (
    <nav className="crumbs" aria-label="Breadcrumb">
      <Link href={`/${info.owner}/${info.repo}?ref=${sha}`}>
        {info.owner}/{info.repo}
      </Link>
      {path && (
        <>
          <span aria-hidden="true">/</span>
          {decl ? <Link href={fileHref(snapshot, path)}>{path}</Link> : <span>{path}</span>}
        </>
      )}
    </nav>
  );
}

/* ---------------- Repository overview ---------------- */

export function RepoOverview({ snapshot }: { snapshot: RepoSnapshot }) {
  const { info, sha, tree, report, ref } = snapshot;
  const files = tree.leanFiles.map((f) => ({
    path: f.path,
    kb: f.size / 1024,
    verified: !!verifiedFileFor(report?.report, f.path, f.sha),
  }));
  const covered = files.filter((f) => f.verified).length;
  const reportLine = report
    ? `Lean's report covers ${covered} of ${files.length} files at this commit.`
    : "There is no report from Lean, so every label here comes from reading the text.";

  return (
    <>
      <Crumbs snapshot={snapshot} />
      <div className="title-row">
        <div>
          <h1 className="title">{info.repo}</h1>
          <p className="finding">
            {info.description ? <>{info.description}<span className="sep">·</span></> : null}
            {reportLine}
          </p>
        </div>
        <div className="actions">
          <Suspense fallback={null}>
            <RepoPersonal owner={info.owner} repo={info.repo} />
          </Suspense>
          <a className="btn btn-secondary" href={`${info.htmlUrl}/tree/${sha}`} target="_blank" rel="noreferrer">
            On GitHub <ExternalIcon />
          </a>
        </div>
      </div>
      <div className="stack">
        <section className="card kpis" aria-label="Repository facts">
          <div className="kpi">
            <div className="kpi-label">Lean files</div>
            <div className="kpi-value">{files.length.toLocaleString("en-US")}</div>
            {tree.truncated && <div className="kpi-sub">GitHub cut the list short</div>}
          </div>
          <div className="kpi">
            <div className="kpi-label">Lean version</div>
            <div className="kpi-value small">{tree.toolchain?.replace(/^leanprover\/lean4:/, "") ?? "–"}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Report from Lean</div>
            <div className="kpi-value small">{report ? `${covered} files` : "None"}</div>
            {report && (
              <div className="kpi-sub">
                Built at <code>{report.report.commit.slice(0, 7)}</code>
                {report.source === "bundled" ? ", kept by Lean Lens" : ""}
              </div>
            )}
          </div>
          <div className="kpi">
            <div className="kpi-label">Commit</div>
            <div className="kpi-value small">
              <code style={{ fontSize: 16 }}>{sha.slice(0, 7)}</code>
            </div>
            <div className="kpi-sub">{ref === sha ? "pinned" : ref}</div>
          </div>
        </section>
        {files.length === 0 ? (
          <section className="card">
            <div className="card-head">
              <h2>Lean files</h2>
            </div>
            <div className="card-body">
              <div className="empty">This repository has no .lean files at this commit.</div>
            </div>
          </section>
        ) : (
          <section className="card" aria-labelledby="files-h">
            <FileFinder files={files} base={`/${info.owner}/${info.repo}`} sha={sha} />
          </section>
        )}
      </div>
    </>
  );
}

/* ---------------- One file: the declaration ledger ---------------- */

export type FileTab = "read" | "list" | "map";

export async function FileView({ snapshot, ctx, tab, share }: { snapshot: RepoSnapshot; ctx: FileContext; tab: FileTab; share?: SharedNote | null }) {
  const { info, sha } = snapshot;
  const { parsed, verified, file } = ctx;
  const vmap = new Map(verified?.decls.map((d) => [d.name, d]) ?? []);
  const rows = parsed.decls.map((d) => ({ d, s: statusOf(d, vmap.get(d.fullName) ?? null, (parsed.stray ?? []).length > 0) }));
  const props = rows.filter((r) => ["theorem", "lemma"].includes(r.d.kind)).length;
  const defs = rows.filter((r) => !["theorem", "lemma", "example"].includes(r.d.kind)).length;
  const gaps = rows.filter((r) => r.s.tone === "negative");
  const reportForRepo = snapshot.report?.report.files.find((f) => f.path === file.path);
  const reportState = verified ? "matches" : reportForRepo ? "stale" : "none";
  const name = file.path.split("/").pop()!;

  const finding =
    (parsed.stray ?? []).length > 0 && !verified
      ? `${rows.length} declarations, but the file has text that is not Lean, so it likely does not build.`
      : gaps.length > 0
      ? `${gaps.length} of ${rows.length} declarations ${gaps.length === 1 ? "has" : "have"} a gap: ${gaps
          .slice(0, 3)
          .map((g) => g.d.name)
          .join(", ")}${gaps.length > 3 ? ", …" : ""}.`
      : verified
        ? `Lean checked all ${rows.length} declarations in this file; none uses sorry.`
        : `No sorry is written in this file's ${rows.length} declarations. Lean has not been run on it here.`;

  return (
    <>
      <Crumbs snapshot={snapshot} path={file.path} />
      <div className="title-row">
        <div>
          <h1 className="title">{name}</h1>
          <p className="finding">{finding}</p>
        </div>
        <div className="actions">
          <Suspense fallback={null}>
            <FilePersonal snapshot={snapshot} path={file.path} />
          </Suspense>
          {gaps[0] && (
            <Link className="btn btn-primary" href={fileHref(snapshot, file.path, gaps[0].d.fullName)}>
              Open the first gap
            </Link>
          )}
          <a className="btn btn-secondary" href={githubBlobUrl(info.owner, info.repo, sha, file.path)} target="_blank" rel="noreferrer">
            On GitHub <ExternalIcon />
          </a>
        </div>
      </div>

      <div className="stack">
        {share && <ShareBanner share={share} />}
        <StrayNotice stray={(parsed.stray ?? [])} />
        <section className="card kpis" aria-label="File facts">
          <div className="kpi">
            <div className="kpi-label">Theorems and lemmas</div>
            <div className="kpi-value">{props}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Definitions</div>
            <div className="kpi-value">{defs}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">With a gap</div>
            <div className="kpi-value" style={gaps.length ? { color: "var(--negative)" } : undefined}>
              {gaps.length}
            </div>
            <div className="kpi-sub">sorry, admit or a sorry below</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Report from Lean</div>
            <div className="kpi-value small">{reportState === "matches" ? "This file" : reportState === "stale" ? "Older version" : "None"}</div>
            <div className="kpi-sub">
              {reportState === "matches"
                ? `built at ${snapshot.report!.report.commit.slice(0, 7)}`
                : reportState === "stale"
                  ? "the file changed since; not used"
                  : "labels come from the text"}
            </div>
          </div>
        </section>

        <nav className="tabs" aria-label="File views">
          {(
            [
              ["read", "Read side by side"],
              ["list", "Declarations"],
              ["map", "Map"],
            ] as const
          ).map(([k, label]) => (
            <Link key={k} href={`${fileHref(snapshot, file.path)}${k === "read" ? "" : `&view=${k}`}`} className="tab" aria-current={tab === k ? "page" : undefined}>
              {label}
            </Link>
          ))}
        </nav>

        {tab === "read" && (
          <FileReader
            informal={hasInformal(info.owner, info.repo) ? await informalFor(rows.map((r) => r.d.fullName)) : {}}
            owner={info.owner}
            repo={info.repo}
            sha={sha}
            path={file.path}
            text={ctx.text}
            links={codeLinks(snapshot, ctx, ctx.text)}
            marked={share?.line_from ? { from: share.line_from, to: share.line_to ?? share.line_from } : null}
            cards={rows.map(({ d, s }): ReaderCard => ({
              fullName: d.fullName,
              name: d.name,
              kind: d.kind,
              startLine: d.startLine,
              endLine: d.endLine,
              href: fileHref(snapshot, file.path, d.fullName),
              status: { label: s.label, tone: s.tone, source: s.source },
              fallback: d.doc ? firstSentence(d.doc, 220) : d.type ? d.type.replace(/\s+/g, " ").slice(0, 220) : "",
              math: ruleStatement(d.kind, d.name, d.binders, d.type).statement,
            }))}
          />
        )}

        {tab === "map" && <FileMap snapshot={snapshot} ctx={ctx} rows={rows} />}

        {tab === "list" && (
        <div className="grid-main">
          <section className="card" aria-labelledby="decls-h">
            <div className="card-head">
              <h2 id="decls-h">Declarations</h2>
              <span className="note num">{rows.length} in source order</span>
            </div>
            {rows.length === 0 ? (
              <div className="card-body">
                <div className="empty">No theorem, lemma or definition was found in this file. It may only import other files.</div>
              </div>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th className="right">Line</th>
                    <th>Declaration</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ d, s }) => (
                    <tr key={d.fullName + d.startLine} className="rowlink">
                      <td className="right num muted" style={{ width: 56 }}>
                        {d.startLine}
                      </td>
                      <td>
                        <Link href={fileHref(snapshot, file.path, d.fullName)} className="decl-name">
                          {d.name}
                        </Link>
                        <span className="decl-kind"> · {d.kind}</span>
                        {d.doc ? (
                          <div className="decl-doc">
                            <Inline text={firstSentence(d.doc)} />
                          </div>
                        ) : d.type ? (
                          <div className="decl-type" style={{ marginTop: 2 }}>
                            {d.type.replace(/\s+/g, " ")}
                          </div>
                        ) : null}
                      </td>
                      <td style={{ width: 1 }}>
                        <Pill s={s} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <div className="stack">
            {parsed.moduleDoc && (
              <section className="card" aria-labelledby="about-h">
                <div className="card-head">
                  <h2 id="about-h">The author&apos;s summary</h2>
                </div>
                <div className="card-body">
                  <Doc text={parsed.moduleDoc} max={1100} />
                </div>
              </section>
            )}
            <section className="card" aria-labelledby="imports-h">
              <div className="card-head">
                <h2 id="imports-h">Imports</h2>
                <span className="note num">{parsed.imports.length}</span>
              </div>
              <div className="card-body" style={{ paddingTop: 4 }}>
                {parsed.imports.length === 0 ? (
                  <div className="empty">This file imports nothing.</div>
                ) : (
                  <ul className="list-plain">
                    {parsed.imports.slice(0, 14).map((m) => {
                      const f = moduleFile(snapshot.tree, m);
                      return (
                        <li key={m} style={{ overflowWrap: "anywhere" }}>
                          {f ? (
                            <Link href={fileHref(snapshot, f.path)}>
                              <code>{m}</code>
                            </Link>
                          ) : (
                            <code className="muted">{m}</code>
                          )}
                        </li>
                      );
                    })}
                    {parsed.imports.length > 14 && <li className="muted">and {parsed.imports.length - 14} more</li>}
                  </ul>
                )}
                <p className="muted" style={{ fontSize: 12, margin: "8px 0 0" }}>
                  Grey modules come from dependencies such as Mathlib; Lean Lens does not open them.
                </p>
              </div>
            </section>
          </div>
        </div>
        )}
      </div>
    </>
  );
}

/** Text at the top level that is not Lean: the file very likely fails to compile. */
function StrayNotice({ stray }: { stray: { line: number; text: string }[] }) {
  if (!stray.length) return null;
  return (
    <div className="notice" role="note" style={{ fontSize: 13 }}>
      <strong>This file probably does not compile.</strong> Line {stray[0].line} starts with text that is not Lean: “{stray[0].text}”
      {stray.length > 1 ? ` (and ${stray.length - 1} more line${stray.length > 2 ? "s" : ""})` : ""}. A comment may have lost its opening{" "}
      <code>/--</code>. Only Lean can say for sure.
    </div>
  );
}

/* ---------------- One declaration ---------------- */

export async function DeclView({
  snapshot,
  ctx,
  decl,
  share,
  generated,
}: {
  snapshot: RepoSnapshot;
  ctx: FileContext;
  decl: Decl;
  share?: SharedNote | null;
  /** The name that was asked for, when it is generated from this declaration (e.g. by @[to_additive]). */
  generated?: string | null;
}) {
  const { info, sha } = snapshot;
  const { file, verified, parsed } = ctx;
  const v = verified?.decls.find((x) => x.name === decl.fullName) ?? null;
  const status = statusOf(decl, v, (parsed.stray ?? []).length > 0);
  const analysis = analyzeDecl(ctx, decl);
  const vars = variablesInScope(parsed, decl);
  const idx = parsed.decls.indexOf(decl);
  const prev = parsed.decls[idx - 1];
  const next = parsed.decls[idx + 1];
  const reportForFile = snapshot.report?.report.files.find((f) => f.path === file.path);

  type Check = { tone: Status["tone"]; title: string; detail: React.ReactNode };
  const checks: Check[] = [];

  // 1. What Lean says.
  if (v) {
    const extra = nonStandardAxioms(v.axioms);
    checks.push(
      v.sorry
        ? { tone: "negative", title: "Lean: depends on sorry", detail: "sorryAx is among its axioms, so something in it or under it is unproved." }
        : extra.length
          ? { tone: "warning", title: `Lean: uses ${extra.join(", ")}`, detail: "An axiom beyond Lean's standard three. Read what it assumes." }
          : {
              tone: ["theorem", "lemma", "example"].includes(decl.kind) ? "positive" : "neutral",
              title: "Lean: no sorry, standard axioms only",
              detail: v.axioms.length ? `Axioms: ${v.axioms.join(", ")}.` : "It uses no axioms at all.",
            },
    );
  } else {
    checks.push({
      tone: "neutral",
      title: reportForFile ? "Lean's report is for an older version" : "Not checked by Lean here",
      detail: reportForFile ? (
        "The file changed after the report was built, so it is not used."
      ) : (
        <>
          The labels below come from reading the text.{" "}
          <Link href="/about#verified" style={{ textDecoration: "underline", textUnderlineOffset: 2 }}>
            Add a report
          </Link>
        </>
      ),
    });
  }

  if (!v && (parsed.stray ?? []).length)
    checks.push({
      tone: "warning",
      title: "The file probably does not compile",
      detail: `Line ${(parsed.stray ?? [])[0].line} is not Lean code (“${(parsed.stray ?? [])[0].text.slice(0, 40)}…”). Until it builds, nothing in this file is proved.`,
    });

  // 2. What is written here.
  const written = decl.flags.filter((f) => f.kind === "sorry" || f.kind === "admit");
  checks.push(
    written.length
      ? { tone: "negative", title: `${written[0].kind} written at line ${written.map((f) => f.line).join(", ")}`, detail: "This part of the proof is missing." }
      : { tone: "neutral", title: "No sorry or admit written here", detail: "Checked in the code, with comments and strings ignored." },
  );

  // 3. What is written below it, in this repository.
  if (analysis.sorryBelow.length)
    checks.push({
      tone: "negative",
      title: `Relies on ${analysis.sorryBelow.length} declaration${analysis.sorryBelow.length > 1 ? "s" : ""} with sorry`,
      detail: (
        <>
          {analysis.sorryBelow.slice(0, 4).map((s, i) => (
            <span key={s.decl.fullName}>
              {i > 0 && ", "}
              <Link href={fileHref(snapshot, s.decl.path, s.decl.fullName)} style={{ textDecoration: "underline", textUnderlineOffset: 2 }}>
                <code>{s.decl.name}</code>
              </Link>
            </span>
          ))}
          . Found by following names through this file and its imports in the repository.
        </>
      ),
    });
  else if (analysis.uses.length)
    checks.push({
      tone: "neutral",
      title: `Uses ${analysis.uses.length} declaration${analysis.uses.length > 1 ? "s" : ""} from this repository`,
      detail: "None of them has sorry written in it, as far as names can be followed in the text.",
    });

  const native = decl.flags.find((f) => f.kind === "native_decide");
  if (native)
    checks.push({ tone: "warning", title: `native_decide at line ${native.line}`, detail: "Trusts the compiler: adds the axiom Lean.ofReduceBool." });
  if (decl.kind === "axiom") checks.push({ tone: "warning", title: "This is an axiom", detail: "It is assumed, not proved. Everything that uses it inherits the assumption." });
  if (vars.length)
    checks.push({
      tone: "neutral",
      title: `${vars.length} variable line${vars.length > 1 ? "s" : ""} in scope`,
      detail: (
        <>
          These add arguments that the statement does not show:
          {vars.map((t, i) => (
            <code key={i} style={{ display: "block", marginTop: 4, fontSize: 12, overflowWrap: "anywhere" }}>
              {t.replace(/\s+/g, " ")}
            </code>
          ))}
        </>
      ),
    });

  const hasProof = decl.proofStyle === "tactic" || decl.proofStyle === "term";
  // Made by rules and by people, before any AI: the statement, the outline, Mathlib's own description.
  const rules = ruleStatement(decl.kind, decl.name, decl.binders, decl.type);
  const bodyLine = decl.startLine + (decl.source.slice(0, decl.bodyOffset).match(/\n/g)?.length ?? 0);
  const outline = hasProof ? proofOutline(decl.source.slice(decl.bodyOffset), bodyLine, analysis.uses.map((u) => u.fullName)) : [];
  const informal = hasInformal(info.owner, info.repo) ? ((await informalFor([decl.fullName]))[decl.fullName] ?? null) : null;

  return (
    <>
      <Crumbs snapshot={snapshot} path={file.path} decl={decl.fullName} />
      <div className="title-row">
        <div style={{ minWidth: 0 }}>
          <h1 className="title">
            <code>{decl.name}</code>
          </h1>
          <p className="finding" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <Pill s={status} />
            <span>{status.detail}</span>
          </p>
        </div>
        <div className="actions">
          <Suspense fallback={null}>
            <DeclPersonal snapshot={snapshot} path={file.path} decl={decl} />
          </Suspense>
          <a className="btn btn-secondary" href={githubBlobUrl(info.owner, info.repo, sha, file.path, decl.startLine)} target="_blank" rel="noreferrer">
            Line {decl.startLine} on GitHub <ExternalIcon />
          </a>
        </div>
      </div>

        {generated && (
          <p className="notice" role="note" style={{ marginBottom: 12 }}>
            <code>{generated}</code> is not written in this file. Mathlib generates it from this declaration with{" "}
            <code>@[to_additive]</code>, which turns the multiplicative statement into the additive one (products become sums, 1 becomes 0).
          </p>
        )}
        {share && (
          <div style={{ marginBottom: 12 }}>
            <ShareBanner share={share} />
          </div>
        )}
        <DeclReader
          rules={rules}
          outline={outline}
          informal={informal}
          doc={decl.doc}
          links={codeLinks(snapshot, ctx, decl.source)}
          marked={share?.line_from ? { from: share.line_from, to: share.line_to ?? share.line_from } : null}
          owner={info.owner}
          repo={info.repo}
          sha={sha}
          path={file.path}
          decl={{
            fullName: decl.fullName,
            kind: decl.kind,
            source: decl.source,
            startLine: decl.startLine,
            bodyOffset: hasProof ? decl.bodyOffset : decl.source.length,
            hasProof,
          }}
          rail={
            <>
          <section className="card" aria-labelledby="trust-h">
            <div className="card-head">
              <h2 id="trust-h">Trust</h2>
              <span className="note">{v ? "from Lean and the text" : "from the text"}</span>
            </div>
            <div className="card-body" style={{ paddingTop: 2 }}>
              <ul className="checks">
                {checks.map((c, i) => (
                  <li className="check" key={i}>
                    <StatusMark tone={c.tone} />
                    <div>
                      <div className="check-title">{c.title}</div>
                      <div className="check-detail">{c.detail}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </section>
          <Suspense fallback={null}>
            <DeclNotes owner={info.owner} repo={info.repo} path={file.path} decl={decl.fullName} />
          </Suspense>
          {decl.doc && (
            <section className="card" aria-labelledby="doc-h">
              <div className="card-head">
                <h2 id="doc-h">The author&apos;s description</h2>
              </div>
              <div className="card-body">
                <Doc text={decl.doc} max={900} />
              </div>
            </section>
          )}
          <nav className="card" aria-label="Neighbouring declarations" style={{ padding: "12px var(--pad)", display: "flex", justifyContent: "space-between", gap: 12 }}>
            {prev ? (
              <Link href={fileHref(snapshot, file.path, prev.fullName)} style={{ minWidth: 0 }}>
                <div className="muted" style={{ fontSize: 12 }}>Previous</div>
                <div className="decl-name">{prev.name}</div>
              </Link>
            ) : (
              <span />
            )}
            {next ? (
              <Link href={fileHref(snapshot, file.path, next.fullName)} style={{ textAlign: "right", minWidth: 0 }}>
                <div className="muted" style={{ fontSize: 12 }}>Next</div>
                <div className="decl-name">{next.name}</div>
              </Link>
            ) : (
              <span />
            )}
          </nav>
            </>
          }
          below={
            <>
          <section className="card" aria-labelledby="read-h">
            <div className="card-head">
              <h2 id="read-h">Read these first</h2>
              <span className="note num">{analysis.readFirst.length}</span>
            </div>
            <div className="card-body" style={{ paddingTop: 4 }}>
              {analysis.readFirst.length === 0 ? (
                <p className="muted" style={{ margin: "6px 0 0", fontSize: 13 }}>
                  The statement uses no definition from this repository.
                </p>
              ) : (
                <ul className="list-plain">
                  {analysis.readFirst.map((r) => (
                    <li key={r.decl.fullName}>
                      <Link href={fileHref(snapshot, r.decl.path, r.decl.fullName)} className="decl-name">
                        {r.decl.name}
                      </Link>
                      <span className="decl-kind"> · {r.decl.kind}</span>
                      <div className="dep-via">
                        {r.decl.path === file.path ? `line ${r.decl.line}` : `${r.decl.path}, line ${r.decl.line}`}
                        {r.via ? ` · used by ${r.via.split(".").pop()}` : " · in the statement"}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {analysis.outside.length > 0 && (
                <>
                  <div className="nav-label" style={{ padding: "14px 0 6px" }}>
                    From dependencies, search on Loogle
                  </div>
                  <div className="chips">
                    {analysis.outside.map((n) => (
                      <a key={n} className="chip" href={`https://loogle.lean-lang.org/?q=${encodeURIComponent(n)}`} target="_blank" rel="noreferrer">
                        {n}
                      </a>
                    ))}
                  </div>
                </>
              )}
            </div>
          </section>

          <section className="card" aria-labelledby="usedby-h">
            <div className="card-head">
              <h2 id="usedby-h">Used in this file by</h2>
              <span className="note num">{analysis.usedBy.length}</span>
            </div>
            <div className="card-body" style={{ paddingTop: 4 }}>
              {analysis.usedBy.length === 0 ? (
                <p className="muted" style={{ margin: "6px 0 0", fontSize: 13 }}>
                  Nothing later in this file uses it.
                </p>
              ) : (
                <ul className="list-plain">
                  {analysis.usedBy.slice(0, 8).map((u) => (
                    <li key={u.name}>
                      <Link href={fileHref(snapshot, file.path, u.name)} className="decl-name">
                        {u.name.split(".").pop()}
                      </Link>
                      <span className="decl-kind num"> · line {u.line}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

            </>
          }
        />
    </>
  );
}

export function ErrorPanel({ title, message, children }: { title: string; message: string; children?: React.ReactNode }) {
  return (
    <>
      <div className="title-row">
        <div>
          <h1 className="title">{title}</h1>
        </div>
      </div>
      <section className="card">
        <div className="error-box">
          <p>{message}</p>
          {children}
        </div>
      </section>
    </>
  );
}

export { fmtDate };

/* ---------------- Personal slots: read the session, so each streams in behind Suspense ---------------- */

async function RepoPersonal({ owner, repo }: { owner: string; repo: string }) {
  const [saved, watch] = await Promise.all([getSaved({ kind: "repo", owner, repo }), isWatching(owner, repo)]);
  return (
    <>
      <WatchButton owner={owner} repo={repo} initial={watch.watching} signedIn={watch.signedIn} />
      <SaveButton item={{ kind: "repo", owner, repo }} initial={saved.saved} signedIn={saved.signedIn} />
    </>
  );
}

async function FilePersonal({ snapshot, path }: { snapshot: RepoSnapshot; path: string }) {
  const { owner, repo } = snapshot.info;
  const saved = await getSaved({ kind: "file", owner, repo, path });
  return (
    <>
      <ShareButton address={{ owner, repo, sha: snapshot.sha, path, decl: "" }} lines={{ from: 1, to: 1 }} signedIn={saved.signedIn} />
      <SaveButton item={{ kind: "file", owner, repo, path }} initial={saved.saved} signedIn={saved.signedIn} />
    </>
  );
}

async function DeclPersonal({ snapshot, path, decl }: { snapshot: RepoSnapshot; path: string; decl: Decl }) {
  const { owner, repo } = snapshot.info;
  const saved = await getSaved({ kind: "decl", owner, repo, path, decl: decl.fullName });
  return (
    <>
      <ShareButton
        address={{ owner, repo, sha: snapshot.sha, path, decl: decl.fullName }}
        lines={{ from: decl.startLine, to: decl.endLine }}
        signedIn={saved.signedIn}
      />
      <SaveButton item={{ kind: "decl", owner, repo, path, decl: decl.fullName }} initial={saved.saved} signedIn={saved.signedIn} />
    </>
  );
}

async function DeclNotes({ owner, repo, path, decl }: { owner: string; repo: string; path: string; decl: string }) {
  const item = { kind: "decl" as const, owner, repo, path, decl };
  const saved = await getSaved(item);
  return <NotesCard item={item} initialNote={saved.note} initialSaved={saved.saved} signedIn={saved.signedIn} />;
}

function ShareBanner({ share }: { share: SharedNote }) {
  return (
    <section className="share-banner" aria-label="Shared note">
      <div className="share-who">
        <strong>{share.author_name || "Someone"}</strong> shared this
        {share.line_from ? ` · lines ${share.line_from}${share.line_to && share.line_to !== share.line_from ? `–${share.line_to}` : ""} marked` : ""}
      </div>
      {share.note && (
        <div className="share-note">
          <MathText text={share.note} />
        </div>
      )}
    </section>
  );
}

/** The file's declarations as a graph of who uses whom, built from the same name-following as the trust checks. */
function FileMap({ snapshot, ctx, rows }: { snapshot: RepoSnapshot; ctx: FileContext; rows: { d: Decl; s: Status }[] }) {
  const shown = rows.filter((r) => r.d.kind !== "example").slice(0, 150);
  const inFile = new Set(shown.map((r) => r.d.fullName));
  const edges: [string, string][] = [];
  for (const { d } of shown) {
    for (const u of analyzeDecl(ctx, d).uses) if (u.path === ctx.file.path && inFile.has(u.fullName) && u.fullName !== d.fullName) edges.push([u.fullName, d.fullName]);
  }
  const nodes: MapNode[] = shown.map(({ d, s }) => ({
    id: d.fullName,
    name: d.name,
    kind: d.kind,
    href: fileHref(snapshot, ctx.file.path, d.fullName),
    tone: s.tone,
    label: s.label,
  }));
  return (
    <section className="card" aria-labelledby="map-h">
      <div className="card-head">
        <h2 id="map-h">What uses what</h2>
        <span className="note">
          {edges.length} uses among {nodes.length} declarations · point at one to see its neighbours
        </span>
      </div>
      <div className="card-body">
        <DepMap nodes={nodes} edges={edges} />
        <p className="muted" style={{ fontSize: 12, margin: "10px 0 0" }}>
          An arrow from A to B means B&apos;s statement or proof mentions A. Found by following names in the text, so a use through notation can be missed.
        </p>
      </div>
    </section>
  );
}
