import { z } from "zod";
import { AIDS, REASON_TAGS, STUDY_ITEMS, isTestRun } from "./items";

const ids = STUDY_ITEMS.map((i) => i.id) as [string, ...string[]];
const scale = z.number().int().min(1).max(5);
const text = (max: number) => z.string().max(max).transform((s) => s.trim());

/** What /api/study accepts. Mirrors StudyResponse in items.ts; nothing identifying is asked for. */
export const StudyResponseSchema = z.object({
  id: z.uuid(),
  version: z.string().regex(/^\d{4}-\d\d-v\d+$/),
  group: z.enum(["A", "B"]),
  source: text(60).refine((s) => !isTestRun(s), "test runs are not stored"),
  earlier: z.number().int().min(0).max(1000).default(0),
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime(),
  about: z.object({
    role: text(40),
    field: text(120),
    lean: text(40),
    trustBefore: scale,
    abilityBefore: scale.optional(),
  }),
  items: z
    .array(
      z.object({
        id: z.enum(ids),
        condition: z.enum(["plain", "lens"]),
        position: z.number().int().min(1).max(4),
        answer: z.enum(["yes", "no", "unsure"]),
        confidence: z.number().int().min(0).max(5),
        reason: text(2000),
        reasonTag: z.enum(REASON_TAGS).optional(),
        ms: z.number().int().min(0).max(24 * 3600 * 1000),
        wallMs: z.number().int().min(0).max(24 * 3600 * 1000).optional(),
        aids: z.partialRecord(z.enum(AIDS), z.number().int().min(0).max(10000)).optional(),
      }).refine((x) => x.confidence > 0 || x.answer === "unsure", "confidence goes with a verdict"),
    )
    .length(4)
    // The design: four different proofs, in order, one sound and one flawed in each condition.
    .refine((xs) => new Set(xs.map((x) => x.id)).size === 4 && new Set(xs.map((x) => x.position)).size === 4, "four different proofs")
    .refine((xs) => new Set(xs.map((x) => `${x.condition}:${STUDY_ITEMS.find((i) => i.id === x.id)?.correct}`)).size === 4, "one of each kind in each condition"),
  after: z.object({
    trustAfter: scale,
    abilityAfter: scale.optional(),
    easier: scale.optional(),
    wouldUse: scale.optional(),
    helped: z.array(text(80)).max(10),
    seen: text(20).default(""),
    missing: text(4000),
  }),
});
