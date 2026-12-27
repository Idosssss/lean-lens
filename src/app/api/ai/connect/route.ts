import { createHash, randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/lib/safe-next";
import { currentUser } from "@/lib/supabase/server";

/**
 * GET /api/ai/connect?next=/path: free AI in one click. The reader approves on OpenRouter's site, with
 * their own free account, and comes back to /api/ai/callback with a one-time code (OAuth with PKCE).
 * The verifier stays in an httpOnly cookie, so a code from someone else's sign-in cannot be used here.
 */
export async function GET(request: NextRequest) {
  const next = safeNext(request.nextUrl.searchParams.get("next"));
  if (!(await currentUser())) {
    const login = new URL("/auth/login", request.url);
    login.searchParams.set("next", `/api/ai/connect?next=${encodeURIComponent(next)}`);
    return NextResponse.redirect(login);
  }
  const verifier = randomBytes(48).toString("base64url");
  const auth = new URL("https://openrouter.ai/auth");
  auth.searchParams.set("callback_url", `${request.nextUrl.origin}/api/ai/callback`);
  auth.searchParams.set("code_challenge", createHash("sha256").update(verifier).digest("base64url"));
  auth.searchParams.set("code_challenge_method", "S256");
  const res = NextResponse.redirect(auth);
  res.cookies.set("ll-ai-connect", JSON.stringify({ verifier, next }), {
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: "/api/ai",
    maxAge: 600,
  });
  return res;
}
