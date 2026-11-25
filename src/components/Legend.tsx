/** What each status means. Shown on the home screen and the about page, so the words are the same everywhere. */
export const LEGEND: { label: string; tone: string; source: string; meaning: string }[] = [
  { label: "Proved", tone: "positive", source: "Lean", meaning: "Lean checked the proof and it uses only Lean's three standard axioms. The only green you will see." },
  { label: "Uses sorry", tone: "negative", source: "Lean", meaning: "Lean reports a gap: this proof, or a lemma under it, contains sorry." },
  { label: "Uses an axiom", tone: "warning", source: "Lean", meaning: "The proof assumes something beyond the standard axioms. Read which one." },
  { label: "Contains sorry", tone: "negative", source: "text", meaning: "The word sorry (or admit) is written in this declaration's code." },
  { label: "No sorry in text", tone: "neutral", source: "text", meaning: "Nothing suspicious is written here, or in the repository's lemmas it was traced to. Not a proof: Lean was not run, and other libraries, tactics and notation were not followed." },
];

export function LegendList() {
  return (
    <div>
      {LEGEND.map((l) => (
        <div className="legend-row" key={l.label + l.source}>
          <div>
            <span className={`pill pill-${l.tone}`}>{l.label}</span>
            <span className="source-tag">{l.source === "Lean" ? "from Lean" : "from text"}</span>
          </div>
          <div>{l.meaning}</div>
        </div>
      ))}
    </div>
  );
}
