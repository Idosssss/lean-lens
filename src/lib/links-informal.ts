import "server-only";
import { informalSoon } from "./informal";
import { codeLinks, type CodeLink } from "./links";
import type { FileContext, RepoSnapshot } from "./repo";

/**
 * Code links, with Mathlib's own informal statement in the tooltip of every library name that
 * LeanSearch knows (`Finset.sum_comm` → "Commutativity of Double Sums: …"). One cached batch per
 * page; names it does not know keep the plain tooltip.
 */
export async function codeLinksWithInformal(snapshot: RepoSnapshot, ctx: FileContext, text: string, extra: string[] = []): Promise<Record<string, CodeLink>> {
  const links = codeLinks(snapshot, ctx, text, extra);
  const lib = Object.entries(links)
    .filter(([name, l]) => l.kind === "lib" && name.includes("."))
    .map(([name]) => name)
    .slice(0, 60);
  if (!lib.length) return links;
  const informal = await informalSoon(lib);
  for (const name of lib) {
    const hit = informal[name];
    if (!hit) continue;
    const text = hit.text.length > 280 ? `${hit.text.slice(0, 277).replace(/\s+\S*$/, "")} …` : hit.text;
    links[name] = { ...links[name], tip: `${hit.title ? `${hit.title}. ` : ""}${text} (Mathlib; click to look it up.)` };
  }
  return links;
}
