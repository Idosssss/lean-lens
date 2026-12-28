import { own } from "@/lib/lean/table";
import Link from "next/link";
import { GLOSSARY } from "@/lib/lean/glossary";
import { Suspense } from "react";
import { getSaved, isWatching } from "@/app/actions";
import { getRawFile, githubBlobUrl } from "@/lib/github";
import { codeLinksWithInformal } from "@/lib/links-informal";
import { hasInformal, informalSoon } from "@/lib/informal";
import { definitionText, ruleStatement } from "@/lib/lean/latex";
import { hiddenAssumptions } from "@/lib/lean/hidden";
import { statementTraps } from "@/lib/lean/traps";
import { cautions, definitionTypes, structureFields } from "@/lib/lean/cautions";
import { fileOverview, symbolsIn } from "@/lib/lean/overview";
import type { GuideFinding, GuidePoint } from "./GuidedCheck";
import { repoNotes, type DeclNotes } from "@/lib/notes";
import { WORKED } from "@/data/worked";
import { proofOutline } from "@/lib/lean/outline";
import { DeclKeys } from "@/components/DeclKeys";
import { PaperView } from "./PaperView";
import { paperDecls, toExplain } from "@/lib/explain";
import { savedAbout, savedDecl, savedSimple, savedSimpleAbout } from "@/lib/ai/saved";
import { mainResults, proofBatches, proofProse, sectionBlocks, splitHeader, titleAndRemark, type PaperBlock, type PaperDoc, type PaperEntry } from "@/lib/lean/paper";
import { recordTranslations } from "@/lib/gaps";
import type { Decl } from "@/lib/lean/parse";
import { analyzeDecl, getParsedFile, moduleFile, notationsInScope, refQuery, resolveToken, variablesInScope, type FileContext, type RepoSnapshot } from "@/lib/repo";
import { firstSentence, statusOf, type Status } from "@/lib/status";
import { cardReading } from "@/lib/card-reading";
import { libraryLink, mathlibDocsUrl, nameInfo, plainStatement } from "@/lib/lean/words";
import type { CodeLink } from "@/lib/links";
import { irWords, readDefinition } from "@/lib/lean/ir";
import { definitionsUsed, exactStatement, lookupIn } from "@/lib/lean/exact";
import { matchesLean, scopeOf } from "@/lib/lean/names";
import { namedFile, readmeResults } from "@/lib/lean/results";
import { axiomPath, isCompilerAxiom, nonStandardAxioms, sorryPath, verifiedDeclByName, verifiedFileFor } from "@/lib/verified";
import { CodeTip } from "./CodeTip";
import { DeclReader } from "./DeclReader";
import { Doc, Inline } from "./Doc";
import { Words } from "./Words";
import { FileFinder, type RemoteFiles } from "./FileFinder";
import { REMOTE_FILE_LIMIT, buildDirs, levelOf, soleFolder, type Level } from "@/lib/filetree";
import { ExternalIcon, StatusMark } from "./icons";
import { DepMap, type MapNode } from "./DepMap";
import { FileReader, type ReaderCard } from "./FileReader";
import { MathText } from "./MathText";
import { Tour, TourButton } from "./Tour";
import { SaveButton, ShareButton, WatchButton } from "./PersonalTools";

export interface SharedNote {
  note: string;
  author_name: string;
  line_from: number | null;
  line_to: number | null;
  created_at: string;
}

const fmtDate = (iso: string) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");

/** A status badge; a red or orange one links to the check that shows where the problem is. */
/**
 * The answer to "can I trust this?" in one line, under the theorem's name: what Lean (or the text)
 * says, then buttons to the evidence: where the sorry or axiom is, the definitions to audit, the
 * assumptions the statement does not show.
 */
function Verdict({ status, definitions, hidden, sorryAt, axiomAt }: { status: Status; definitions: number; hidden: number; sorryAt: boolean; axiomAt: boolean }) {
  const headline =
    status.source === "Lean"
      ? status.tone === "positive"
        ? "Proved by Lean"
        : status.tone === "negative"
          ? "Not proved: Lean finds sorry under it"
          : status.tone === "warning"
            ? `Checked by Lean, but ${status.label.toLowerCase()}`
            : "Accepted by Lean"
      : status.tone === "negative"
        ? "Not proved: sorry is written here"
        : status.tone === "warning"
          ? status.label === "File may not build" ? "The file may not build" : "Read with care: it assumes something"
          : "Not checked by Lean yet";
  return (
    <div className={`verdict verdict-${status.tone}`}>
      <StatusMark tone={status.tone} />
      <div className="verdict-text">
        <div className="verdict-head">
          {/* The headline already names Lean ("Proved by Lean"), so the tag says where that came from. */}
          {headline} <span className="source-tag">from {status.source === "Lean" ? "Lean's report" : "the text"}</span>
        </div>
        <div className="verdict-detail">
          {status.detail}
          {status.source === "Lean" && status.tone === "positive" && status.detail.includes("standard axioms") && (
            <>
              {" "}
              <Link href="/about#axioms" className="verdict-more">
                What these are
              </Link>
            </>
          )}
        </div>
      </div>
      <div className="verdict-links">
        {status.tone === "negative" && sorryAt && (
          <a href="#where-sorry" className="btn-line btn-line-small">
            Where the sorry is
          </a>
        )}
        {status.tone === "warning" && axiomAt && (
          <a href="#where-axiom" className="btn-line btn-line-small">
            Where the axiom is
          </a>
        )}
        {definitions > 0 && (
          <a href="#read-h" className="btn-line btn-line-small">
            {definitions} definition{definitions > 1 ? "s" : ""} to audit
          </a>
        )}
        {hidden > 0 && (
          <a href="#hidden-h" className="btn-line btn-line-small">
            {hidden} hidden assumption{hidden > 1 ? "s" : ""}
          </a>
        )}
      </div>
    </div>
  );
}

function Pill({ s, href }: { s: Status; href?: string }) {
  const pill = <span className={`pill pill-${s.tone}`}>{s.label}</span>;
  const target = href && (s.tone === "negative" ? `${href}#where-sorry` : s.tone === "warning" ? `${href}#where-axiom` : null);
  return (
    <span style={{ whiteSpace: "nowrap" }}>
      {target ? (
        <Link href={target} className="pill-link" title={s.tone === "negative" ? "Show where the sorry is" : "Show where the axiom comes in"}>
          {pill}
        </Link>
      ) : (
        pill
      )}
      {/* "No sorry in text" already says where it comes from; a second "text" beside it is noise. */}
      {!/\b(text|Lean)\b/.test(s.label) && <span className="source-tag">{s.source === "Lean" ? "Lean" : "text"}</span>}
    </span>
  );
}

function fileHref(snapshot: RepoSnapshot, path: string, decl?: string) {
  const q = new URLSearchParams({ ref: snapshot.sha, ...(snapshot.folder ? { folder: snapshot.folder } : {}), file: path });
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
      {snapshot.folder && (
        <>
          <span aria-hidden="true">/</span>
          {path ? <Link href={`/${info.owner}/${info.repo}?${refQuery(snapshot)}`}>{snapshot.folder}</Link> : <span>{snapshot.folder}</span>}
        </>
      )}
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
  // A large repository's list goes to the browser folder by folder: the top level now, the rest as opened.
  const remoteFiles: RemoteFiles | null = (() => {
    if (files.length <= REMOTE_FILE_LIMIT) return null;
    const root = buildDirs(files);
    const top = levelOf(root, "")!;
    const levels: Record<string, Level> = { "": top };
    const only = soleFolder(top);
    if (only) levels[only] = levelOf(root, only)!;
    return { owner: info.owner, repo: info.repo, total: files.length, levels, ...(snapshot.folder ? { folder: snapshot.folder } : {}) };
  })();
  const reportLine = report
    ? `Lean's report covers ${covered} of ${files.length} files at this commit.`
    : "There is no report from Lean, so every label here comes from reading the text.";

  return (
    <>
      <Crumbs snapshot={snapshot} />
      <div className="title-row">
        <div>
          <h1 className="title">{snapshot.folder ? snapshot.folder.split("/").pop() : info.repo}</h1>
          <p className="finding">
            {snapshot.folder ? (
              <>
                Only the folder <code>{snapshot.folder}</code> of {info.owner}/{info.repo} is open.{" "}
                <Link href={`/${info.owner}/${info.repo}?ref=${sha}`}>Open the whole repository</Link>
                <span className="sep">·</span>
              </>
            ) : info.description ? (
              <>{info.description}<span className="sep">·</span></>
            ) : null}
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
            <div className="kpi-value small">{tree.toolchain?.replace(/^leanprover\/lean4:/, "") ?? "Not pinned"}</div>
            {!tree.toolchain && <div className="kpi-sub">no lean-toolchain file</div>}
          </div>
          <div className="kpi">
            <div className="kpi-label">Report from Lean</div>
            <div className="kpi-value small">{report ? `${covered} ${covered === 1 ? "file" : "files"}` : "None"}</div>
            {!report && (
              <div className="kpi-sub">
                <Link href="/report" style={{ color: "var(--blue)" }}>
                  How to add one
                </Link>
              </div>
            )}
            {report && (
              <div className="kpi-sub">
                Built at <code>{report.report.commit.slice(0, 7)}</code>
                {report.source === "bundled" ? ", by Lean Lens for this example" : ""}
                {report.committed && (
                  <>
                    {" · "}
                    <a href={report.committed.url} target="_blank" rel="noreferrer" title={report.committed.bot ? "Committed by the GitHub workflow, from the code at that commit" : "Committed by a person: built on their machine"}>
                      {report.committed.bot ? "by GitHub Actions" : `committed by ${report.committed.login ?? report.committed.name}`}
                    </a>
                  </>
                )}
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
          <>
            {/* Like a paper: the main results first, then the files, then how they fit together. */}
            <Suspense fallback={null}>
              <MainResults snapshot={snapshot} />
            </Suspense>
            <section className="card" aria-labelledby="files-h">
              <FileFinder
                files={remoteFiles ? [] : files}
                base={`/${info.owner}/${info.repo}`}
                sha={sha}
                folder={snapshot.folder ?? undefined}
                remote={remoteFiles ?? undefined}
              />
            </section>
            <Suspense fallback={null}>
              <RepoMap snapshot={snapshot} />
            </Suspense>
          </>
        )}
      </div>
    </>
  );
}

/* ---------------- One file: the declaration ledger ---------------- */

export type FileTab = "read" | "list" | "map" | "paper";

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
  await recordTranslations(
    parsed.decls
      .filter((d) => d.kind !== "example")
      .slice(0, 200)
      .map((d) => ({
        place: `${info.owner}/${info.repo}:${d.fullName}`,
        misses: realGaps(ctx, d, ruleStatement(d.kind, d.name, d.binders, d.type).misses),
        example: d.type,
      })),
  );

  // Each card's plain reading, and the names they mention (linked and explained on hover).
  const readings = new Map(tab === "read" ? rows.map(({ d }) => [d.fullName, cardReading(d)] as const) : []);
  const fileLookup = lookupIn([parsed.decls, ...ctx.imported.map((i) => i.parsed.decls)].flat());
  const exact = new Map(tab === "read" ? rows.map(({ d }) => [d.fullName, exactStatement(d, variablesInScope(parsed, d), fileLookup)] as const) : []);
  const mentioned = [...new Set([...readings.values(), ...exact.values()].flatMap((r) => r?.uses ?? []))];

  // The Read view's extras, fetched together rather than one after the other.
  const [informal, links] =
    tab === "read"
      ? await Promise.all([
          hasInformal(info.owner, info.repo) ? informalSoon(rows.map((r) => r.d.fullName)) : Promise.resolve({}),
          codeLinksWithInformal(snapshot, ctx, ctx.text, mentioned),
        ])
      : [{}, {}];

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

  const tabsNav = (
    <nav className="tabs" aria-label="File views">
      {(
        [
          ["read", "Read"],
          ["list", "Declarations"],
          ["map", "Map"],
          ["paper", "Paper"],
        ] as const
      ).map(([k, label]) => (
        <Link key={k} href={`${fileHref(snapshot, file.path)}${k === "read" ? "" : `&view=${k}`}`} className="tab" aria-current={tab === k ? "page" : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );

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

        {/* On the Read view the reader sets these tabs in one row with its layout switch. */}
        {tab !== "read" && <div className="view-bar">{tabsNav}</div>}

        {tab === "read" && (
          <FileReader
            tabs={tabsNav}
            moduleDoc={parsed.moduleDoc}
            informal={informal}
            owner={info.owner}
            repo={info.repo}
            sha={sha}
            path={file.path}
            text={ctx.text}
            links={links}
            marked={share?.line_from ? { from: share.line_from, to: share.line_to ?? share.line_from } : null}
            setting={fileSetting(parsed)}
            cards={rows.map(({ d, s }): ReaderCard => ({
              fullName: d.fullName,
              name: d.name,
              kind: d.kind,
              startLine: d.startLine,
              endLine: d.endLine,
              href: fileHref(snapshot, file.path, d.fullName),
              status: { label: s.label, tone: s.tone, source: s.source },
              fallback: d.doc ? firstSentence(d.doc, 220) : d.type ? d.type.replace(/\s+/g, " ").slice(0, 220) : "",
              math: exact.get(d.fullName)?.text ?? "",
              // The rules' own reading is the statement above; only the author's words add something.
              words: readings.get(d.fullName)?.source === "doc" ? readings.get(d.fullName)!.words : null,
              wordsFrom: readings.get(d.fullName)?.source ?? null,
              uses: readings.get(d.fullName)?.uses ?? [],
            }))}
          />
        )}

        {tab === "map" && <FileMap snapshot={snapshot} ctx={ctx} rows={rows} />}

        {tab === "paper" && <FilePaper snapshot={snapshot} ctx={ctx} rows={rows} />}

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
                        <Pill s={s} href={fileHref(snapshot, file.path, d.fullName)} />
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
                      const f = moduleFile(snapshot.tree, m) ?? ctx.imported.find((i) => i.module === m) ?? null;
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
  const sourceDecls = new Map<string, Decl>();
  for (const f of [ctx.parsed, ...ctx.imported.map((x) => x.parsed)]) for (const d of f.decls) sourceDecls.set(d.fullName, d);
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
          ? extra.every(isCompilerAxiom)
            ? { tone: "warning", title: "Lean: uses native_decide", detail: "A step was evaluated by compiled code, not checked by Lean's kernel, so the proof trusts the compiler." }
            : { tone: "warning", title: `Lean: uses ${extra.filter((a) => !isCompilerAxiom(a)).join(", ")}`, detail: "An axiom beyond Lean's standard three. Read what it assumes." }
          : {
              tone: ["theorem", "lemma", "example"].includes(decl.kind) ? "positive" : "neutral",
              title: "Lean: no sorry, standard axioms only",
              detail: v.axioms.length ? (
                <>
                  Axioms:{" "}
                  {v.axioms.map((ax, i) => (
                    <span key={ax}>
                      {i > 0 && ", "}
                      <Link href="/about#axioms" className="axiom-name" title={GLOSSARY[ax] ?? undefined}>
                        {ax}
                      </Link>
                    </span>
                  ))}
                  .
                </>
              ) : (
                "It uses no axioms at all."
              ),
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
          <Link href="/report" style={{ textDecoration: "underline", textUnderlineOffset: 2 }}>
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

  // 1b. Vacuity, decided by Lean: contradictory hypotheses, or definitions in the statement that
  // hold for every input or for none. Each was proved by a tactic and checked by the kernel.
  const leanReport = snapshot.report?.report;
  if (v?.contradiction)
    checks.push({
      tone: "warning",
      title: "Lean: the hypotheses contradict each other",
      detail: `Lean derived False from them with ${v.contradiction}, and the kernel checked the proof. No values satisfy all of them, so the theorem, though proved, says nothing.`,
    });
  for (const name of v?.statementUses ?? []) {
    const t = verifiedDeclByName(leanReport, snapshot.tree, name)?.decl.triviality;
    if (t)
      checks.push({
        tone: "warning",
        title: `Lean: ${name.split(".").pop()} ${t.verdict === "always" ? "holds for every input" : "holds for no input"}`,
        detail:
          t.verdict === "always"
            ? `The statement uses ${name}, and Lean proved (with ${t.tactic}, checked by the kernel) that it is true for every input. Whatever the statement says through it is weaker than its name suggests.`
            : `The statement uses ${name}, and Lean proved (with ${t.tactic}, checked by the kernel) that it is false for every input.`,
      });
  }
  // Hypotheses the proof never uses, from Lean: the theorem holds without them, or they narrow it
  // on purpose. Either way, a reader should know.
  const unused = v?.unusedHypotheses ?? [];
  if (unused.length)
    checks.push({
      tone: "warning",
      title: `Lean: the proof never uses ${unused.map((h) => (h.startsWith("[") ? h : `${h}`)).join(", ")}`,
      detail: `Lean's proof term does not mention ${unused.length === 1 ? "this hypothesis" : "these hypotheses"}. So either the theorem holds without ${unused.length === 1 ? "it" : "them"} (a stronger result than stated), or ${unused.length === 1 ? "it narrows" : "they narrow"} the statement on purpose. Check what ${unused.length === 1 ? "it excludes" : "they exclude"}: a hypothesis that pins a variable can turn a general theorem into one example.`,
    });

  // Definitions Lean finds in the statement that reading the text missed.
  const leanOnly = (v?.statementUses ?? [])
    .filter((name) => !analysis.readFirst.some((r) => r.decl.fullName === name))
    .flatMap((name) => {
      const hit = verifiedDeclByName(leanReport, snapshot.tree, name);
      return hit && hit.decl.kind !== "theorem" ? [{ name, path: hit.path, line: hit.decl.line, kind: hit.decl.kind }] : [];
    });

  const inStatement = analysis.readFirst.filter((r) => !r.via).map((r) => r.decl.fullName);
  const leanAgrees = matchesLean(inStatement, [...inStatement, ...leanOnly.map((d) => d.name)], v?.statementUses);

  // 2. What is written here.
  const written = decl.flags.filter((f) => f.kind === "sorry" || f.kind === "admit");
  checks.push(
    written.length
      ? { tone: "negative", title: `${written[0].kind} written at line ${written.map((f) => f.line).join(", ")}`, detail: "This part of the proof is missing." }
      : { tone: "neutral", title: "No sorry or admit written here", detail: "Checked in the code, with comments and strings ignored." },
  );

  // 3. Where the sorry comes from: exact, from Lean's dependency graph, when the report covers this file.
  const exactPath = v ? sorryPath(snapshot.report?.report, decl.fullName, { skipSelf: true }) : null;
  if (exactPath && exactPath.length > 1)
    checks.push({
      tone: "negative",
      title: "Depends on sorry through",
      detail: (
        <>
          <ol className="sorry-path">
            {exactPath.map((s, i) => (
              <li key={s.name} className={s.here ? "here" : undefined}>
                {i === 0 ? (
                  <code>{s.name.replace(/^.*\./, "")}</code>
                ) : (
                  <Link href={fileHref(snapshot, s.path, s.name)}>
                    <code>{s.name.replace(/^.*\./, "")}</code>
                  </Link>
                )}
                {s.here && <span className="sorry-tag">sorry written · line {s.line}</span>}
              </li>
            ))}
          </ol>
          Exact: from the dependency graph in Lean&apos;s report.
        </>
      ),
    });
  // 3b. The same for an axiom the project declares itself.
  for (const ax of v ? nonStandardAxioms(v.axioms).filter((a) => a !== "sorryAx") : []) {
    const path = axiomPath(snapshot.report?.report, decl.fullName, ax);
    if (path && path.length > 1)
      checks.push({
        tone: "warning",
        title: `Rests on the axiom ${ax.replace(/^.*\./, "")} through`,
        detail: (
          <>
            <ol className="sorry-path axiom-path">
              {path.map((s, i) => (
                <li key={s.name} className={s.here ? "here" : undefined}>
                  {i === 0 ? (
                    <code>{s.name.replace(/^.*\./, "")}</code>
                  ) : (
                    <Link href={fileHref(snapshot, s.path, s.name)}>
                      <code>{s.name.replace(/^.*\./, "")}</code>
                    </Link>
                  )}
                  {s.here && <span className="sorry-tag">axiom declared · line {s.line}</span>}
                </li>
              ))}
            </ol>
            An axiom is assumed, not proved. Read what it says before trusting anything above it.
          </>
        ),
      });
  }
  if (exactPath && exactPath.length > 1) {
    // the exact path is already listed above
  } else if (analysis.sorryBelow.length)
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
          {analysis.sorryBelow[0]?.via ? ` (through ${analysis.sorryBelow[0].via.replace(/^.*\./, "")})` : ""}. Found by following names
          through the text of this file and its imports; a Lean report makes this exact.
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
    checks.push({ tone: "warning", title: `native_decide at line ${native.line}`, detail: "Trusts the compiler: Lean records it as an extra axiom." });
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
  // Where a "Uses sorry" badge jumps to: the exact path, else the text path, else the first problem.
  const sorryIdx =
    [
      checks.findIndex((c) => c.title === "Depends on sorry through"),
      checks.findIndex((c) => c.title.startsWith("Relies on")),
      checks.findIndex((c) => c.tone === "negative"),
    ].find((i) => i >= 0) ?? -1;
  // Where an "Uses an axiom" or "native_decide" badge jumps to.
  const axiomIdx =
    [
      checks.findIndex((c) => c.title.startsWith("Rests on the axiom")),
      checks.findIndex((c) => c.title.startsWith("Lean: uses")),
      checks.findIndex((c) => c.tone === "warning"),
    ].find((i) => i >= 0) ?? -1;
  const universes = v?.universes ?? (/\bType\*|\bSort\*|\bType\s+[uvw]\b/.test(decl.binders) ? ["u"] : []);
  const hidden = hiddenAssumptions({
    binders: decl.binders,
    type: decl.type,
    variables: vars,
    notations: notationsInScope(parsed, decl),
    leanInstances: v?.instances,
    universes,
  });
  // Made by rules and by people, before any AI: the statement, the outline, Mathlib's own description.
  const rules = ruleStatement(decl.kind, decl.name, decl.binders, decl.type, ["def", "abbrev"].includes(decl.kind) ? decl.source.slice(decl.bodyOffset) : "");
  // The comparison without AI: the statement's parts, what it does not show, the usual traps, and
  // what Lean itself found.
  const PART_CHECK: Record<string, string> = {
    variable: "Check the kind of object: $\\mathbb{N}$, $\\mathbb{Z}$ and $\\mathbb{R}$ behave differently (subtraction, division), and a set is not a finite set.",
    structure: "Check the structure is the one you mean: it is an assumption on the objects, even though it is filled in silently.",
    hypothesis: "An extra hypothesis makes the theorem weaker, or covers fewer cases; a missing one can make it about other objects than you think.",
    conclusion: "Compare the conclusion with yours symbol by symbol: the order of quantifiers, $<$ versus $\\le$, and every bound.",
  };
  const guide: { points: GuidePoint[]; findings: GuideFinding[] } = {
    points: [
      ...rules.parts.map((p) => {
        // A hypothesis Lean says the proof never uses is worth a second look.
        const name = /^\(\s*([^\s:()]+)/.exec(p.lean)?.[1];
        const notUsed = p.role === "hypothesis" && !!name && unused.includes(name);
        return {
          kind: (p.role.charAt(0).toUpperCase() + p.role.slice(1)) as GuidePoint["kind"],
          text: notUsed ? `${p.math} (Lean: the proof never uses this)` : p.math,
          check: notUsed
            ? "Lean proved the theorem without this hypothesis, so it is either unnecessary or narrows the statement to fewer cases than you may think."
            : (PART_CHECK[p.role] ?? ""),
        };
      }),
      // Only what the statement does not show: its own instance arguments are already parts above.
      ...hidden
        .filter((h) => h.kind !== "Universe" && !(h.kind === "Instance" && decl.binders.replace(/\s+/g, " ").includes(h.code)))
        .map((h) => ({
          kind: "Hidden" as const,
          text: h.kind === "Notation" || h.code.includes("`") ? `${h.kind === "Notation" ? "Local notation" : h.kind}: ${h.note}` : `\`${h.code}\`: ${h.note}`,
          check: `Not shown in the statement. ${h.note}`,
        })),
      ...statementTraps(decl.binders, decl.type).map((t) => ({ kind: "Trap" as const, text: t.title, check: t.explain })),
    ],
    findings: checks.filter((c) => c.title.startsWith("Lean: the hypotheses") || c.title.startsWith("Lean: the proof never uses") || / holds for (every|no) input$/.test(c.title)).map((c) => ({
      title: c.title.replace(/^Lean: /, ""),
      detail: typeof c.detail === "string" ? c.detail : "",
    })),
  };
  // Independent lookups, started together rather than one after another.
  const notesP = repoNotes(info.owner, info.repo, sha);
  // The statement in plain words (rules, no AI), and the names it mentions, linked and explained.
  const plain = ["theorem", "lemma", "example"].includes(decl.kind)
    ? plainStatement(decl.kind, decl.binders, decl.type)
    : readDefinition(decl.kind, decl.fullName, decl.binders, decl.type ?? "", decl.source.slice(decl.bodyOffset), variablesInScope(ctx.parsed, decl));
  const nearby = [ctx.parsed.decls, ...ctx.imported.map((i) => i.parsed.decls)].flat();
  const find = lookupIn(nearby);
  // The same statement as an IR statement (after the IR Tool): the structure in words, every relation a formula.
  const ir = ["theorem", "lemma", "example"].includes(decl.kind) ? exactStatement(decl, variablesInScope(ctx.parsed, decl), find) : null;
  // The definitions to audit, read the same way, so a reader can check each says what its name promises.
  const auditReadings = new Map<string, { words: string | null; formula: string; uses: string[] }>();
  for (const r of analysis.readFirst) {
    const src = sourceDecls.get(r.decl.fullName);
    if (!src) continue;
    const body = src.source.slice(src.bodyOffset);
    const words = readDefinition(src.kind, src.fullName, src.binders, src.type ?? "", body);
    // The formula is the definition itself for a def; for a structure or inductive the words already list it.
    const formula = !words || src.kind === "def" || src.kind === "abbrev" ? definitionText(src.kind, src.fullName, src.binders, body) : "";
    auditReadings.set(r.decl.fullName, { words: words?.text ?? null, formula, uses: [...(words?.uses ?? [])] });
  }
  const auditUses = [...auditReadings.values()].flatMap((a) => a.uses);
  // What the reading's own words mean: "U is intersecting" with what intersecting is, from this
  // repository's definition, so a reader need not open it. Only properties ("… is X if …"), short ones.
  const glossary = definitionsUsed(decl, find, 5);
  const glossUses = glossary.flatMap((g) => g.uses);
  const linksP = codeLinksWithInformal(snapshot, ctx, decl.source, [...(plain?.uses ?? []), ...(ir?.uses ?? []), ...auditUses, ...glossUses], decl);
  const informalP = hasInformal(info.owner, info.repo) ? informalSoon([decl.fullName], 2500) : Promise.resolve(null);
  // Awaited below; these only keep an early failure from being reported as unhandled.
  linksP.catch(() => {});
  informalP.catch(() => {});
  await recordTranslations([{ place: `${info.owner}/${info.repo}:${decl.fullName}`, misses: realGaps(ctx, decl, rules.misses), example: decl.type }]);
  const bodyLine = decl.startLine + (decl.source.slice(0, decl.bodyOffset).match(/\n/g)?.length ?? 0);
  // The proof in words can say what a lemma of this file (or one it imports) gives: `obtain ⟨p, hp⟩ := lemma x`.
  const lookup = (n: string) => find(n, decl);
  const outline = hasProof ? proofOutline(decl.source.slice(decl.bodyOffset), bodyLine, analysis.uses.map((u) => u.fullName), { decl, lookup }) : [];
  const informal = (await informalP)?.[decl.fullName] ?? null;
  // Where a reader could be misled, and the symbols to know, found by rules for every reader.
  const isPropDecl = ["theorem", "lemma", "example"].includes(decl.kind);
  const misread = {
    cautions: cautions(decl.binders, decl.type, isPropDecl ? "" : decl.source.slice(decl.bodyOffset), { fields: structureFields(nearby), returns: definitionTypes(nearby) }),
    symbols: symbolsIn(`${decl.binders} ${decl.type}`),
  };

  const auditLinks = await linksP;
  return (
    <>
      <Crumbs snapshot={snapshot} path={file.path} decl={decl.fullName} />
      <div className="title-row">
        <div style={{ minWidth: 0 }}>
          {/* Lead with the mathematical name when Mathlib has one; the Lean name sits under it. */}
          {informal?.title ? (
            <>
              <h1 className="title">{informal.title}</h1>
              <p className="title-lean">
                <code>{decl.name}</code>
              </p>
            </>
          ) : (
            <h1 className="title">
              <code>{decl.name}</code>
            </h1>
          )}
        </div>
        <div className="actions">
          <Suspense fallback={null}>
            <DeclPersonal snapshot={snapshot} path={file.path} decl={decl} />
          </Suspense>
          <a className="btn btn-secondary" href={githubBlobUrl(info.owner, info.repo, sha, file.path, decl.startLine)} target="_blank" rel="noreferrer">
            Line {decl.startLine} on GitHub <ExternalIcon />
          </a>
          <TourButton />
        </div>
      </div>
      <Verdict status={status} definitions={analysis.readFirst.length} hidden={hidden.length} sorryAt={sorryIdx >= 0} axiomAt={axiomIdx >= 0} />
      <Tour />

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
          guide={guide}
          notes={(await notesP)[decl.fullName] ?? null}
          worked={WORKED[`${info.owner}/${info.repo}#${decl.fullName}`] ?? null}
          outline={outline}
          informal={informal}
          doc={decl.doc}
          plain={plain?.text ?? null}
          ir={ir?.text ?? null}
          glossary={glossary}
          misread={misread}
          links={auditLinks}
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
                  <li className="check" key={i} id={i === sorryIdx ? "where-sorry" : i === axiomIdx ? "where-axiom" : undefined}>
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
          <section className="card" aria-labelledby="hidden-h">
            <div className="card-head">
              <h2 id="hidden-h">Hidden assumptions</h2>
              <span className="note">{v?.instances ? "from Lean" : "from the text"}</span>
            </div>
            <div className="card-body" style={{ paddingTop: 4 }}>
              {hidden.length === 0 ? (
                <p className="muted" style={{ margin: "6px 0 0", fontSize: 13 }}>
                  None: every assumption is written in the statement.
                </p>
              ) : (
                <ul className="hidden-list">
                  {hidden.map((h, i) => (
                    <li key={i}>
                      <div className="hidden-top">
                        <span className="hidden-kind">{h.kind}</span>
                        <code>{h.code}</code>
                      </div>
                      <div className="hidden-note">
                        <Inline text={h.note.charAt(0).toUpperCase() + h.note.slice(1)} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
          {/* The author's comment is shown under the statement; a long one continues here. */}
          {decl.doc && decl.doc.split(/\n\s*\n/).length > 1 && (
            <section className="card" aria-labelledby="doc-h">
              <div className="card-head">
                <h2 id="doc-h">The author&apos;s full comment</h2>
              </div>
              <div className="card-body">
                <Doc text={decl.doc} max={900} />
              </div>
            </section>
          )}
          <nav className="decl-pager" aria-label="Neighbouring declarations">
            <DeclKeys prev={prev ? fileHref(snapshot, file.path, prev.fullName) : null} next={next ? fileHref(snapshot, file.path, next.fullName) : null} />
            {prev ? (
              <Link href={fileHref(snapshot, file.path, prev.fullName)} className="pager-link" title="Previous declaration ( [ )">
                <span className="pager-dir"><kbd>[</kbd> Previous</span>
                <span className="decl-name">{prev.name}</span>
              </Link>
            ) : (
              <span className="pager-link is-empty"><span className="pager-dir">First in the file</span></span>
            )}
            <span className="pager-pos num" aria-label={`Declaration ${idx + 1} of ${parsed.decls.length}`}>
              {idx + 1}/{parsed.decls.length}
            </span>
            {next ? (
              <Link href={fileHref(snapshot, file.path, next.fullName)} className="pager-link is-next" title="Next declaration ( ] )">
                <span className="pager-dir">Next <kbd>]</kbd></span>
                <span className="decl-name">{next.name}</span>
              </Link>
            ) : (
              <span className="pager-link is-next is-empty"><span className="pager-dir">Last in the file</span></span>
            )}
          </nav>
            </>
          }
          below={
            <>
          <section className="card" aria-labelledby="read-h">
            <div className="card-head">
              <h2 id="read-h">Definitions to audit</h2>
              <span className="note num">
                {analysis.readFirst.length + leanOnly.length}
                {leanAgrees ? " · those in the statement match Lean's list" : ""}
              </span>
            </div>
            <div className="card-body" style={{ paddingTop: 4 }}>
              {analysis.readFirst.length + leanOnly.length === 0 ? (
                <p className="muted" style={{ margin: "6px 0 0", fontSize: 13 }}>
                  The statement uses no definition from this repository.
                </p>
              ) : (
                <>
                <p className="audit-note">
                  {info.owner === "leanprover-community" && info.repo === "mathlib4" ? "Defined in Mathlib" : "Defined in this repository, not in Mathlib"}:
                  the theorem means what these say, so check each says what its name promises.
                </p>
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
                      {(() => {
                        const t = verifiedDeclByName(leanReport, snapshot.tree, r.decl.fullName)?.decl.triviality;
                        return t ? (
                          <div className="dep-lean">
                            <span className="pill pill-warning">{t.verdict === "always" ? "Always true" : "Never true"}</span>{" "}
                            Lean proved it {t.verdict === "always" ? "holds for every input" : "holds for no input"} ({t.tactic}, checked by the kernel).
                          </div>
                        ) : null;
                      })()}
                      {(() => {
                        const a = auditReadings.get(r.decl.fullName);
                        if (!a) return null;
                        return (
                          <>
                            {a.words && (
                              <div className="def-words">
                                <Words text={a.words} links={auditLinks} />
                              </div>
                            )}
                            {a.formula && (
                              <div className="def-math">
                                <Inline text={a.formula} />
                              </div>
                            )}
                          </>
                        );
                      })()}
                    </li>
                  ))}
                {leanOnly.map((d) => (
                    <li key={d.name}>
                      <Link href={fileHref(snapshot, d.path, d.name)} className="decl-name">
                        {d.name.split(".").pop()}
                      </Link>
                      <span className="decl-kind"> · {d.kind}</span>
                      <div className="dep-via">
                        {d.path === file.path ? `line ${d.line}` : `${d.path}, line ${d.line}`} · in the statement, found by Lean
                      </div>
                    </li>
                  ))}
                </ul>
                </>
              )}
              {analysis.outside.length > 0 && (
                <>
                  <div className="nav-label" style={{ padding: "14px 0 6px" }}>
                    From other libraries: search for them on Loogle, Mathlib&apos;s search by name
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

export { ErrorPanel } from "./ErrorPanel";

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
/** One group of "The shape of this file". */
function StoryGroup({
  title,
  hint,
  items,
  usedBy,
  notes,
  snapshot,
  path,
}: {
  title: string;
  hint: string;
  items: { d: Decl; s: Status }[];
  usedBy: Map<string, string[]>;
  notes: Record<string, DeclNotes>;
  snapshot: RepoSnapshot;
  path: string;
}) {
  return items.length ? (
      <div className="story-group">
        <h3>
          {title} <span className="note num">{items.length}</span>
        </h3>
        <p className="note">{hint}</p>
        <ul className="list-plain">
          {items.slice(0, 20).map(({ d }) => {
            const users = (usedBy.get(d.fullName) ?? []).map((u) => u.split(".").pop()!);
            const role = notes[d.fullName]?.role;
            return (
              <li key={d.fullName}>
                <Link href={fileHref(snapshot, path, d.fullName)} className="decl-name">
                  {d.name}
                </Link>
                {users.length > 0 && <div className="dep-via">used by {users.slice(0, 4).join(", ")}{users.length > 4 ? ` and ${users.length - 4} more` : ""}</div>}
                {role && (
                  <div className="story-role">
                    <Inline text={role} /> <span className="note">· note by {notes[d.fullName]!.author}</span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {items.length > 20 && <p className="note">… and {items.length - 20} more</p>}
      </div>
    ) : null;
}

async function FileMap({ snapshot, ctx, rows }: { snapshot: RepoSnapshot; ctx: FileContext; rows: { d: Decl; s: Status }[] }) {
  const shown = rows.filter((r) => r.d.kind !== "example").slice(0, 150);
  const inFile = new Set(shown.map((r) => r.d.fullName));
  const edges: [string, string][] = [];
  for (const { d } of shown) {
    for (const u of analyzeDecl(ctx, d).uses) if (u.path === ctx.file.path && inFile.has(u.fullName) && u.fullName !== d.fullName) edges.push([u.fullName, d.fullName]);
  }
  // An arrow is red when the sorry passes along it: both ends depend on sorry.
  const tainted = new Set(shown.filter((r) => r.s.tone === "negative").map((r) => r.d.fullName));
  const hot = edges.filter(([a, b]) => tainted.has(a) && tainted.has(b)).map(([a, b]) => `${a}>${b}`);
  const nodes: MapNode[] = shown.map(({ d, s }) => ({
    id: d.fullName,
    name: d.name,
    kind: d.kind,
    href: fileHref(snapshot, ctx.file.path, d.fullName),
    tone: s.tone,
    label: s.label,
  }));

  // The story of the file, by rules: results nothing else uses, the lemmas they rest on directly
  // that have a real argument (or serve several results), and the rest.
  const notes = await repoNotes(snapshot.info.owner, snapshot.info.repo, snapshot.sha);
  const usedBy = new Map<string, string[]>();
  for (const [a, b] of edges) usedBy.set(a, [...(usedBy.get(a) ?? []), b]);
  const theorems = shown.filter((r) => ["theorem", "lemma"].includes(r.d.kind));
  const steps = (d: Decl) => {
    const bodyLine = d.startLine + (d.source.slice(0, d.bodyOffset).match(/\n/g)?.length ?? 0);
    return proofOutline(d.source.slice(d.bodyOffset), bodyLine).filter((x) => x.kind === "step").length;
  };
  const main = theorems.filter((r) => !(usedBy.get(r.d.fullName) ?? []).length);
  const mainNames = new Set(main.map((r) => r.d.fullName));
  const key = theorems.filter((r) => {
    const users = usedBy.get(r.d.fullName) ?? [];
    return !mainNames.has(r.d.fullName) && (users.some((u) => mainNames.has(u)) && steps(r.d) >= 2 || users.length >= 2);
  });
  const keyNames = new Set(key.map((r) => r.d.fullName));
  const supporting = theorems.filter((r) => !mainNames.has(r.d.fullName) && !keyNames.has(r.d.fullName));
  const story =
    theorems.length >= 3 ? (
      <section className="card" aria-labelledby="story-h">
        <div className="card-head">
          <h2 id="story-h">The shape of this file</h2>
          <span className="note">Sorted by rules: who uses what, and how much argument each proof has. Not by meaning.</span>
        </div>
        <div className="card-body story">
          <StoryGroup usedBy={usedBy} notes={notes} snapshot={snapshot} path={ctx.file.path} title="Main results" hint="Theorems nothing else in the file uses: what the file is for." items={main} />
          <StoryGroup usedBy={usedBy} notes={notes} snapshot={snapshot} path={ctx.file.path} title="Key lemmas" hint="Used directly by a main result with an argument of their own, or by several results." items={key} />
          <StoryGroup usedBy={usedBy} notes={notes} snapshot={snapshot} path={ctx.file.path} title="Supporting lemmas" hint="Technical steps the others rest on." items={supporting} />
          <p className="note" style={{ margin: 0 }}>
            Why a lemma is there, in words, comes only from the authors: they can add it in <code>.lean-lens/notes.json</code> (
            <Link href="/report#notes-h">how</Link>).
          </p>
        </div>
      </section>
    ) : null;

  return (
    <>
    {story}
    <section className="card" aria-labelledby="map-h">
      <div className="card-head">
        <h2 id="map-h">What uses what</h2>
        <span className="note">
          {edges.length} uses among {nodes.length} declarations · point at one to see its neighbours
        </span>
      </div>
      <div className="card-body">
        <DepMap nodes={nodes} edges={edges} hot={hot} />
        <p className="muted" style={{ fontSize: 12, margin: "10px 0 0" }}>
          An arrow from A to B means B&apos;s statement or proof mentions A. Red arrows carry a sorry up to the results that depend on it. Found by
          following names in the text, so a use through notation can be missed.
        </p>
      </div>
    </section>
    </>
  );
}

/**
 * The `variable` lines written before the file's first declaration, in words: "Let R be a
 * commutative ring." Statements below use these names without introducing them again.
 */
function fileSetting(parsed: FileContext["parsed"]): { from: number; to: number; text: string } | null {
  const first = parsed.decls[0]?.startLine ?? Infinity;
  const vars = parsed.variables.filter((v) => v.line < first);
  if (vars.length === 0) return null;
  const binders = vars.map((v) => v.text.replace(/^\s*variable\s*/, "")).join(" ");
  const read = irWords("theorem", binders, "True")?.text.replace(/\s*Then [^\n]*$/, "").replace(/⟦([^|⟧]*)\|[^⟧]*⟧/g, "$1").replace(/\n/g, " ").trim();
  const said = read || ruleStatement("theorem", "setting", binders, "True").statement.replace(/\s*Then true\.$/, "").trim();
  if (!said || /\\texttt/.test(said)) return null;
  return { from: vars[0].line, to: vars[vars.length - 1].line, text: said };
}

/** A reading as text without links, on one line, for places that show plain mathematics. */
const plainMath = (text: string) => text.replace(/⟦([^|⟧]*)\|[^⟧]*⟧/g, "$1").replace(/\n• /g, " • ").replace(/\n/g, " ");

const PAPER_LABEL: Record<string, string> = {
  theorem: "Theorem", lemma: "Lemma", example: "Example", def: "Definition", abbrev: "Definition", structure: "Structure",
  class: "Class", inductive: "Inductive", instance: "Instance", axiom: "Axiom", opaque: "Definition",
};

/**
 * The file as a paper: the authors' section headings, numbered statements, proofs written as
 * paragraphs with references to earlier results, and the main results named under the abstract.
 * Statements come from rules and Mathlib; the proofs are explained by AI, in advance or by the reader's own.
 */
async function FilePaper({ snapshot, ctx, rows }: { snapshot: RepoSnapshot; ctx: FileContext; rows: { d: Decl; s: Status }[] }) {
  const { info, sha } = snapshot;
  const kept = new Set(paperDecls(rows.map((r) => r.d)));
  const shown = rows.filter((r) => kept.has(r.d));
  const informal = hasInformal(info.owner, info.repo) ? await informalSoon(shown.map((r) => r.d.fullName)) : {};
  const main = mainResults(ctx.parsed.decls);
  const nearby = [ctx.parsed.decls, ...ctx.imported.map((i) => i.parsed.decls)].flat();
  const lookup = lookupIn(nearby);
  const base = `/${info.owner}/${info.repo}?${refQuery(snapshot)}&file=${encodeURIComponent(ctx.file.path)}`;

  // Names the plain readings and proofs mention, linked and explained on hover.
  const mentioned = new Set<string>();
  const fieldTypes = structureFields(nearby);
  const returnTypes = definitionTypes(nearby);
  // Numbers first, so a proof can refer to any result of the file, earlier or later.
  const refs = new Map<string, { num: number; label: string }>();
  shown.forEach(({ d }, i) => {
    const r = { num: i + 1, label: PAPER_LABEL[d.kind] ?? "Remark" };
    refs.set(d.fullName, r);
    if (!refs.has(d.name)) refs.set(d.name, r);
  });

  const entries: PaperEntry[] = shown.map(({ d, s }, i) => {
    const body = d.source.slice(d.bodyOffset);
    const isProp = ["theorem", "lemma", "example"].includes(d.kind);
    const rules = ruleStatement(d.kind, d.name, d.binders, d.type);
    const defn = isProp ? "" : definitionText(d.kind, d.fullName, d.binders, body);
    const plain = exactStatement(d, [], lookup);
    for (const u of plain?.uses ?? []) mentioned.add(u);
    const bodyLine = d.startLine + (d.source.slice(0, d.bodyOffset).match(/\n/g)?.length ?? 0);
    const fromDoc = titleAndRemark(d.doc);
    const uses = d.bodyTokens.filter((t) => refs.has(t)).map((t) => lookup(t, d)?.fullName ?? t);
    const steps = isProp && d.proofStyle !== "none" ? proofOutline(body, bodyLine, uses, { decl: d, lookup: (n) => lookup(n, d) }) : [];
    return {
      num: i + 1,
      label: PAPER_LABEL[d.kind] ?? "Remark",
      name: d.fullName,
      line: d.startLine,
      title: informal[d.fullName]?.title ?? fromDoc.title,
      remark: informal[d.fullName] ? null : fromDoc.remark,
      // The exact statement is the words; the older rule translation is kept only where there is none.
      statement: isProp ? (plain ? (informal[d.fullName] ? plainMath(plain.text) : "") : rules.statement) : defn || rules.statement || (d.doc ? firstSentence(d.doc, 300) : ""),
      words: informal[d.fullName]?.text ?? plain?.text ?? null,
      wordsBy: informal[d.fullName] ? "mathlib" : plain ? "rules" : null,
      cautions: cautions(d.binders, d.type, isProp ? "" : body, { fields: fieldTypes, returns: returnTypes }),
      status: s.label,
      statusSource: s.source,
      main: main.has(d.fullName),
      proof: steps.length ? proofProse(steps, refs) : null,
      source: d.source.trim(),
      comment: d.doc,
      explained: savedDecl(info.owner, info.repo, ctx.file.path, d),
      simple: savedSimple(info.owner, info.repo, ctx.file.path, d),
      href: `${base}&decl=${encodeURIComponent(d.fullName)}`,
    };
  });

  // The authors' section comments go where they stand in the file, between the statements.
  const used = new Set<string>();
  const sections = (ctx.parsed.sectionDocs ?? []).map((sd) => ({ line: sd.line, blocks: sectionBlocks(sd.text, used) }));
  const blocks: PaperBlock[] = [];
  let si = 0;
  for (const e of entries) {
    while (si < sections.length && sections[si].line < e.line) blocks.push(...sections[si++].blocks);
    blocks.push({ k: "entry", entry: e });
  }
  while (si < sections.length) blocks.push(...sections[si++].blocks);

  const header = splitHeader(ctx.parsed.moduleDoc);
  const name = ctx.file.path.split("/").pop()!.replace(/\.lean$/, "");
  const doc: PaperDoc = {
    title: header.title ?? name.replace(/([a-z])([A-Z])/g, "$1 $2"),
    subtitle: `${info.owner}/${info.repo} · ${ctx.file.path} · commit ${sha.slice(0, 7)}`,
    abstract: header.abstract,
    about: savedAbout(info.owner, info.repo, ctx.file.path),
    aboutSimple: savedSimpleAbout(info.owner, info.repo, ctx.file.path),
    batches: proofBatches(toExplain(info.owner, info.repo, ctx.file.path, ctx.parsed.decls)).map((b) => ({ first: b[0].fullName, size: b.length })),
    blocks,
    mainResults: entries.filter((e) => e.main).map((e) => ({ num: e.num, label: e.label, title: e.title ?? e.name.replace(/^.*\./, "") })),
    overview: fileOverview({
      decls: ctx.parsed.decls,
      gaps: new Set(rows.filter(({ s }) => /sorry|admit|gap/i.test(s.label) && !/^no sorry/i.test(s.label)).map(({ d }) => d.fullName)),
      imports: ctx.parsed.imports,
      local: new Set(ctx.imported.map((i) => i.module)),
    }),
  };
  // Lemmas a proof cites from elsewhere (`stepL`) are linked too.
  const cited = new Set<string>();
  for (const e of entries) for (const para of e.proof?.paras ?? []) for (const m of para.text.matchAll(/`([^`\s]+)`/g)) cited.add(m[1]);
  const links = { ...(await codeLinksWithInformal(snapshot, ctx, ctx.text, [...mentioned, ...cited])) };
  // Library lemmas named the Mathlib way (map_zero, mul_comm) that nothing else resolved: a search in its documentation.
  for (const n of cited)
    if (!own(links, n) && !own(links, n.replace(/^.*\./, "")) && /^[\p{Ll}][\p{L}\p{N}'.]*_[\p{L}\p{N}_'.]+$/u.test(n))
      links[n] = { href: mathlibDocsUrl(n), kind: "lib", tip: `\`${n}\`, a lemma from the library that this step uses. Click to look it up in Mathlib's documentation.` };
  return <PaperView doc={doc} links={links} address={{ owner: info.owner, repo: info.repo, sha, path: ctx.file.path }} />;
}

const REPO_MAP_LIMIT = 150;
const MAIN_SHOWN = 8;

interface Result {
  d: Decl;
  path: string;
  s: Status;
  /** The author's number or role for it ("Theorem 1.3"), and their words, from the README. */
  label: string | null;
  remark: string | null;
}

/**
 * A repository's main results, stated in full. First choice: the theorems the author's README names, in
 * the author's order and numbering. Otherwise the theorems in files no other file imports, the end of
 * the import chain (only where the repository is small enough to map).
 */
async function MainResults({ snapshot }: { snapshot: RepoSnapshot }) {
  const { info, sha, tree, report } = snapshot;
  const files = tree.leanFiles;
  if (files.length === 0) return null;
  const small = files.length <= REPO_MAP_LIMIT;
  const readme = await getRawFile(info.owner, info.repo, sha, `${snapshot.folder ? `${snapshot.folder}/` : ""}README.md`).catch(() => null);
  const named = readme ? readmeResults(readme) : [];
  const parse = async (paths: string[]) =>
    Promise.all(paths.map(async (path) => ({ path, parsed: (await getParsedFile(info.owner, info.repo, sha, path).catch(() => null))?.parsed ?? null })));

  // A small repository is read whole (its map needs that anyway); in a large one, only the files the README points at.
  const pointed = [...new Set(named.flatMap((n) => n.files.slice(0, 2)).map((f) => namedFile(files, f)?.path).filter((p): p is string => !!p))].slice(0, 30);
  if (!small && pointed.length === 0) return null;
  const read = await parse(small ? files.map((f) => f.path) : pointed);
  const home = new Map<Decl, string>();
  for (const f of read) for (const d of f.parsed?.decls ?? []) home.set(d, f.path);
  const statusFor = (d: Decl, path: string): Status => {
    const f = files.find((x) => x.path === path);
    const verified = f ? verifiedFileFor(report?.report, path, f.sha) : null;
    const stray = read.find((x) => x.path === path)?.parsed?.stray ?? [];
    return statusOf(d, verified?.decls.find((v) => v.name === d.fullName) ?? null, stray.length > 0);
  };

  const all = read.flatMap((f) => f.parsed?.decls ?? []);
  const anywhere = lookupIn(all);
  let found: Result[] = [];
  const taken = new Set<Decl>();
  for (const n of named) {
    const paths = n.files.map((f) => namedFile(files, f)?.path);
    const local = paths.map((p) => read.find((f) => f.path === p)?.parsed).filter((p) => !!p);
    const d = lookupIn(local.flatMap((p) => p!.decls))(n.name) ?? anywhere(n.name);
    if (!d || !["theorem", "lemma"].includes(d.kind) || taken.has(d)) {
      // Named twice: the second mention may carry the label.
      const old = d && found.find((r) => r.d === d);
      if (old) old.label ??= n.label;
      continue;
    }
    taken.add(d);
    const path = home.get(d)!;
    found.push({ d, path, s: statusFor(d, path), label: n.label, remark: n.remark });
  }
  const fromReadme = found.length > 0;
  if (fromReadme) {
    // "The main result is …" leads; then what the author numbered; then the rest, each group in the README's order.
    const rank = (r: Result) => (r.label === "Main result" ? 0 : r.label ? 1 : 2);
    found = found.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map((x) => x.r);
  } else {
    if (!small) return null;
    // A file that only imports others (PFR.lean, Mathlib.lean) imports everything; it does not make them "used".
    const imported = new Set<string>();
    for (const f of read)
      for (const m of f.parsed && f.parsed.decls.length > 0 ? f.parsed.imports : []) {
        const dep = moduleFile(tree, m);
        if (dep) imported.add(dep.path);
      }
    for (const f of read) {
      if (!f.parsed || (files.length > 1 && imported.has(f.path))) continue;
      // Names ending in _aux are, by convention, steps towards another theorem.
      for (const d of f.parsed.decls) if (d.kind === "theorem" && !/_aux\d*'*$/.test(d.name)) found.push({ d, path: f.path, s: statusFor(d, f.path), label: null, remark: null });
    }
    // Proved results first; statements that still contain sorry (open challenges) after them.
    const rank = (s: Status) => (s.tone === "positive" ? 0 : s.tone === "negative" ? 2 : 1);
    found.sort((a, b) => rank(a.s) - rank(b.s));
  }
  if (found.length === 0) return null;
  const shown = found.slice(0, MAIN_SHOWN);

  // In a large repository the definitions a result uses sit in the files it imports.
  if (!small) {
    const near = new Set<string>();
    for (const r of shown) for (const m of read.find((f) => f.path === r.path)?.parsed?.imports ?? []) {
      const dep = moduleFile(tree, m);
      if (dep && !read.some((f) => f.path === dep.path)) near.add(dep.path);
    }
    for (const f of await parse([...near].slice(0, 30))) {
      all.push(...(f.parsed?.decls ?? []));
      for (const d of f.parsed?.decls ?? []) home.set(d, f.path);
    }
  }
  const lookup = lookupIn(all);

  // Each definition is explained once, under the first result that uses it.
  const explained = new Set<string>();
  const cards = shown.map((r) => {
    const scope = read.find((f) => f.path === r.path)?.parsed;
    const exact = exactStatement(r.d, scope ? variablesInScope(scope, r.d) : [], lookup);
    const where = definitionsUsed(r.d, lookup, 4, explained);
    for (const w of where) explained.add(w.name);
    return { ...r, exact, where };
  });
  const links: Record<string, CodeLink> = {};
  // Each name with the declaration that writes it, which decides what it means.
  const written = new Map<string, Decl | undefined>();
  for (const c of cards) {
    for (const n of c.exact?.uses ?? []) if (!written.has(n)) written.set(n, c.d);
    for (const w of c.where) for (const n of [w.name, ...w.uses]) if (!written.has(n)) written.set(n, n === w.name ? undefined : lookup(w.name));
  }
  for (const [n, by] of written) {
    const d = lookup(n, by);
    const path = d && home.get(d);
    const known = d ? null : nameInfo(n);
    if (d && path) links[n] = { kind: "repo", href: fileHref(snapshot, path, d.fullName), tip: `\`${d.fullName}\`, defined in ${path.replace(/^.*\//, "")}${d.doc ? `. ${firstSentence(d.doc, 160)}` : ""}. Click to open it.` };
    else if (known) links[n] = { kind: "lib", ...libraryLink(known.full, known.gloss) };
  }

  return (
    <section className="card main-results" aria-labelledby="main-h">
      <div className="card-head">
        <h2 id="main-h">Main results</h2>
        <span className="note">{fromReadme ? "the theorems the README names, in its order" : "theorems in the files nothing else builds on"}</span>
      </div>
      <CodeTip>
        <ul className="results-list">
          {cards.map(({ d, s, path, label, remark, exact, where }) => {
            const href = fileHref(snapshot, path, d.fullName);
            const said = remark ?? (d.doc ? firstSentence(d.doc, 220) : null);
            return (
              <li key={`${path}:${d.fullName}`}>
                <div className="result-top">
                  <span className="result-name">
                    {label && <span className="result-label">{label}</span>}
                    <Link href={href} className="decl-name">
                      {d.name}
                    </Link>
                  </span>
                  <Pill s={s} href={href} />
                </div>
                {said && (
                  <p className="result-said">
                    <Inline text={said} />
                  </p>
                )}
                {exact && (
                  <p className="result-math">
                    <Words text={exact.text} links={links} />
                  </p>
                )}
                {where.length > 0 && (
                  <div className="decl-where">
                    <span className="fr-card-formula-label">Where</span>
                    {where.map((w) => (
                      <p key={w.name}>
                        <Words text={w.text} links={links} />
                      </p>
                    ))}
                  </div>
                )}
                <div className="dep-via">
                  {path}, line {d.startLine}
                </div>
              </li>
            );
          })}
        </ul>
      </CodeTip>
      {found.length > shown.length && (
        <p className="results-more muted">
          {found.length - shown.length} more {found.length - shown.length === 1 ? "theorem" : "theorems"} {fromReadme ? "named in the README" : "in these files"}.
        </p>
      )}
    </section>
  );
}

/** The repository as a map: files, which file imports which, and where the sorries are. */
async function RepoMap({ snapshot }: { snapshot: RepoSnapshot }) {
  const { info, sha, tree, report } = snapshot;
  const files = tree.leanFiles;
  if (files.length < 2 || files.length > REPO_MAP_LIMIT) return null;
  const parsed = await Promise.all(files.map((f) => getParsedFile(info.owner, info.repo, sha, f.path).catch(() => null)));
  const nodes: MapNode[] = [];
  const edges: [string, string][] = [];
  files.forEach((f, i) => {
    const pf = parsed[i]?.parsed;
    if (!pf) return;
    const sorries = pf.decls.filter((d) => d.flags.some((x) => x.kind === "sorry" || x.kind === "admit")).length;
    const verified = verifiedFileFor(report?.report, f.path, f.sha);
    const leanSorry = verified?.decls.some((d) => d.sorry);
    const tone = sorries || leanSorry ? "negative" : verified ? "positive" : "neutral";
    nodes.push({
      id: f.path,
      name: f.path.split("/").pop()!.replace(/\.lean$/, ""),
      kind: f.path.split("/").slice(-2, -1)[0] ?? "root",
      href: `/${info.owner}/${info.repo}?${refQuery(snapshot)}&file=${encodeURIComponent(f.path)}`,
      tone,
      label: sorries ? `${sorries} with sorry` : verified ? "checked by Lean" : `${pf.decls.length} decls`,
    });
    for (const m of pf.imports) {
      const dep = moduleFile(tree, m);
      if (dep && dep.path !== f.path) edges.push([dep.path, f.path]);
    }
  });
  if (!edges.length) return null;
  const bad = new Set(nodes.filter((n) => n.tone === "negative").map((n) => n.id));
  const hot = edges.filter(([a, b]) => bad.has(a) && bad.has(b)).map(([a, b]) => `${a}>${b}`);
  return (
    <section className="card repo-map" aria-labelledby="repomap-h">
      <div className="card-head">
        <h2 id="repomap-h">How the files fit together</h2>
        <span className="note">
          {nodes.length} {nodes.length === 1 ? "file" : "files"} · {edges.length} {edges.length === 1 ? "import" : "imports"} · point at one to see its neighbours
        </span>
      </div>
      <div className="card-body">
        <DepMap nodes={nodes} edges={edges} hot={hot} />
        <p className="muted" style={{ fontSize: 12, margin: "10px 0 0" }}>
          An arrow from A to B means file B imports file A. Red marks files with a sorry, green files Lean has checked.
        </p>
      </div>
    </section>
  );
}

/** Translator gaps that are real: names the repository defines itself are shown by their own name on purpose. */
function realGaps(ctx: FileContext, d: Decl, misses: string[]): string[] {
  return misses.filter((m) => !/^\p{L}/u.test(m) || !resolveToken(m, scopeOf(d), ctx.parsed.opens, ctx.index));
}
