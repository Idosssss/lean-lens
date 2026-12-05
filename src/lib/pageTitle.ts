/**
 * The browser-tab title of a repository, file or theorem page. The root layout adds " · Lean Lens"
 * after it (title template "%s · Lean Lens"), so it is not repeated here.
 *
 * Examples of what each argument looks like:
 *   owner "leanprover-community", repo "mathlib4"
 *   file  "Mathlib/Data/Nat/Prime/Infinite.lean"   (absent on the repository overview)
 *   decl  "Nat.exists_infinite_primes"            (absent on a file page)
 */
export function pageTitle({ owner, repo, file, decl }: { owner: string; repo: string; file?: string; decl?: string }): string {
  // Most specific part first: tabs cut titles off after about 25 characters.
  if (decl) return `${decl.split(".").pop()} · ${repo}`; // exists_infinite_primes · mathlib4
  if (file) return `${file.split("/").pop()} · ${repo}`; // Infinite.lean · mathlib4
  return `${owner}/${repo}`; // leanprover-community/mathlib4
}
