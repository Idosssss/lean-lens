import type { Metadata } from "next";
import "katex/dist/katex.min.css";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Lean Lens", template: "%s · Lean Lens" },
  description:
    "Read a Lean 4 repository like a math paper: each theorem in mathematical language beside its Lean code, with what Lean has and has not checked.",
};

// System fonts, as in Cutline: SF Pro on Apple devices, the platform's own sans elsewhere.
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
