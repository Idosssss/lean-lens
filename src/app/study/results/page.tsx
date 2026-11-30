import type { Metadata } from "next";
import { Shell } from "@/components/Shell";
import { StudyResults } from "@/components/study/StudyResults";

export const metadata: Metadata = { title: "Study results", robots: { index: false } };

export default function StudyResultsPage() {
  return (
    <Shell>
      <div className="page-head study-page">
        <span className="eyebrow">The audit challenge</span>
        <h1 className="title">Study results</h1>
        <p className="finding">How well participants judged proofs, with plain code and with Lean Lens. Signed-in visitors see the summary; the researchers also see every response and can export them.</p>
        <StudyResults />
      </div>
    </Shell>
  );
}
