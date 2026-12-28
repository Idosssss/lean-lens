// Loads src/lib/lean/*.ts in plain Node (with --experimental-strip-types), the way bench/translate.mjs does:
// the modules are copied to a temporary folder with their imports rewritten (./x → ./x.ts, @/data/x.json →
// the file itself). Nothing from npm is needed.
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const lib = mkdtempSync(join(tmpdir(), "lean-lens-test-"));
for (const f of readdirSync(join(repo, "src/lib/lean"))) {
  const s = readFileSync(join(repo, "src/lib/lean", f), "utf8")
    .replace(/from "\.\/([a-z-]+)"/g, 'from "./$1.ts"')
    .replace(/from "@\/data\/([\w-]+)\.json";/g, (_, n) => `from ${JSON.stringify(join(repo, "src/data", `${n}.json`))} with { type: "json" };`);
  writeFileSync(join(lib, f), s);
}

export const { parseLean } = await import(join(lib, "parse.ts"));
export const { readStatement, readDefinition, irWords } = await import(join(lib, "ir.ts"));
export const { exactStatement, definitionsUsed, lookupIn } = await import(join(lib, "exact.ts"));
export const { readmeResults } = await import(join(lib, "results.ts"));
export const { nameInfo } = await import(join(lib, "words.ts"));
export const { resolveName, scopeOf, matchesLean } = await import(join(lib, "names.ts"));
export const repoRoot = repo;

/** Loads a server module of src/lib with what it takes from Next, GitHub and the reports left out: only its pure functions work. */
export async function loadServer(file) {
  const s = readFileSync(join(repo, "src/lib", file), "utf8")
    .replace(/^import "server-only";$/m, "")
    .replace(/^import \{ cacheLife \} from "next\/cache";$/m, "const cacheLife = () => {};")
    .replace(/^import .* from "\.\/(github|verified)";$/gm, "")
    .replace(/from "\.\/lean\/([a-z-]+)"/g, 'from "./$1.ts"');
  const to = join(lib, `server-${file}`);
  writeFileSync(to, s);
  return import(to);
}
