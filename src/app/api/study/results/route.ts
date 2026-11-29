import { badRequest } from "@/lib/params";
import { exportResponses } from "@/lib/study/store";

/** POST /api/study/results {token}: every stored response, for the researchers. The token is checked in the database. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { token?: unknown } | null;
  const token = typeof body?.token === "string" ? body.token.trim() : "";
  if (token.length < 8 || token.length > 200) return badRequest();
  const out = await exportResponses(token);
  if (!out.ok) return Response.json({ error: out.error }, { status: out.status });
  return Response.json({ rows: out.rows }, { headers: { "Cache-Control": "no-store" } });
}
