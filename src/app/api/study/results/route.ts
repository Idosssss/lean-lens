import { exportResponses } from "@/lib/study/store";

/** GET /api/study/results: every stored response, for signed-in researchers only (checked in the database). */
export async function GET() {
  const out = await exportResponses();
  if (!out.ok) return Response.json({ error: out.error }, { status: out.status, headers: { "Cache-Control": "no-store" } });
  return Response.json({ rows: out.rows }, { headers: { "Cache-Control": "no-store" } });
}
