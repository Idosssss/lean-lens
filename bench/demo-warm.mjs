// Opens every Lean file of the demo repositories once, so that `npm run demo` keeps working without GitHub.
// Usage, while `npm run demo` is running: npm run demo:warm [-- http://localhost:3218]
import { readdirSync, readFileSync } from "node:fs";

const site = process.argv[2] ?? "http://localhost:3218";
const dir = new URL("../src/data/saved/", import.meta.url);
const repos = readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(new URL(f, dir), "utf8")));
const pages = repos.flatMap((r) => [`/${r.repo}`, ...Object.keys(r.files).map((p) => `/${r.repo}?view=paper&file=${encodeURIComponent(p)}`)]);
const failed = [];
let next = 0;
await Promise.all(
  Array.from({ length: 4 }, async () => {
    while (next < pages.length) {
      const p = pages[next++];
      const html = await fetch(site + p, { signal: AbortSignal.timeout(60_000) }).then((r) => r.text()).catch((e) => `fetch failed: ${e}`);
      const file = p.includes("file=");
      if (/Could not open|GitHub is busy|Something went wrong|fetch failed/.test(html) || (file && !html.includes("Proof, explained") && !html.includes("What it"))) failed.push(p);
    }
  }),
);
console.log(`${pages.length - failed.length} of ${pages.length} pages ready`);
for (const f of failed) console.error(`not ready: ${f}`);
process.exit(failed.length ? 1 : 0);
