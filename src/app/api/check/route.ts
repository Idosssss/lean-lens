import { runAi } from "@/lib/ai/run";
import { CheckSchema } from "@/lib/ai/schemas";
import { checkPrompt } from "@/lib/explain";
import { badRequest, readAddress } from "@/lib/params";

/** POST /api/check {owner, repo, sha, path, decl, intended}: does the Lean say what the reader means? */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return badRequest();
  const a = readAddress((k) => body[k], true);
  const intended = typeof body.intended === "string" ? body.intended.trim() : "";
  if (!a || intended.length < 3 || intended.length > 4000) return badRequest();
  return runAi({
    request,
    schema: CheckSchema,
    name: "meaning_check",
    prompt: () => checkPrompt(a.owner, a.repo, a.sha, a.path, a.decl, intended),
  });
}
