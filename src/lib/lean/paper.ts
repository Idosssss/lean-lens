/**
 * A Lean file written up as a mathematics paper: the authors' own section headings, numbered
 * statements, proofs as connected paragraphs with "by Lemma 3" references, and the file's main
 * results named at the top. Everything here comes from rules and from the file; no AI.
 */
import type { Caution } from "./cautions";
import type { OutlineStep } from "./outline";
import type { FileOverview } from "./overview";
import type { Explanation } from "@/lib/ai/schemas";

export interface PaperProofPara {
  /** 0 for the main argument, 1 inside a case or a claim, and so on. */
  depth: number;
  /** Sentences with $…$ math, `code` and [Lemma 3](#paper-3) references. */
  text: string;
}

export interface PaperProof {
  paras: PaperProofPara[];
  /** Routine steps (rewriting, unfolding, casts) left out of the prose; Lean checks them. */
  routine: number;
  /** Steps left out because the proof was long; the theorem page has all of them. */
  more: number;
  /** The proof contains a gap (sorry). */
  gap: boolean;
}

export interface PaperEntry {
  /** Number shared by all statements, as in a paper: Definition 1, Lemma 2, Theorem 3. */
  num: number;
  /** "Theorem", "Lemma", "Definition", … */
  label: string;
  name: string;
  line: number;
  /** A title for the result: Mathlib's informal name, or the first sentence of the author's comment. */
  title: string | null;
  /** The rest of the author's comment, shown before the statement as a paper's connecting text. */
  remark: string | null;
  /** The statement in symbols ("Let n be a natural number. Then …"), shown under the words. */
  statement: string;
  /** The statement in plain words, with ⟦label|Name⟧ links: Mathlib's description or the rules' reading. */
  words: string | null;
  wordsBy: "mathlib" | "rules" | null;
  /** Where a reader could be misled, found by rules. */
  cautions: Caution[];
  status: string;
  statusSource: string;
  /** One of the file's main results: a theorem nothing else in the file uses. */
  main: boolean;
  proof: PaperProof | null;
  /** The declaration as the author wrote it, comment excluded, and the comment itself. */
  source: string;
  comment: string | null;
  /** The explanation written in advance for this exact declaration, if there is one. */
  explained: Explanation | null;
  /** The same in everyday words without symbols, written in advance for the main results. */
  simple: string | null;
  /** The theorem page for this declaration. */
  href: string;
}

export type PaperBlock =
  | { k: "heading"; level: 2 | 3; text: string; id: string }
  | { k: "prose"; text: string }
  | { k: "entry"; entry: PaperEntry };

export interface PaperDoc {
  title: string;
  subtitle: string;
  abstract: string | null;
  blocks: PaperBlock[];
  /** Numbers and names of the main results, for the summary under the abstract. */
  mainResults: { num: number; label: string; title: string }[];
  /** What the file defines, proves, leaves open and builds on, and the tactics it uses (rules, no AI). */
  overview: FileOverview;
  /** Two or three sentences on the file, written in advance. */
  about: string | null;
  /** The same in everyday words, for the files with a simple version. */
  aboutSimple: string | null;
  /** First results of the groups the AI can still explain (see proofBatches). */
  batches: { first: string; size: number }[];
}

/* ---------------- What the AI is asked for ---------------- */

const BATCH_CHARS = 7_000;
const BATCH_RESULTS = 5;
/** A longer proof is shown to the model with its middle left out, so it counts for no more than this. */
const PROOF_CHARS = 5_000;

/**
 * The file's results in groups small enough for one good answer each. A group is named by its first result:
 * the page asks for it by that name, and the server finds the same group again.
 */
export function proofBatches<T extends { fullName: string; source: string }>(decls: T[]): T[][] {
  const out: T[][] = [];
  let room = 0;
  for (const d of decls) {
    const size = Math.min(d.source.length, PROOF_CHARS);
    const last = out[out.length - 1];
    if (last && last.length < BATCH_RESULTS && size <= room) {
      last.push(d);
      room -= size;
    } else {
      out.push([d]);
      room = BATCH_CHARS - size;
    }
  }
  return out;
}

/* ---------------- The file header ---------------- */

/**
 * The module doc becomes title and abstract: its `# Title` line is the paper's title, and the
 * "Tags" section (search keywords) is dropped.
 */
export function splitHeader(moduleDoc: string | null): { title: string | null; abstract: string | null } {
  if (!moduleDoc) return { title: null, abstract: null };
  const lines = moduleDoc.replace(/\r/g, "").split("\n");
  let title: string | null = null;
  const first = lines.findIndex((l) => l.trim() !== "");
  const h1 = first >= 0 ? /^#\s+(.+)$/.exec(lines[first].trim()) : null;
  if (h1) {
    title = h1[1].trim();
    lines.splice(first, 1);
  }
  const out: string[] = [];
  let skipping = false;
  for (const l of lines) {
    const h = /^#{2,6}\s+(.+)$/.exec(l.trim());
    if (h) skipping = /^tags$/i.test(h[1].trim());
    if (!skipping) out.push(l);
  }
  const abstract = out.join("\n").trim();
  return { title, abstract: abstract || null };
}

/** A section doc comment: a heading (`## …`) if it starts with one, then any prose under it. */
export function sectionBlocks(text: string, used: Set<string>): PaperBlock[] {
  const lines = text.replace(/\r/g, "").split("\n");
  const blocks: PaperBlock[] = [];
  let prose: string[] = [];
  const flush = () => {
    const t = prose.join("\n").trim();
    if (t) blocks.push({ k: "prose", text: t });
    prose = [];
  };
  for (const l of lines) {
    const h = /^(#{1,6})\s+(.+)$/.exec(l.trim());
    if (h) {
      flush();
      const text = h[2].trim();
      let id = `sec-${text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "part"}`;
      while (used.has(id)) id += "-";
      used.add(id);
      blocks.push({ k: "heading", level: h[1].length <= 2 ? 2 : 3, text, id });
    } else prose.push(l);
  }
  flush();
  return blocks;
}

/* ---------------- Proofs as prose ---------------- */

/** Steps a paper would not write: they move the goal around without saying anything new. */
const ROUTINE = /^(Rewrite|Unfold|Simplify the (goal|hypothesis)|We build the statement from its parts|This follows by moving casts|Introduce|Name|Change the goal|Rearrange|Normalize|Push|Clear|Specialize|Revert)/;

/**
 * The outline's steps joined into paragraphs. A step one level deeper (a case, the proof of a
 * claim) opens an indented paragraph; routine plumbing is counted, not written; lemma names of
 * this file become numbered references.
 */
export function proofProse(steps: OutlineStep[], refs: Map<string, { num: number; label: string }>, max = 40): PaperProof {
  const paras: PaperProofPara[] = [];
  let routine = 0;
  let gap = false;
  let written = 0;
  let more = 0;
  let last = "";
  for (const s of steps) {
    if (s.kind === "missing") gap = true;
    let text = s.text.trim();
    if (!text) continue;
    // Plumbing that states a new fact ("Hence $…$, by simplification") is still worth a sentence.
    if (s.kind === "plumbing" && (ROUTINE.test(text) || !text.includes("$"))) {
      routine++;
      continue;
    }
    if (text === last) continue; // the same closing step repeated for two goals
    last = text;
    if (written >= max) {
      more++;
      continue;
    }
    written++;
    text = cite(text, refs)
      // Lean's anonymous `this` is "the claim above" on paper; a stray pipe operator is noise.
      .replace(/`this`/g, "the claim above")
      .replace(/,\s*<\|/g, "")
      .replace(/\s*<\|\s*/g, " ");
    if (!/[.!?:]$/.test(text)) text += ".";
    const prev = paras[paras.length - 1];
    if (prev && prev.depth === s.depth) prev.text += ` ${text}`;
    else paras.push({ depth: Math.min(s.depth, 3), text });
  }
  // A proof that is only `sorry` has nothing to say beyond "not written yet"; the view says that once.
  if (gap && paras.length === 1 && /^This step is not proved/.test(paras[0].text)) paras.length = 0;
  // A proof does not open with "Hence" or "Then": there is nothing before it to follow from.
  if (paras[0]) paras[0].text = paras[0].text.replace(/^(Hence|Then|So|Thus),?\s+(\$)/, "We have $2").replace(/^(Hence|Then|So|Thus),?\s+(?=⟦)/, "").replace(/^(Hence|Then|So|Thus),?\s+(\p{Ll})/u, (_, __, c: string) => c.toUpperCase());
  return { paras, routine, more, gap };
}

/** `lemma_name` of this file → [Lemma 3](#paper-3); names from elsewhere stay as code. */
function cite(text: string, refs: Map<string, { num: number; label: string }>): string {
  return text.replace(/`([^`\s]+)`/g, (m, name: string) => {
    const r = refs.get(name) ?? refs.get(name.replace(/^.*\./, ""));
    return r ? `[${r.label} ${r.num}](#paper-${r.num})` : m;
  });
}

/* ---------------- Main results ---------------- */

/**
 * Theorems that nothing else in the file mentions: what the file is for. Shown only when they
 * are a real selection (in an API file, almost every lemma is unused within the file).
 */
export function mainResults(decls: { name: string; fullName: string; kind: string; signatureTokens: string[]; bodyTokens: string[] }[]): Set<string> {
  const theorems = decls.filter((d) => d.kind === "theorem" || d.kind === "lemma");
  const mentioned = new Set<string>();
  for (const d of decls) for (const t of [...d.signatureTokens, ...d.bodyTokens]) mentioned.add(t);
  const unused = theorems.filter((t) => {
    const short = t.name.replace(/^.*\./, "");
    return !mentioned.has(t.name) && !mentioned.has(t.fullName) && !mentioned.has(short);
  });
  if (theorems.length < 2 || unused.length === 0) return new Set();
  if (unused.length > Math.max(3, Math.ceil(theorems.length / 4))) return new Set();
  return new Set(unused.map((t) => t.fullName));
}

/** The first sentence of an author's comment, as a title, and the rest as a remark. */
export function titleAndRemark(doc: string | null): { title: string | null; remark: string | null } {
  if (!doc) return { title: null, remark: null };
  const flat = doc.replace(/\s+/g, " ").trim();
  // A short first sentence without math reads as a title ("Euclid's theorem on the infinitude of primes.").
  const m = /^(.{6,90}?[.!?])(\s+|$)(.*)$/.exec(flat);
  if (m && !m[1].includes("$") && !m[1].includes("`")) return { title: m[1].replace(/[.!?]$/, ""), remark: m[3].trim() || null };
  return { title: null, remark: flat.length > 600 ? flat.slice(0, 600).replace(/\s+\S*$/, "") + " …" : flat };
}
