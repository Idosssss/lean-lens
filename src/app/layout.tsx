import type { Metadata } from "next";
import { Suspense } from "react";
import { Caveat } from "next/font/google";
import { NavProgress } from "@/components/NavProgress";
import { Analytics } from "@/components/Analytics";
import { FX } from "@/components/FX";
import "katex/dist/katex.min.css";
import "./globals.css";
import "./effects.css";
import "./revamp.css";

export const metadata: Metadata = {
  title: { default: "Lean Lens", template: "%s · Lean Lens" },
  description:
    "Read a Lean 4 repository like a math paper: each theorem in mathematical language beside its Lean code, with what Lean has and has not checked.",
};

// A marker-style hand for the drawings only; the interface keeps system fonts, as in Cutline.
const hand = Caveat({ subsets: ["latin"], weight: ["500", "700"], variable: "--font-hand" });

// System fonts, as in Cutline: SF Pro on Apple devices, the platform's own sans elsewhere.
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={hand.variable}>
      <body>
        {/* Reads the address, so it streams in on its own and never holds up a page. */}
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        <Suspense fallback={null}>
          <Analytics />
        </Suspense>
        <FX />
        {children}
      </body>
    </html>
  );
}
