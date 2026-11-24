import { NextResponse, type NextRequest } from "next/server";
import { authConfigured } from "@/lib/supabase/config";
import { supabaseServer } from "@/lib/supabase/server";
import { safeNext } from "@/lib/safe-next";

/** GET /auth/login?next=/path → Google, then back to /auth/callback. */
export async function GET(request: NextRequest) {
  const next = safeNext(request.nextUrl.searchParams.get("next"));
  if (!authConfigured()) return NextResponse.redirect(new URL(`/account?error=auth-off`, request.url));
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${request.nextUrl.origin}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error || !data.url) return NextResponse.redirect(new URL(`/account?error=login`, request.url));
  return NextResponse.redirect(data.url);
}
