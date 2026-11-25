import type { Metadata } from "next";
import { PasteAudit } from "@/components/PasteAudit";
import { Shell } from "@/components/Shell";

export const metadata: Metadata = {
  title: "Paste Lean code",
  description: "Paste a Lean proof and see what it states, what it assumes and where it is unfinished, without a repository.",
};

export default function PastePage() {
  return (
    <Shell>
      <div className="page-head plain-page paste-page">
        <span className="eyebrow">No repository needed</span>
        <h1 className="title">Paste Lean code</h1>
        <p className="finding">
          Just got a proof from Claude or ChatGPT? Paste it here to read its statement in mathematics, the assumptions it adds, the
          definitions it relies on, and every sorry or axiom under it.
        </p>
        <PasteAudit />
      </div>
    </Shell>
  );
}
