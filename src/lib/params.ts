import { isValidName } from "./github-url";

/** A declaration (or file) address pinned to a commit, validated before any work is done. */
export interface DeclAddress {
  owner: string;
  repo: string;
  sha: string;
  path: string;
  decl: string;
}

export function readAddress(get: (k: string) => unknown, needDecl: boolean): DeclAddress | null {
  const s = (k: string) => (typeof get(k) === "string" ? (get(k) as string) : "");
  const a = { owner: s("owner"), repo: s("repo"), sha: s("sha"), path: s("path"), decl: s("decl") };
  const ok =
    isValidName(a.owner) &&
    isValidName(a.repo) &&
    /^[0-9a-f]{40}$/.test(a.sha) &&
    a.path.endsWith(".lean") &&
    !a.path.includes("..") &&
    a.path.length < 400 &&
    (!needDecl || (a.decl.length > 0 && a.decl.length < 400));
  return ok ? a : null;
}

export const badRequest = () => Response.json({ error: "Missing or malformed parameters." }, { status: 400 });
