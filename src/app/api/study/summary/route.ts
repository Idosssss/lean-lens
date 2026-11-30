import { readSummary } from "@/lib/study/store";

/** GET /api/study/summary: the study's numbers for any signed-in visitor, without individual responses. */
export async function GET() {
  const out = await readSummary();
  if (!out.ok) return Response.json({ error: out.error }, { status: out.status, headers: { "Cache-Control": "no-store" } });
  return Response.json({ summary: out.summary }, { headers: { "Cache-Control": "no-store" } });
}
