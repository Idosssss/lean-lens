import { ogImage, OG_SIZE } from "@/lib/og";

export const alt = "Lean Lens: read a Lean repository like a paper";
export const size = OG_SIZE;
export const contentType = "image/png";

export default function Image() {
  return ogImage({
    eyebrow: "For mathematicians reading Lean",
    title: "Read a Lean repository like a paper",
    subtitle: "Each theorem in mathematical language beside its Lean code, with what Lean has checked and what it has not.",
  });
}
