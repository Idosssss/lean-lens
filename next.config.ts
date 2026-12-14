import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Mathlib's docstrings are read from disk on the server (src/lib/mathlib-docs.ts): ship the file with every route.
  outputFileTracingIncludes: { "/**": ["./src/data/mathlib-docs.json"] },
};

export default nextConfig;
