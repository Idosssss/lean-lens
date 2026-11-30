"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { track } from "@/lib/track";

/** Only these query parameters say which file or theorem was read; anything else is left out. */
const KEEP = ["path", "file", "decl"];

/** Counts one page view per address, for the admin panel. */
export function Analytics() {
  const pathname = usePathname();
  const params = useSearchParams();
  const query = KEEP.filter((k) => params.get(k)).map((k) => `${k}=${encodeURIComponent(params.get(k) ?? "")}`).join("&");

  useEffect(() => {
    if (pathname.startsWith("/admin")) return;
    track("view", query ? `${pathname}?${query}` : pathname);
  }, [pathname, query]);

  return null;
}
