import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Shell } from "@/components/Shell";
import { MathText } from "@/components/MathText";
import { hitLinks, looksLikeLean, searchLemmas } from "@/lib/search";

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
        <Suspense fallback={<SearchForm q="" />}>
          <Results {...props} />
        </Suspense>
      </div>
    </Shell>
  );
}

function SearchForm({ q }: { q: string }) {
  return (
    <form action="/search" className="open-form search-form" role="search">
      <label htmlFor="q" className="sr-only">
        Search Mathlib
      </label>
      <input id="q" name="q" className="input" defaultValue={q} placeholder="e.g. every bounded monotone sequence converges" autoComplete="off" autoFocus={!q} />
      <button className="btn btn-primary" type="submit">
        Search
      </button>
    </form>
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

  const { hits, errors } = await searchLemmas(q);
  return (
    <>
      <SearchForm q={q} />
      <p className="muted" style={{ fontSize: 13, margin: "12px 2px 16px" }}>
        {hits.length} results for “{q}” from LeanSearch{looksLikeLean(q) ? " and Loogle" : ""}.
        {errors.length ? ` (${errors.join("; ")})` : ""}
      </p>
      {hits.length === 0 ? (
        <p className="empty">Nothing found. Try describing the fact differently, or with fewer symbols.</p>
      ) : (
        <ol className="hits">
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
                    <span className="lc">{h.type}</span>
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
