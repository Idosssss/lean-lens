import type { Metadata, Viewport } from "next";
import { SITE_URL } from "@/lib/site";
import { Suspense } from "react";
import { Caveat } from "next/font/google";
import { NavProgress } from "@/components/NavProgress";
import { Analytics } from "@/components/Analytics";
import { FX } from "@/components/FX";
import "katex/dist/katex.min.css";
import "./globals.css";
import "./effects.css";
import "./revamp.css";

const DESCRIPTION =
  "Read a Lean 4 repository like a math paper: each theorem in mathematical language beside its Lean code, with what Lean has and has not checked.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "Lean Lens", template: "%s · Lean Lens" },
  description: DESCRIPTION,
  applicationName: "Lean Lens",
  openGraph: { type: "website", siteName: "Lean Lens", description: DESCRIPTION },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = { themeColor: "#eef1f6" };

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
