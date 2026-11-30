import { z } from "zod";
import { STUDY_ITEMS } from "./items";

const ids = STUDY_ITEMS.map((i) => i.id) as [string, ...string[]];
const scale = z.number().int().min(1).max(5);
const text = (max: number) => z.string().max(max).transform((s) => s.trim());

/** What /api/study accepts. Mirrors StudyResponse in items.ts; nothing identifying is asked for. */
export const StudyResponseSchema = z.object({
  id: z.uuid(),
  version: text(40),
  group: z.enum(["A", "B"]),
  source: text(60),
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime(),
  about: z.object({
    role: text(40),
    field: text(120),
    lean: text(40),
    trustBefore: scale,
  }),
  items: z
    .array(
      z.object({
        id: z.enum(ids),
        condition: z.enum(["plain", "lens"]),
        position: z.number().int().min(1).max(10),
        answer: z.enum(["yes", "no", "unsure"]),
        confidence: scale,
        reason: text(2000),
        ms: z.number().int().min(0).max(24 * 3600 * 1000),
      }),
    )
    .min(1)
    .max(10),
  after: z.object({
    trustAfter: scale,
    easier: scale,
    wouldUse: scale,
    helped: z.array(text(80)).max(10),
    missing: text(4000),
  }),
});
