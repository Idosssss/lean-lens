import { own } from "@/lib/lean/table";
import "server-only";
import { createHash } from "node:crypto";
import boxTriviality from "@/data/saved/box-triviality.json";
import bsw from "@/data/saved/bsw.json";
import chvatal from "@/data/saved/chvatal.json";
import grassmann from "@/data/saved/grassmann.json";
import leantcs from "@/data/saved/leantcs.json";
import norine from "@/data/saved/norine.json";
import polymorphisms from "@/data/saved/polymorphisms.json";
import randomOrder from "@/data/saved/random-order.json";
import simple from "@/data/simple.json";
import type { Decl } from "@/lib/lean/parse";
import type { Explanation, FileExplanation } from "./schemas";

/**
 * Explanations written in advance for repositories we care about most, shipped with the site: no key, no
 * waiting, the same for everyone. Unlike the examples in prepared.ts they are not tied to a commit. Each
 * carries a fingerprint of its declaration, so it survives new commits and disappears by itself once the
 * author changes that declaration. Built and checked by bench/saved-notes.mjs.
 */

type SavedDecl = Explanation & { of: string };
interface SavedRepo {
  repo: string;
  files: Record<string, { about: string; decls: Record<string, SavedDecl> }>;
}

const REPOS = new Map<string, SavedRepo["files"]>();
for (const r of [boxTriviality, bsw, chvatal, grassmann, leantcs, norine, polymorphisms, randomOrder] as unknown as SavedRepo[]) REPOS.set(r.repo.toLowerCase(), r.files);

export const SAVED_BY = { provider: "Claude", model: "claude-opus-5-6", saved: true } as const;

const fingerprint = (source: string) => createHash("sha256").update(source.replace(/\s+/g, " ").trim()).digest("hex").slice(0, 16);

const fileOf = (owner: string, repo: string, path: string) => REPOS.get(`${owner}/${repo}`.toLowerCase())?.[path] ?? null;

export const hasSaved = (owner: string, repo: string, path: string) => !!fileOf(owner, repo, path);

export function savedAbout(owner: string, repo: string, path: string): string | null {
  return fileOf(owner, repo, path)?.about ?? null;
}

export function savedDecl(owner: string, repo: string, path: string, d: Decl): Explanation | null {
  const x = own(fileOf(owner, repo, path)?.decls, d.fullName);
  return x && x.of === fingerprint(d.source) ? { plainReading: x.plainReading, proofSketch: x.proofSketch, warnings: x.warnings } : null;
}

/** A main result in everyday words, with no symbols, for a reader new to the subject. Shown only while the saved explanation still fits. */
export function savedSimple(owner: string, repo: string, path: string, d: Decl): string | null {
  if (!savedDecl(owner, repo, path, d)) return null;
  return own(simpleOf(owner, repo)?.decls, d.fullName) ?? null;
}

/** What a whole file is about, in the same everyday words. */
export const savedSimpleAbout = (owner: string, repo: string, path: string): string | null => own(simpleOf(owner, repo)?.files, path) ?? null;

type Simple = { files: Record<string, string>; decls: Record<string, string> };
const simpleOf = (owner: string, repo: string) => Object.entries(simple as unknown as Record<string, Simple>).find(([r]) => r.toLowerCase() === `${owner}/${repo}`.toLowerCase())?.[1];

/** The Read view's one-line notes, taken from the saved explanations when they cover most of the file. */
export function savedFile(owner: string, repo: string, path: string, decls: Decl[]): FileExplanation | null {
  const about = savedAbout(owner, repo, path);
  if (!about) return null;
  const notes = decls.flatMap((d) => {
    const x = savedDecl(owner, repo, path, d);
    return x ? [{ name: d.fullName, statement: firstOf(x.plainReading), caution: "" }] : [];
  });
  return notes.length >= decls.length * 0.6 ? { summary: about, decls: notes } : null;
}

/** The first sentence, not stopping at a full stop inside a formula. */
function firstOf(text: string): string {
  const m = /^(?:\$[^$]*\$|`[^`]*`|[^.$`])+\./.exec(text);
  return m ? m[0] : text;
}
