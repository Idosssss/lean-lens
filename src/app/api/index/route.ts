import { githubErrorOf, isValidName } from "@/lib/github";
import { repoIndex } from "@/lib/repo-index";
import { folderParam } from "@/lib/repo";

/** GET /api/index?owner=&repo=&sha=[&folder=] — every file and declaration (of one folder, if given), for ⌘K. Pinned to a commit, so cached hard. */
export async function GET(request: Request) {
  const sp = new URL(request.url).searchParams;
  const owner = sp.get("owner") ?? "";
  const repo = sp.get("repo") ?? "";
  const sha = sp.get("sha") ?? "";
  if (!isValidName(owner) || !isValidName(repo) || !/^[0-9a-f]{40}$/.test(sha)) {
    return Response.json({ error: "Missing or malformed parameters." }, { status: 400 });
  }
  try {
    const index = await repoIndex(owner, repo, sha, folderParam(sp.get("folder") ?? undefined));
    // A commit never changes, so a complete index is kept a year; one with unread files only a minute.
    const cache = index.incomplete ? "public, s-maxage=60" : "public, s-maxage=31536000, stale-while-revalidate=86400";
    return Response.json(index, { headers: { "Cache-Control": cache } });
  } catch (e) {
    const gh = githubErrorOf(e);
    return Response.json({ error: gh?.message ?? "Could not list the repository." }, { status: gh?.kind === "not_found" ? 404 : 502 });
  }
}
