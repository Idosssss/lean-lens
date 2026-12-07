import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

/** The pages worth finding from a search engine: the guides and the worked examples on the home page. */
export default function sitemap(): MetadataRoute.Sitemap {
  const pages = ["", "/about", "/report", "/paste", "/search", "/study", "/translator", "/accuracy", "/privacy"];
  const examples = [
    "/leanprover-community/mathlib4?file=Mathlib%2FData%2FNat%2FPrime%2FInfinite.lean",
    "/leanprover-community/mathlib4?file=Mathlib%2FNumberTheory%2FSumFourSquares.lean",
    "/teorth/pfr",
  ];
  return [...pages, ...examples].map((p) => ({ url: `${SITE_URL}${p}`, changeFrequency: "weekly", priority: p === "" ? 1 : 0.6 }));
}
