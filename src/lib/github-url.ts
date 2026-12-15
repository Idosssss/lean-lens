/** Pure helpers, safe to import from client components. */

export interface RepoRef {
  owner: string;
  repo: string;
  ref?: string;
  path?: string;
}


const NAME = /^[A-Za-z0-9_.-]{1,100}$/;

/** Accepts `owner/repo`, a github.com URL, or a URL to a folder or file inside a repository. */
export function parseGitHubInput(raw: string): RepoRef | null {
  let input = raw.trim();
  if (!input) return null;
  input = input.replace(/^git@github\.com:/, "github.com/");
  input = input.replace(/^(https?:\/\/)?(www\.)?github\.com\//i, "");
  input = input.replace(/[?#].*$/, "").replace(/\/+$/, "");
  const parts = input.split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/, "");
  if (!NAME.test(owner) || !NAME.test(repo)) return null;
  const ref: RepoRef = { owner, repo };
  if ((parts[2] === "tree" || parts[2] === "blob") && parts[3]) {
    ref.ref = parts[3];
    if (parts.length > 4) ref.path = parts.slice(4).join("/");
  } else if (parts.length > 2) {
    // owner/repo/lean/Book: a folder (or file) on the default branch.
    ref.path = parts.slice(2).join("/");
  }
  return ref;
}

export function isValidName(s: string): boolean {
  return NAME.test(s);
}

