import { STUDY_ITEMS, isCorrect, type Answer, type Condition, type ItemResponse, type StudyResponse } from "./items";

/**
 * Summary numbers for /study/results, and the CSV export (one row per judged proof, so it opens
 * directly in a spreadsheet or R/pandas).
 */

export interface ConditionStats {
  judged: number;
  correct: number;
  /** Flawed proofs answered "no". */
  flawedCaught: number;
  flawed: number;
  /** Sound proofs answered "yes". */
  soundTrusted: number;
  sound: number;
  meanConfidenceRight: number | null;
  meanConfidenceWrong: number | null;
  medianSeconds: number | null;
}

function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function conditionStats(rows: StudyResponse[], condition: Condition): ConditionStats {
  const items = rows.flatMap((r) => r.items).filter((i) => i.condition === condition);
  const truth = new Map(STUDY_ITEMS.map((i) => [i.id, i.correct]));
  const flawed = items.filter((i) => truth.get(i.id) === "no");
  const sound = items.filter((i) => truth.get(i.id) === "yes");
  return {
    judged: items.length,
    correct: items.filter(isCorrect).length,
    flawedCaught: flawed.filter((i) => i.answer === "no").length,
    flawed: flawed.length,
    soundTrusted: sound.filter((i) => i.answer === "yes").length,
    sound: sound.length,
    meanConfidenceRight: mean(items.filter(isCorrect).map((i) => i.confidence)),
    meanConfidenceWrong: mean(items.filter((i) => !isCorrect(i)).map((i) => i.confidence)),
    medianSeconds: median(items.map((i) => i.ms / 1000)),
  };
}

export interface ItemStats {
  id: string;
  kind: string;
  correct: "yes" | "no";
  plain: { n: number; right: number };
  lens: { n: number; right: number };
}

export function itemStats(rows: StudyResponse[]): ItemStats[] {
  const all = rows.flatMap((r) => r.items);
  return STUDY_ITEMS.filter((item) => !item.retired || all.some((i) => i.id === item.id)).map((item) => {
    const answers = all.filter((i) => i.id === item.id);
    const count = (c: Condition) => {
      const xs = answers.filter((a) => a.condition === c);
      return { n: xs.length, right: xs.filter(isCorrect).length };
    };
    return { id: item.id, kind: item.kind, correct: item.correct, plain: count("plain"), lens: count("lens") };
  });
}

export function trustShift(rows: StudyResponse[]): { before: number | null; after: number | null } {
  return { before: mean(rows.map((r) => r.about.trustBefore)), after: mean(rows.map((r) => r.after.trustAfter)) };
}

export function featureCounts(rows: StudyResponse[]): { feature: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of rows) for (const f of r.after.helped) counts.set(f, (counts.get(f) ?? 0) + 1);
  return [...counts].map(([feature, count]) => ({ feature, count })).sort((a, b) => b.count - a.count);
}

function cell(v: string | number): string {
  let s = String(v);
  // Free text starting with = + - or @ would run as a formula when a spreadsheet opens the file.
  if (typeof v === "string" && /^[=+\-@\t]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const COLUMNS = [
  "response_id", "version", "group", "source", "started_at", "finished_at",
  "role", "field", "lean_familiarity", "trust_before",
  "position", "item", "condition", "truth", "answer", "is_correct", "confidence", "seconds", "reason",
  "earlier_on_device", "trust_after", "easier_with_lean_lens", "would_use", "helped", "missing",
];

/** One row per judged proof; the participant's other answers repeat on each of their rows. */
export function toCsv(rows: StudyResponse[]): string {
  const truth = new Map(STUDY_ITEMS.map((i) => [i.id, i.correct]));
  const lines = [COLUMNS.join(",")];
  for (const r of rows) {
    for (const i of r.items) {
      lines.push(
        [
          r.id, r.version, r.group, r.source, r.startedAt, r.finishedAt,
          r.about.role, r.about.field, r.about.lean, r.about.trustBefore,
          i.position, i.id, i.condition, truth.get(i.id) ?? "", i.answer, isCorrect(i) ? 1 : 0, i.confidence, (i.ms / 1000).toFixed(1), i.reason,
          r.earlier ?? 0, r.after.trustAfter, r.after.easier, r.after.wouldUse, r.after.helped.join("; "), r.after.missing,
        ]
          .map(cell)
          .join(","),
      );
    }
  }
  return lines.join("\n") + "\n";
}

/** One judged proof, with nothing that ties it to a participant: what any signed-in visitor gets. */
export interface AnonymousAnswer {
  id: string;
  condition: Condition;
  answer: Answer;
  confidence: number;
  ms: number;
}

/** The results page's numbers without individual responses, background or free text. */
export interface StudySummary {
  participants: number;
  trust: { before: number | null; after: number | null };
  plain: ConditionStats;
  lens: ConditionStats;
  items: ItemStats[];
}

export function summarize(participants: number, trust: StudySummary["trust"], answers: AnonymousAnswer[]): StudySummary {
  // The statistics only read the judged proofs, so one synthetic response can hold them all.
  const items: ItemResponse[] = answers.map((a, k) => ({ ...a, position: k + 1, reason: "" }));
  const rows = [{ items } as unknown as StudyResponse];
  return { participants, trust, plain: conditionStats(rows, "plain"), lens: conditionStats(rows, "lens"), items: itemStats(rows) };
}

export function summaryOf(rows: StudyResponse[]): StudySummary {
  return { participants: rows.length, trust: trustShift(rows), plain: conditionStats(rows, "plain"), lens: conditionStats(rows, "lens"), items: itemStats(rows) };
}

/** 95% Wilson interval for k successes out of n, as proportions; null when n = 0. */
export function wilson(k: number, n: number): { lo: number; hi: number } | null {
  if (!n) return null;
  const z = 1.96;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { lo: Math.max(0, centre - half), hi: Math.min(1, centre + half) };
}

/**
 * The paired comparison: every participant judged proofs in both conditions, so compare each one's
 * share of right answers with Lean Lens and with plain code. A two-sided sign test on those who did
 * better in one condition (ties left out) says whether the difference could be chance.
 */
export function pairedComparison(rows: StudyResponse[]): { better: number; worse: number; same: number; p: number | null } {
  let better = 0;
  let worse = 0;
  let same = 0;
  for (const r of rows) {
    const share = (c: Condition) => {
      const xs = r.items.filter((i) => i.condition === c);
      return xs.length ? xs.filter(isCorrect).length / xs.length : null;
    };
    const lens = share("lens");
    const plain = share("plain");
    if (lens === null || plain === null) continue;
    if (lens > plain) better++;
    else if (lens < plain) worse++;
    else same++;
  }
  const n = better + worse;
  if (!n) return { better, worse, same, p: null };
  // Two-sided exact binomial test with p = 1/2.
  const choose = (a: number, b: number) => {
    let c = 1;
    for (let i = 1; i <= b; i++) c = (c * (a - b + i)) / i;
    return c;
  };
  const k = Math.min(better, worse);
  let tail = 0;
  for (let i = 0; i <= k; i++) tail += choose(n, i);
  return { better, worse, same, p: Math.min(1, (2 * tail) / 2 ** n) };
}
