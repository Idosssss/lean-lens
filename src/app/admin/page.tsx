import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Shell } from "@/components/Shell";
import { adminOverview, isAdmin, type AdminOverview } from "@/lib/admin";

export const metadata: Metadata = { title: "Admin", robots: { index: false, follow: false } };

const RANGES = [7, 30, 90] as const;

const ACTIONS: { key: keyof AdminOverview["actions"]; label: string }[] = [
  { key: "explain", label: "New AI explanations" },
  { key: "ask", label: "Questions about a line" },
  { key: "check", label: "Meaning checks" },
  { key: "paste", label: "Pasted snippets checked" },
  { key: "study", label: "Study submissions" },
];

export default function AdminPage(props: PageProps<"/admin">) {
  return (
    <Shell>
      <Suspense fallback={<div className="admin-page" aria-busy="true" />}>
        <Admin {...props} />
      </Suspense>
    </Shell>
  );
}

async function Admin({ searchParams }: PageProps<"/admin">) {
  // Anyone who is not an admin sees the ordinary "not found" page: the panel does not admit it exists.
  if (!(await isAdmin())) notFound();
  const sp = await searchParams;
  const asked = Number(Array.isArray(sp.days) ? sp.days[0] : sp.days);
  const days = (RANGES as readonly number[]).includes(asked) ? asked : 30;
  const o = await adminOverview(days);
  if (!o) notFound();

  return (
    <div className="admin-page">
      <div className="admin-head">
        <div>
          <h1 className="admin-title">Lean Lens admin</h1>
          <p className="admin-sub">Usage of lean-lens.vercel.app. Visitors are counted by a random id their browser keeps; no IP addresses are stored.</p>
        </div>
        <nav className="seg admin-range" aria-label="Time range">
          {RANGES.map((r) => (
            <Link key={r} href={`/admin?days=${r}`} className={r === days ? "on" : undefined} aria-current={r === days ? "page" : undefined}>
              {r} days
            </Link>
          ))}
        </nav>
      </div>

      <section className="card admin-kpis" aria-label="Totals">
        <Kpi label="Page views" value={o.views} />
        <Kpi label="Visitors" value={o.visitors} />
        <Kpi label="Signed-in accounts" value={o.users} note={`${o.newUsers} new, ${o.activeUsers} active`} />
        <Kpi
          label="Statements translated without AI"
          value={o.translator && o.translator.statements ? `${Math.round((100 * o.translator.complete) / o.translator.statements)}%` : "–"}
          note={o.translator ? `${o.translator.complete.toLocaleString()} of ${o.translator.statements.toLocaleString()}` : undefined}
        />
      </section>

      <section className="card admin-chart-card" aria-labelledby="daily-h">
        <div className="card-head">
          <h2 id="daily-h">Page views per day</h2>
          <span className="note">last {o.days} days</span>
        </div>
        <Daily daily={o.daily} />
      </section>

      <div className="admin-grid">
        <section className="card" aria-labelledby="repos-h">
          <div className="card-head">
            <h2 id="repos-h">Repositories opened</h2>
          </div>
          <Table
            empty="No repository has been opened in this period."
            head={["Repository", "Views", "Visitors"]}
            rows={o.repos.map((r) => [
              <Link key="r" href={`/${r.repo}`}>
                {r.repo}
              </Link>,
              r.views,
              r.visitors,
            ])}
          />
        </section>

        <section className="card" aria-labelledby="thm-h">
          <div className="card-head">
            <h2 id="thm-h">Theorems read</h2>
          </div>
          <Table
            empty="No theorem page has been opened in this period."
            head={["Theorem", "Views"]}
            rows={o.theorems.map((t) => [
              <Link key="t" href={`/${t.repo}?decl=${t.decl ?? ""}`} className="admin-mono">
                {decodeURIComponent(t.decl ?? "")}
                <span className="admin-dim"> · {t.repo}</span>
              </Link>,
              t.views,
            ])}
          />
        </section>

        <section className="card" aria-labelledby="act-h">
          <div className="card-head">
            <h2 id="act-h">What people did</h2>
          </div>
          <Table
            head={["Action", "Times"]}
            rows={ACTIONS.map((a) => [a.label, o.actions[a.key] ?? 0])}
          />
        </section>

        <section className="card" aria-labelledby="pages-h">
          <div className="card-head">
            <h2 id="pages-h">Pages</h2>
          </div>
          <Table empty="No page views in this period." head={["Page", "Views"]} rows={o.pages.map((p) => [<Link key="p" href={p.page}>{p.page}</Link>, p.views])} />
        </section>
      </div>

      <section className="card" aria-labelledby="people-h">
        <div className="card-head">
          <h2 id="people-h">Accounts</h2>
          <span className="note">{o.people.length} shown, most recent first</span>
        </div>
        <Table
          empty="Nobody has signed in yet."
          head={["Account", "First visit", "Last visit", "Sign-ins", "Views", "Saved", "Own AI key"]}
          rows={o.people.map((p) => [
            <span key="who" className="admin-person">
              <span className="admin-name">
                {p.name ?? p.email ?? "Unknown"}
                {p.admin && <span className="admin-badge">Admin</span>}
              </span>
              {p.name && p.email && <span className="admin-dim">{p.email}</span>}
            </span>,
            day(p.firstSeen),
            ago(p.lastSeen),
            p.signIns,
            p.views,
            p.saved,
            p.hasKey ? "Yes" : "–",
          ])}
        />
      </section>

      <div className="admin-grid">
        <section className="card" aria-labelledby="recent-h">
          <div className="card-head">
            <h2 id="recent-h">Latest activity</h2>
          </div>
          <Table
            empty="Nothing recorded yet."
            head={["When", "What", "Who"]}
            rows={o.recent.map((e) => [ago(e.at), <span key="w" className="admin-target"><b>{kindLabel(e.kind)}</b> {e.target}</span>, e.who ?? <span className="admin-dim">visitor</span>])}
          />
        </section>

        <section className="card" aria-labelledby="lib-h">
          <div className="card-head">
            <h2 id="lib-h">Stored on the site</h2>
          </div>
          <Table
            head={["", "Total"]}
            rows={[
              ["Shared AI explanations (free for every reader)", o.library.publicExplanations],
              ["Explanations saved to accounts", o.library.savedExplanations],
              ["Saved repositories, files and theorems", o.library.saved],
              ["Shared theorem links", o.library.shares],
              ["Watched projects", o.library.watches],
              ["AI keys added (encrypted)", o.library.keys],
              [<Link key="s" href="/study/results">Study responses</Link>, o.library.studyResponses],
            ]}
          />
          <p className="admin-foot">
            <Link href="/study/results">Study results</Link>
            <Link href="/translator">Translator coverage</Link>
          </p>
        </section>
      </div>
    </div>
  );
}

function Kpi({ label, value, note }: { label: string; value: number | string; note?: string }) {
  return (
    <div className="admin-kpi">
      <span className="admin-kpi-label">{label}</span>
      <span className="admin-kpi-value">{typeof value === "number" ? value.toLocaleString() : value}</span>
      {note && <span className="admin-kpi-note">{note}</span>}
    </div>
  );
}

function Table({ head, rows, empty }: { head: string[]; rows: React.ReactNode[][]; empty?: string }) {
  if (!rows.length) return <p className="admin-empty">{empty ?? "Nothing yet."}</p>;
  return (
    <div className="admin-table-wrap">
      <table className="table admin-table">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i} className={i > 0 ? "right" : undefined}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={j > 0 && typeof c === "number" ? "right num" : j > 0 ? "right" : undefined}>
                  {typeof c === "number" ? c.toLocaleString() : c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Daily page views as bars in the one data colour, with the busiest day labelled. */
function Daily({ daily }: { daily: AdminOverview["daily"] }) {
  const max = Math.max(1, ...daily.map((d) => d.views));
  const total = daily.reduce((s, d) => s + d.views, 0);
  if (!total) return <p className="admin-empty">No page views yet. Counting started when this panel went live.</p>;
  const w = 100 / daily.length;
  const peak = daily.reduce((a, b) => (b.views > a.views ? b : a));
  return (
    <figure className="admin-chart">
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label={`Page views per day, busiest ${day(peak.day)} with ${peak.views}`}>
        {daily.map((d, i) => {
          const h = (d.views / max) * 38;
          return <rect key={d.day} x={i * w + w * 0.15} y={40 - h} width={w * 0.7} height={h} rx={0.4} className={d === peak ? "peak" : undefined} />;
        })}
      </svg>
      <figcaption>
        <span>{day(daily[0].day)}</span>
        <span>
          Busiest: {day(peak.day)}, {peak.views.toLocaleString()} views
        </span>
        <span>{day(daily[daily.length - 1].day)}</span>
      </figcaption>
    </figure>
  );
}

function kindLabel(k: string): string {
  return ({ view: "Viewed", explain: "Explained", ask: "Asked", check: "Checked meaning", paste: "Pasted", study: "Study", search: "Searched" } as Record<string, string>)[k] ?? k;
}

function day(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

function ago(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 14) return `${Math.round(s / 86400)} days ago`;
  return day(iso);
}
