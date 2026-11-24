"use client";

import { createBrowserClient } from "@supabase/ssr";
import { SUPABASE_KEY, SUPABASE_URL, authConfigured } from "./config";

export function supabaseBrowser() {
  if (!authConfigured()) return null;
  return createBrowserClient(SUPABASE_URL, SUPABASE_KEY);
}
