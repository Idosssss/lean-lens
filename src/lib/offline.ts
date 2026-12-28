import "server-only";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * GitHub's answers kept on disk, for showing Lean Lens where the connection or GitHub's hourly limit cannot be
 * trusted (a talk, a classroom). Off unless LEAN_LENS_OFFLINE names a folder: every answer is then saved
 * there, and the saved one is used when GitHub is slow, unreachable or refuses. Commits are pinned, so a
 * saved file is the right file; only "what is the newest commit" can be out of date. See `npm run demo`.
 */
const DIR = process.env.LEAN_LENS_OFFLINE;
/** With a saved answer at hand, GitHub gets this long. */
const PATIENCE_MS = 4000;

type Saved = { url: string; status: number; body: string };

export async function githubFetch(url: string, init: RequestInit): Promise<Response> {
  if (!DIR) return fetch(url, init);
  const accept = new Headers(init.headers).get("accept") ?? "";
  const file = join(DIR, `${createHash("sha256").update(`${accept} ${url}`).digest("hex").slice(0, 32)}.json`);
  const saved = await readFile(file, "utf8").then((s) => JSON.parse(s) as Saved, () => null);
  const reuse = () => new Response(saved!.body, { status: saved!.status });
  // A file or listing at a full commit never changes: no need to ask again.
  if (saved && /\/[0-9a-f]{40}(\/|$|\?)/.test(url)) return reuse();
  try {
    const res = await fetch(url, saved ? { ...init, signal: AbortSignal.timeout(PATIENCE_MS) } : init);
    if (res.ok || res.status === 404) {
      const body = await res.text();
      await mkdir(DIR, { recursive: true });
      await writeFile(file, JSON.stringify({ url, status: res.status, body } satisfies Saved));
      return new Response(body, { status: res.status });
    }
    return saved ? reuse() : res;
  } catch (e) {
    if (saved) return reuse();
    throw e;
  }
}
