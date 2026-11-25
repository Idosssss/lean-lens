import Link from "next/link";
import { Shell } from "@/components/Shell";
import { RecentList } from "@/components/OpenForm";
import { OpenTabs } from "@/components/OpenTabs";
import { LiveExample } from "@/components/LiveExample";
import { LegendList } from "@/components/Legend";
import { ChatIcon, CheckIcon, ChevronIcon, FileIcon } from "@/components/icons";
import { EXAMPLES, FLAWS, TOUR_HREF, exampleHref } from "@/lib/examples";
import { Spotlight } from "@/components/Spotlight";

const SOURCES = [
  {
    tile: "tile-green",
    icon: <CheckIcon size={18} />,
    title: "Lean",
    text: "When a repository ships a report built by Lean, each result shows exactly which axioms its proof rests on. Only Lean can say “proved”.",
  },
  {
    tile: "tile-blue",
    icon: <FileIcon size={18} />,
    title: "The text",
    text: "Every file is read with comments and strings ignored, to find sorry, admit, axioms and native_decide. The lemmas a proof names are followed through the repository, four levels deep; other libraries are not read.",
  },
  {
    tile: "tile-gray",
    icon: <ChatIcon size={18} />,
    title: "AI, with your key",
    text: "Claude, ChatGPT or Gemini writes the statement in mathematical language and a short proof sketch. It explains; it never changes a label.",
  },
];

export default function Home() {
  return (
    <Shell>
      <section className="hero">
        <Doodles />
        <div className="hero-text">
          <h1 className="hero-title">
            Read a{" "}
            <span className="glow-word">
              Lean
              <span className="sparkles" aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
                <i />
              </span>
            </span>{" "}
            repository <span className="marker">like a paper</span>
          </h1>
          <p className="hero-sub">
            Each theorem appears in mathematical language beside its Lean code, with a plain account of what Lean has checked and what
            it has not.
          </p>
        </div>
        <div className="open">
          <OpenTabs />
          <RecentList />
          <Link href={TOUR_HREF} className="tour-link">
              New here? Take the one-minute tour
              <svg width="34" height="12" viewBox="0 0 34 12" fill="none" aria-hidden="true">
                <path d="M1 6c6-4 12 4 18 0s9-3 12 0" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                <path d="m27 2 4 4-4 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
          </Link>
        </div>
      </section>
      <LiveExample />

      <section className="section reveal" id="examples" aria-labelledby="examples-h">
        <div className="section-head">
          <div>
            <span className="eyebrow">Examples</span>
            <h2 className="section-title" id="examples-h">
              Start with an <span className="stamp">example</span>
            </h2>
          </div>
        </div>
        <h3 className="example-group">Mathematics</h3>
        <ul className="example-grid">
          {EXAMPLES.filter((e) => e.group === "math").map((e, i) => (
            <li key={e.file}>
              <Spotlight className="card example-card lift">
                <Link href={exampleHref(e)} className="example-link">
                  <div className="example-top">
                    <span className="example-num" aria-hidden="true">
                      {i + 1}
                    </span>
                    <code className="example-repo">
                      {e.owner}/{e.repo}
                    </code>
                  </div>
                  <div className="example-title">{e.title}</div>
                  <div className="example-what">{e.what}</div>
                  <div className="example-preview" aria-hidden="true">
                    <span>{e.preview}</span>
                  </div>
                  <span className="example-go">
                    Read it <ChevronIcon />
                  </span>
                </Link>
              </Spotlight>
            </li>
          ))}
        </ul>

        <div className="flaw-head">
          <h3 className="example-group" id="flaws-h">
            Spot the <span className="lens">flaw</span>
          </h3>
          <p>
            A green badge is only worth trusting if the red ones appear when they should. Three proofs Lean accepts, each wrong in a
            different way.
          </p>
        </div>
        <ul className="flaw-grid" aria-labelledby="flaws-h">
          {FLAWS.map((f) => (
            <li key={f.case}>
              <Link href={`/paste?case=${f.case}`} className="card flaw-card lift">
                <span className="flaw-says">
                  Lean says <span className={`pill pill-${f.tone}`}>{f.badge}</span>
                </span>
                <span className="flaw-title">{f.title}</span>
                <code className="flaw-code">{f.preview}</code>
                <span className="flaw-what">{f.what}</span>
                <span className="flaw-go">
                  Find it <ChevronIcon />
                </span>
              </Link>
            </li>
          ))}
        </ul>

        <h3 className="example-group">Computer science</h3>
        <ul className="cs-list">
          {EXAMPLES.filter((e) => e.group === "cs").map((e) => (
            <li key={e.file}>
              <Link href={exampleHref(e)} className="cs-row">
                <span className="cs-title">{e.title}</span>
                <code className="example-repo">
                  {e.owner}/{e.repo}
                </code>
                <span className="cs-what">{e.what}</span>
                <ChevronIcon />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="section reveal" aria-labelledby="sources-h">
        <div className="section-head">
          <div>
            <span className="eyebrow">Trust</span>
            <h2 className="section-title" id="sources-h">
              Every fact says <span className="squiggle">where it came from</span>
            </h2>
          </div>
        </div>
        <p className="section-sub">Three sources, in order of trust. A page never mixes them up.</p>
        <div className="sources steps-flow">
          {SOURCES.map((s, i) => (
            <Spotlight className={`card source lift source-${i + 1}`} key={s.title}>
              <span className="source-step" aria-hidden="true">
                {i + 1}
              </span>
              <span className={`tile ${s.tile}`} aria-hidden="true">
                {s.icon}
              </span>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </Spotlight>
          ))}
        </div>
        <div className="trust-scale" aria-hidden="true">
          <span>Checked</span>
          <i />
          <span>Explained</span>
        </div>
      </section>

      <section className="section reveal" aria-labelledby="legend-h">
        <div className="section-head">
          <div>
            <span className="eyebrow">Labels</span>
            <h2 className="section-title" id="legend-h">
              What the{" "}
              <span className="sketch-box">
                labels
                <svg viewBox="0 0 120 50" preserveAspectRatio="none" aria-hidden="true">
                  <path d="M6 9 C 30 4, 80 5, 113 8 C 116 20, 115 34, 112 43 C 80 46, 36 47, 7 44 C 4 32, 5 20, 8 6" pathLength={1} />
                </svg>
              </span>{" "}
              mean
            </h2>
          </div>
          <Link href="/about">How each check is made</Link>
        </div>
        <div className="labels-layout">
          <div className="labels-intro">
            <p>
              The same five words appear on every page. Green means Lean itself checked it; everything else tells you exactly what is
              missing, or that nobody has checked yet.
            </p>
            <div className="pill-fan" aria-hidden="true">
              <span className="pill pill-positive">Proved</span>
              <span className="pill pill-warning">Uses an axiom</span>
              <span className="pill pill-negative">Uses sorry</span>
            </div>
          </div>
          <div className="card legend-wide">
            <div className="card-body" style={{ paddingTop: 6, paddingBottom: 10 }}>
              <LegendList />
            </div>
          </div>
        </div>
      </section>
    </Shell>
  );
}

/** Faint hand-drawn symbols drifting behind the hero. Decorative only. */
function Doodles() {
  const marks: [string, string, string, string][] = [
    // symbol, left, top, delay
    ["∫", "4%", "12%", "0s"],
    ["∑", "46%", "4%", "-3s"],
    ["π", "92%", "10%", "-6s"],
    ["∀", "2%", "70%", "-2s"],
    ["⊢", "40%", "86%", "-5s"],
    ["ℕ", "88%", "78%", "-8s"],
    ["∞", "60%", "60%", "-4s"],
    ["√", "24%", "40%", "-7s"],
  ];
  return (
    <div className="doodles" aria-hidden="true">
      {marks.map(([m, left, top, delay]) => (
        <span key={m} style={{ left, top, animationDelay: delay }}>
          {m}
        </span>
      ))}
    </div>
  );
}
