import { runAi } from "@/lib/ai/run";
import { FileExplanationSchema } from "@/lib/ai/schemas";
import { explainFileWithSiteKey, filePrompt } from "@/lib/explain";
import { badRequest, readAddress } from "@/lib/params";

/** GET /api/explain-file?owner=&repo=&sha=&path=[&provider=]: one sentence of mathematics per declaration. */
export async function GET(request: Request) {
  const sp = new URL(request.url).searchParams;
  const a = readAddress((k) => sp.get(k), false);
  if (!a) return badRequest();
  return runAi({
    request,
    schema: FileExplanationSchema,
    name: "file_explanation",
    prompt: () => filePrompt(a.owner, a.repo, a.sha, a.path),
    cache: { kind: "file", key: `${a.owner}/${a.repo}@${a.sha}:${a.path}` },
    siteCached: () => explainFileWithSiteKey(a.owner, a.repo, a.sha, a.path),
  });
}
