import { runAi } from "@/lib/ai/run";
import { AskSchema } from "@/lib/ai/schemas";
import { askPrompt } from "@/lib/explain";
import { badRequest, readAddress } from "@/lib/params";

/** POST /api/ask {owner, repo, sha, path, decl, question, history?}: a question about one declaration. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return badRequest();
  const a = readAddress((k) => body[k], true);
  const question = typeof body.question === "string" ? body.question.trim() : "";
  const history = Array.isArray(body.history)
    ? body.history
        .filter((h): h is { q: string; a: string } => !!h && typeof h.q === "string" && typeof h.a === "string")
        .slice(-6)
    : [];
  if (!a || question.length < 2 || question.length > 4000) return badRequest();
  return runAi({
    request,
    schema: AskSchema,
    name: "answer",
    prompt: () => askPrompt(a.owner, a.repo, a.sha, a.path, a.decl, question, history),
  });
}
