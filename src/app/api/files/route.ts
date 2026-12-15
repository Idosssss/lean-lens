import { getFolderTree, getTree, githubErrorOf, isValidName } from "@/lib/github";
import { folderParam } from "@/lib/repo";
import { buildDirs, levelOf, searchFiles, type FinderFile } from "@/lib/filetree";

/** The tree last asked for, kept in memory: opening folders one after another reads the same commit. */
let last: { key: string; files: FinderFile[]; root: ReturnType<typeof buildDirs> } | null = null;

/**
 * GET /api/files?owner=&repo=&sha=&dir=  — what one folder holds (large repositories, opened folder by folder)
 * GET /api/files?owner=&repo=&sha=&q=    — the first 200 files whose path contains every word of q
 * Either takes &folder= when only one folder of the repository is open.
 * Pinned to a commit, so cached hard.
 */
export async function GET(request: Request) {
  const sp = new URL(request.url).searchParams;
  const owner = sp.get("owner") ?? "";
  const repo = sp.get("repo") ?? "";
  const sha = sp.get("sha") ?? "";
  if (!isValidName(owner) || !isValidName(repo) || !/^[0-9a-f]{40}$/.test(sha)) {
    return Response.json({ error: "Missing or malformed parameters." }, { status: 400 });
  }
  try {
    const folder = folderParam(sp.get("folder") ?? undefined);
    const key = `${owner}/${repo}@${sha}:${folder ?? ""}`;
    if (last?.key !== key) {
      const tree = folder ? await getFolderTree(owner, repo, sha, folder) : await getTree(owner, repo, sha);
      const files = tree.leanFiles.map((f) => ({ path: f.path, kb: f.size / 1024, verified: false }));
      last = { key, files, root: buildDirs(files) };
    }
    const headers = { "Cache-Control": "public, s-maxage=31536000, stale-while-revalidate=86400" };
    const q = sp.get("q");
    if (q !== null) return Response.json(searchFiles(last.files, q.slice(0, 200), 200), { headers });
    const level = levelOf(last.root, (sp.get("dir") ?? "").slice(0, 1000));
    if (!level) return Response.json({ error: "No such folder at this commit." }, { status: 404 });
    return Response.json(level, { headers });
  } catch (e) {
    const gh = githubErrorOf(e);
    return Response.json({ error: gh?.message ?? "Could not list the repository." }, { status: gh?.kind === "not_found" ? 404 : 502 });
  }
}
