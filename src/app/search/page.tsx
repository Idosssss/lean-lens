import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { Shell } from "@/components/Shell";
import { MathText } from "@/components/MathText";
import { ProgressBar } from "@/components/Progress";
import { hitLinks, looksLikeLean, searchLemmas } from "@/lib/search";
import { leanSpans } from "@/components/LeanSnippet";

export const metadata: Metadata = { title: "Find a lemma" };

const EXAMPLES = [
  "a continuous function on a compact set is bounded",
  "there are infinitely many primes",
  "the sum of two even numbers is even",
  "Nat.Prime",
  "?a * ?b = ?b * ?a",
];

export default function SearchPage(props: PageProps<"/search">) {
  return (
    <Shell>
      <div className="page-head search-head">
        <h1 className="title">Find a lemma</h1>
        <p className="finding">Describe a fact in words, or type a Lean name or pattern. Results come from Mathlib with an informal statement for each.</p>
        <Suspense fallback={<Searching />}>
          <Results {...props} />
        </Suspense>
      </div>
    </Shell>
  );
}

function SearchForm({ q }: { q: string }) {
  return (
    <Form action="/search" className="open-form search-form" role="search">
      <label htmlFor="q" className="sr-only">
        Search Mathlib
      </label>
      <input id="q" name="q" className="input" defaultValue={q} placeholder="e.g. every bounded monotone sequence converges" autoComplete="off" autoFocus={!q} />
      <button className="btn btn-primary" type="submit">
        Search
      </button>
    </Form>
  );
}

/** While LeanSearch and Loogle answer (a few seconds): the bar, and cards the shape of the results. */
function Searching() {
  return (
    <>
      <SearchForm q="" />
      <div style={{ margin: "16px 2px" }}>
        <ProgressBar label="Searching Mathlib" />
        <p className="muted" style={{ fontSize: 13, margin: "8px 0 0" }}>
          Searching Mathlib with LeanSearch and Loogle…
        </p>
      </div>
      <ol className="hits" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <li key={i} className="card hit">
            <div className="sk w40" />
            <div className="sk lg w80" />
            <div className="sk w90" />
            <div className="sk w60" style={{ height: 40, marginTop: 12 }} />
          </li>
        ))}
      </ol>
    </>
  );
}

async function Results({ searchParams }: PageProps<"/search">) {
  const sp = await searchParams;
  const q = (Array.isArray(sp.q) ? sp.q[0] : sp.q)?.trim().slice(0, 300) ?? "";
  if (!q) {
    return (
      <>
        <SearchForm q="" />
        <div className="chips" style={{ marginTop: 14 }}>
          <span className="muted" style={{ fontSize: 13, alignSelf: "center" }}>
            Try:
          </span>
          {EXAMPLES.map((e) => (
            <Link key={e} className="chip" href={`/search?q=${encodeURIComponent(e)}`}>
              {e}
            </Link>
          ))}
        </div>
      </>
    );
  }

  const { hits, errors, fallback } = await searchLemmas(q);
  const down = errors.length > 0 && hits.length === 0;
  return (
    <>
      <SearchForm q={q} />
      <p className="muted" style={{ fontSize: 13, margin: "12px 2px 16px" }}>
        {fallback ? (
          <>
            LeanSearch did not answer, so these are {hits.length} declarations whose names contain{" "}
            {fallback.split(", ").map((w, i, all) => (
              <span key={w}>
                {i > 0 ? (i === all.length - 1 ? " and " : ", ") : ""}“{w}”
              </span>
            ))}
            , found by Loogle.
          </>
        ) : down ? (
          // A backend message ("Loogle: unknown identifier …") means nothing to a reader.
          <>No answer from the search service just now.</>
        ) : (
          <>
            {hits.length} results for “{q}” from LeanSearch{looksLikeLean(q) ? " and Loogle" : ""}.
          </>
        )}
      </p>
      {hits.length === 0 ? (
        <p className="empty">
          {down
            ? "LeanSearch, which reads questions in words, did not answer. Try again in a minute, or search by a Lean name such as Nat.Prime, which goes to Loogle."
            : "Nothing found. Try describing the fact differently, or with fewer symbols."}
        </p>
      ) : (
        <ol className="hits fade-in">
          {hits.map((h) => {
            const links = hitLinks(h);
            return (
              <li key={h.name} className="card hit">
                <div className="hit-head">
                  <code className="hit-name">{h.name}</code>
                  <span className="muted" style={{ fontSize: 12 }}>
                    {h.kind ? `${h.kind} · ` : ""}
                    {h.module}
                  </span>
                </div>
                {h.informalName && <div className="hit-informal-name">{h.informalName}</div>}
                {h.informal ? (
                  <div className="hit-informal">
                    <MathText text={h.informal} />
                  </div>
                ) : h.doc ? (
                  <div className="hit-informal">{h.doc}</div>
                ) : null}
                <pre className="code hit-type">
                  <div className="code-line" style={{ gridTemplateColumns: "0 minmax(0,1fr)" }}>
                    <span />
                    <span className="lc">{leanSpans(h.type)}</span>
                  </div>
                </pre>
                <div className="hit-actions">
                  {links.read && (
                    <Link className="btn btn-primary btn-small" href={links.read}>
                      Read with explanation
                    </Link>
                  )}
                  <a className="btn btn-secondary btn-small" href={links.docs} target="_blank" rel="noreferrer">
                    Mathlib docs
                  </a>
                  <span className="source-tag">via {h.source}</span>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
