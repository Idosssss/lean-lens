import { githubErrorOf, isValidName } from "@/lib/github";
import { aiConfigured, explainDeclaration, explainErrorOf } from "@/lib/explain";

/**
 * GET /api/explain?owner=&repo=&sha=&path=&decl=
 *
 * Only explains a declaration that really exists in that file at that commit, so the
 * endpoint cannot be used as a general-purpose model proxy. Responses are pinned to a
 * commit and are cached at the CDN as well as in the remote cache.
 */

const WINDOW_MS = 60 * 60 * 1000;
const PER_HOUR = Number(process.env.LEAN_LENS_EXPLAIN_PER_HOUR ?? 40);
const hits = new Map<string, number[]>();

function limited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > PER_HOUR;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const owner = url.searchParams.get("owner") ?? "";
  const repo = url.searchParams.get("repo") ?? "";
  const sha = url.searchParams.get("sha") ?? "";
  const path = url.searchParams.get("path") ?? "";
  const decl = url.searchParams.get("decl") ?? "";

  if (!isValidName(owner) || !isValidName(repo) || !/^[0-9a-f]{40}$/.test(sha) || !path.endsWith(".lean") || path.includes("..") || !decl) {
    return Response.json({ error: "Missing or malformed parameters." }, { status: 400 });
  }

  if (!aiConfigured()) {
    return Response.json({ error: "AI explanations are switched off on this server: it has no ANTHROPIC_API_KEY." }, { status: 503 });
  }

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (limited(ip)) {
    return Response.json({ error: `You have asked for ${PER_HOUR} explanations this hour; try again later.` }, { status: 429 });
  }

  try {
    const explanation = await explainDeclaration(owner, repo, sha, path, decl);
    return Response.json(
      { explanation },
      { headers: { "Cache-Control": "public, s-maxage=31536000, stale-while-revalidate=86400" } },
    );
  } catch (e) {
    const known = explainErrorOf(e);
    if (known) return Response.json({ error: known.message }, { status: known.status });
    const gh = githubErrorOf(e);
    if (gh) return Response.json({ error: gh.message }, { status: gh.kind === "not_found" ? 404 : 502 });
    console.error("explain failed", e);
    return Response.json({ error: "The explanation failed unexpectedly." }, { status: 500 });
  }
}
