import Link from "next/link";
import { Shell } from "@/components/Shell";
import { RecentList } from "@/components/OpenForm";
import { OpenTabs } from "@/components/OpenTabs";
import { HeroSketch } from "@/components/HeroSketch";
import { ArrowIcon, ChatIcon, CheckIcon, FileIcon } from "@/components/icons";
import { ALSO_EXPLAINED, EXAMPLES, EXPLAINED, FLAWS, TOUR_HREF, exampleHref, explainedHref } from "@/lib/examples";
import { leanSpans } from "@/components/LeanSnippet";

const SOURCES = [
  {
    tone: "lean",
    icon: <CheckIcon size={18} />,
    title: "Lean",
    label: <span className="pill pill-positive">Proved</span>,
    text: "When a repository ships a report built by Lean, each result shows the axioms its proof rests on. Only Lean can say “proved”.",
  },
  {
    tone: "text",
    icon: <FileIcon size={18} />,
    title: "The text",
    label: <span className="pill pill-neutral">No sorry in text</span>,
    text: "Files are read for sorry, admit, axioms and native_decide, following the lemmas a proof names through the repository.",
  },
  {
    tone: "ai",
    icon: <ChatIcon size={18} />,
    title: "AI",
    label: <span className="trust-tag">Explanation only</span>,
    text: "Explains each proof step by step beside its Lean, and answers questions. It explains; it never changes a label.",
  },
];

export default function Home() {
  return (
    <Shell>
      <section className="home-hero">
        <Doodles />
        <div className="home-hero-text">
          <h1 className="home-title">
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
            repository <br className="title-break" />
            <span className="marker">like a paper</span>
          </h1>
          <p className="home-sub">
            Each theorem in mathematical language beside its Lean code, with a plain account of what Lean has checked and what it has
            not.
          </p>
          <div className="home-open">
            <OpenTabs />
            <RecentList />
          </div>
          <Link href={TOUR_HREF} className="home-tour">
            New here? Take the one-minute tour <ArrowIcon size={15} />
          </Link>
        </div>
      </section>

      <section className="home-showcase" aria-label="How a theorem is read">
        <HeroSketch />
      </section>

      <section className="home-section" id="explained" aria-labelledby="explained-h">
        <div className="home-head">
          <h2 id="explained-h">Research proofs, one step at a time</h2>
          <p>Yuval Filmus&apos;s formalizations, every step explained beside the Lean line that carries it out. Nothing to set up.</p>
        </div>
        <ul className="home-cards">
          {EXPLAINED.map((e) => (
            <li key={e.repo}>
              <Link href={explainedHref(e)} className="home-card">
                <span className="home-card-math" aria-hidden="true">
                  {e.preview}
                </span>
                <span className="home-card-title">{e.title}</span>
                <span className="home-card-text">{e.what}</span>
                <span className="home-card-foot">
                  <code>{e.repo}</code>
                  <span className="btn-line home-go">
                    Read <ArrowIcon size={15} />
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="home-also">
          Also explained:
          {ALSO_EXPLAINED.map((e) => (
            <Link key={e.repo} href={explainedHref(e)} className="btn-line">
              {e.title} <ArrowIcon size={15} />
            </Link>
          ))}
        </p>
      </section>

      <section className="home-section" id="examples" aria-labelledby="examples-h">
        <div className="home-head">
          <h2 id="examples-h">
            Start with an <span className="stamp">example</span>
          </h2>
          <p>Three formalizations, from a first read to research mathematics.</p>
        </div>
        <ul className="home-cards">
          {EXAMPLES.filter((e) => e.group === "math").map((e) => (
            <li key={e.file}>
              <Link href={exampleHref(e)} className="home-card">
                <span className="home-card-math" aria-hidden="true">
                  {e.preview}
                </span>
                <span className="home-card-title">{e.title}</span>
                <span className="home-card-text">{e.what}</span>
                <span className="home-card-foot">
                  <code>
                    {e.owner}/{e.repo}
                  </code>
                  <span className="btn-line home-go">
                    Read <ArrowIcon size={15} />
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="home-section" aria-labelledby="flaws-h">
        <div className="home-head">
          <h2 id="flaws-h">
            Spot the{" "}
            <span className="sketch-box">
              flaw
              <svg viewBox="0 0 120 50" preserveAspectRatio="none" aria-hidden="true">
                <path d="M6 9 C 30 4, 80 5, 113 8 C 116 20, 115 34, 112 43 C 80 46, 36 47, 7 44 C 4 32, 5 20, 8 6" pathLength={1} />
              </svg>
            </span>
          </h2>
          <p>Three proofs that Lean accepts, each misleading in a different way. Lean Lens points at the exact line.</p>
        </div>
        <ul className="home-cards">
          {FLAWS.map((f) => (
            <li key={f.case}>
              <Link href={`/paste?case=${f.case}`} className="home-card">
                <span className="home-card-verdict">
                  Lean says <span className={`pill pill-${f.tone}`}>{f.badge}</span>
                </span>
                <span className="home-card-title">{f.title}</span>
                <span className="flaw-rows">
                  <span className="flaw-row">
                    <span className="flaw-key">Claims</span>
                    <span>{f.claims}</span>
                  </span>
                  <span className="flaw-row">
                    <span className="flaw-key">The flaw</span>
                    <span>{f.wrong}</span>
                  </span>
                </span>
                <code className="flaw-line">
                  {leanSpans(f.code.before, "b")}
                  <mark>{leanSpans(f.code.flaw, "f")}</mark>
                  {leanSpans(f.code.after, "a")}
                </code>
                <span className="home-card-foot">
                  <span />
                  <span className="btn-line home-go">
                    See how it is caught <ArrowIcon size={15} />
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <Link href="/study" className="home-challenge">
          <span className="home-challenge-text">
            <strong>Could you have caught them?</strong> The audit challenge gives you four short proofs to judge, with and without Lean Lens.
            10 to 12 minutes. No name asked.
          </span>
          <span className="btn btn-primary home-challenge-go">
            Take the challenge <ArrowIcon size={15} />
          </span>
        </Link>
      </section>

      <section className="home-section" aria-labelledby="trust-h">
        <div className="home-head">
          <h2 id="trust-h">
            Every fact says <span className="squiggle">where it came from</span>
          </h2>
          <Link href="/about" className="btn-line">
            How trust works <ArrowIcon size={15} />
          </Link>
        </div>
        <ol className="trust-flow">
          {SOURCES.map((src, i) => (
            <li key={src.title} className="trust-item">
              {i > 0 && (
                <span className="trust-arrow" aria-hidden="true">
                  <ArrowIcon size={16} />
                </span>
              )}
              <div className={`trust-step ${src.tone}`}>
                <div className="trust-top">
                  <span className="trust-icon" aria-hidden="true">
                    {src.icon}
                  </span>
                  {src.label}
                </div>
                <h3>{src.title}</h3>
                <p>{src.text}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="trust-scale" aria-hidden="true">
          <span>Checked</span>
          <i />
          <span>Explained</span>
        </div>
      </section>

      <section className="home-section home-cs" aria-labelledby="cs-h">
        <div className="home-head">
          <h2 id="cs-h">Computer science</h2>
        </div>
        <ul className="home-list">
          {EXAMPLES.filter((e) => e.group === "cs").map((e) => (
            <li key={e.file}>
              <Link href={exampleHref(e)}>
                <span className="home-list-title">{e.title}</span>
                <span className="home-list-text">{e.what}</span>
                <span className="btn-line">
                  Open <ArrowIcon size={15} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </Shell>
  );
}

/** Faint hand-drawn symbols drifting behind the hero. Decorative only. */
function Doodles() {
  const marks: [string, string, string, string][] = [
    // symbol, left, top, delay
    ["∫", "2%", "10%", "0s"],
    ["∑", "44%", "6%", "-3s"],
    ["π", "94%", "8%", "-6s"],
    ["∀", "1%", "78%", "-2s"],
    ["⊢", "40%", "88%", "-5s"],
    ["ℕ", "96%", "82%", "-8s"],
    ["∞", "50%", "52%", "-4s"],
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
