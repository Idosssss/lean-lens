import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Lean Lens",
    short_name: "Lean Lens",
    description: "Read a Lean repository like a paper.",
    start_url: "/",
    display: "standalone",
    background_color: "#eef1f6",
    theme_color: "#1a73e8",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
