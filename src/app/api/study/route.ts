import { badRequest } from "@/lib/params";
import { StudyResponseSchema } from "@/lib/study/schema";
import { saveResponse, studyStorageConfigured } from "@/lib/study/store";

/** POST /api/study {StudyResponse}: store one participant's answers. Anonymous; nothing about the visitor is added. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = StudyResponseSchema.safeParse(body);
  if (!parsed.success) return badRequest();
  if (!studyStorageConfigured()) return Response.json({ stored: false, reason: "no-database" }, { status: 503 });
  const stored = await saveResponse(parsed.data);
  return Response.json({ stored }, { status: stored ? 200 : 500 });
}
