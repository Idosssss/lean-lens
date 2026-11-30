import type { Metadata } from "next";
import { Shell } from "@/components/Shell";
import { StudyResults } from "@/components/study/StudyResults";

export const metadata: Metadata = { title: "Study results", robots: { index: false } };

export default function StudyResultsPage() {
  return (
    <Shell>
      <div className="page-head study-page">
        <span className="eyebrow">For the researchers</span>
        <h1 className="title">Study results</h1>
        <p className="finding">Responses to the Lean audit challenge, compared between plain code and Lean Lens. Export them for analysis.</p>
        <StudyResults />
      </div>
    </Shell>
  );
}
