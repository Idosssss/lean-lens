import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { SUPABASE_KEY, SUPABASE_URL, authConfigured } from "@/lib/supabase/config";

/**
 * Two jobs before a request reaches a page:
 *
 * 1. GitHub addresses. Replacing `github.com` with this site's domain in any GitHub link lands on the
 *    same thing here: /owner/repo/blob/<ref>/<path>, /tree/<ref>, /commit/<sha>, /blame/... A `#L42`
 *    in the link survives the redirect (browsers keep the fragment), and the reader scrolls to it.
 * 2. The Supabase session cookie is refreshed before routes that act as the user. Repository pages
 *    are public and skip this, so they stay fast and cacheable.
 */
const GITHUB_PATH = /^\/([\w.-]+)\/([\w.-]+)\/(blob|tree|commit|blame|raw)\/([^/]+)(?:\/(.*))?$/;

export async function proxy(request: NextRequest) {
  const gh = GITHUB_PATH.exec(request.nextUrl.pathname);
  if (gh) {
    const [, owner, repo, , ref, rest] = gh;
    const url = request.nextUrl.clone();
    url.pathname = `/${owner}/${repo.replace(/\.git$/, "")}`;
    url.search = "";
    url.searchParams.set("ref", decodeURIComponent(ref));
    const path = rest ? decodeURIComponent(rest).replace(/\/+$/, "") : "";
    if (path.endsWith(".lean")) url.searchParams.set("file", path);
    return NextResponse.redirect(url, 308);
  }

  let response = NextResponse.next({ request });
  if (!authConfigured()) return response;

  const supabase = createServerClient(SUPABASE_URL, SUPABASE_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list, headers) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
        for (const [k, v] of Object.entries(headers ?? {})) response.headers.set(k, v);
      },
    },
  });
  try {
    await supabase.auth.getClaims();
  } catch {
    // A stale or malformed session cookie must not break the request: carry on signed out, and
    // clear the Supabase cookies so the browser stops sending them.
    response = NextResponse.next({ request });
    for (const c of request.cookies.getAll()) if (c.name.startsWith("sb-")) response.cookies.delete(c.name);
  }
  return response;
}

export const config = {
  matcher: [
    "/account/:path*",
    "/api/:path*",
    "/auth/:path*",
    "/s/:path*",
    "/:owner/:repo/blob/:path*",
    "/:owner/:repo/tree/:path*",
    "/:owner/:repo/commit/:path*",
    "/:owner/:repo/blame/:path*",
    "/:owner/:repo/raw/:path*",
  ],
};
