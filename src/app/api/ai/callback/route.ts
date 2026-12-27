import { NextResponse, type NextRequest } from "next/server";
import { storeKey } from "@/lib/ai/save-key";
import { safeNext } from "@/lib/safe-next";
import { currentUser } from "@/lib/supabase/server";

/** OpenRouter sends the reader back here with a one-time code, exchanged for a key that is saved encrypted. */
export async function GET(request: NextRequest) {
  let saved: { verifier?: unknown; next?: unknown } = {};
  try {
    saved = JSON.parse(request.cookies.get("ll-ai-connect")?.value ?? "{}");
  } catch {
    // An unreadable cookie is the same as none: the connection did not start here.
  }
  const next = safeNext(typeof saved.next === "string" ? saved.next : null);
  const back = (to: string) => {
    const res = NextResponse.redirect(new URL(to, request.url));
    res.cookies.set("ll-ai-connect", "", { path: "/api/ai", maxAge: 0 });
    return res;
  };
  const failed = () => back("/account?error=ai#keys-h");
  const code = request.nextUrl.searchParams.get("code");
  const user = await currentUser();
  if (!code || !user || typeof saved.verifier !== "string") return failed();
  try {
    const res = await fetch("https://openrouter.ai/api/v1/auth/keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, code_verifier: saved.verifier, code_challenge_method: "S256" }),
      signal: AbortSignal.timeout(15_000),
    });
    const key = res.ok ? ((await res.json()) as { key?: unknown }).key : null;
    if (typeof key !== "string" || key.length < 20) return failed();
    return (await storeKey(user.id, "openrouter", key)).ok ? back(next) : failed();
  } catch {
    return failed();
  }
}
