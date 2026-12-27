import type { Metadata } from "next";
import { Shell } from "@/components/Shell";
import { StudyFlow } from "@/components/study/StudyFlow";

export const metadata: Metadata = {
  title: "The Lean audit challenge",
  description: "Four short Lean proofs: can you tell which ones prove what they claim? A 10–12 minute study for mathematicians.",
  robots: { index: false },
};

export default function StudyPage() {
  return (
    <Shell focus="The Lean audit challenge">
      <div className="page-head study-page">
        <StudyFlow />
      </div>
    </Shell>
  );
}
