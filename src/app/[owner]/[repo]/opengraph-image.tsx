import { ogImage, OG_SIZE } from "@/lib/og";

export const alt = "A Lean repository on Lean Lens";
export const size = OG_SIZE;
export const contentType = "image/png";

// Only the address is used: a preview must be quick and must not spend GitHub requests.
export default async function Image({ params }: { params: Promise<{ owner: string; repo: string }> }) {
  const { owner, repo } = await params;
  const safe = (s: string) => decodeURIComponent(s).replace(/[^\w.-]/g, "").slice(0, 60);
  return ogImage({
    eyebrow: safe(owner),
    title: safe(repo),
    subtitle: "Every theorem in mathematical language beside its Lean code, with what Lean has checked.",
  });
}
