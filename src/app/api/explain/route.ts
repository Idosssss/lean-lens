import { runAi } from "@/lib/ai/run";
import { ExplanationSchema } from "@/lib/ai/schemas";
import { declPrompt, explainWithSiteKey } from "@/lib/explain";
import { badRequest, readAddress } from "@/lib/params";

/**
 * GET /api/explain?owner=&repo=&sha=&path=&decl=[&provider=]
 * Only explains a declaration that really exists in that file at that commit, so the
 * endpoint cannot be used as a general-purpose model proxy.
 */
export async function GET(request: Request) {
  const sp = new URL(request.url).searchParams;
  const a = readAddress((k) => sp.get(k), true);
  if (!a) return badRequest();
  return runAi({
    request,
    schema: ExplanationSchema,
    name: "explanation",
    prompt: () => declPrompt(a.owner, a.repo, a.sha, a.path, a.decl),
    cache: { kind: "decl", key: `${a.owner}/${a.repo}@${a.sha}:${a.path}#${a.decl}` },
    siteCached: () => explainWithSiteKey(a.owner, a.repo, a.sha, a.path, a.decl),
  });
}
