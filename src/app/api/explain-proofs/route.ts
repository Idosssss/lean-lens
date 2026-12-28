import { runAi } from "@/lib/ai/run";
import { ProofsSchema } from "@/lib/ai/schemas";
import { proofsPrompt } from "@/lib/explain";
import { badRequest, readAddress } from "@/lib/params";

/** GET /api/explain-proofs?owner=&repo=&sha=&path=&decl=: the group of proofs that starts at `decl`, written out for the Paper view. */
export async function GET(request: Request) {
  const sp = new URL(request.url).searchParams;
  const a = readAddress((k) => sp.get(k), true);
  if (!a) return badRequest();
  return runAi({
    request,
    schema: ProofsSchema,
    name: "proofs",
    prompt: () => proofsPrompt(a.owner, a.repo, a.sha, a.path, a.decl),
    // Kept with the file explanations: the shared library knows two kinds, and this is about a file.
    cache: { kind: "file", key: `${a.owner}/${a.repo}@${a.sha}:${a.path}~proofs:${a.decl}` },
  });
}
