/**
 * Which declaration a name written in a file refers to, in the order Lean itself looks: inside
 * `namespace Nat`, `Prime` is `Nat.Prime`, although a `Prime` for every ring exists too.
 */
export interface NameScope {
  /** Name with its namespaces, e.g. `Nat.exists_infinite_primes`. */
  fullName: string;
  /** The `namespace` blocks open where it is declared, e.g. `Nat`. */
  namespace: string;
}

/**
 * The namespace a declaration's own text is read in. `theorem Nat.foo` is read inside `Nat`, as if
 * it stood in `namespace Nat`; `theorem _root_.foo` keeps the namespace around it.
 */
export function scopeOf(d: NameScope): string {
  const own = d.fullName.split(".").slice(0, -1).join(".");
  return !d.namespace || own.startsWith(`${d.namespace}.`) ? own : d.namespace;
}

/**
 * Look a written name up: the innermost namespace first, then outwards, then the name as it stands,
 * then the namespaces opened. A `protected` name is never meant by its last part alone, so
 * `add_comm` inside `namespace Nat` is not the protected `Nat.add_comm`.
 */
export function resolveName<T>(
  written: string,
  namespace: string,
  opens: readonly string[],
  get: (fullName: string) => T | undefined,
  isProtected: (hit: T) => boolean = () => false,
): T | undefined {
  if (written.startsWith("_root_.")) return get(written.slice("_root_.".length));
  const short = !written.includes(".");
  const within = (ns: string): T | undefined => {
    const hit = get(`${ns}.${written}`);
    return hit !== undefined && short && isProtected(hit) ? undefined : hit;
  };
  const parts = namespace ? namespace.split(".") : [];
  for (let k = parts.length; k > 0; k--) {
    const hit = within(parts.slice(0, k).join("."));
    if (hit !== undefined) return hit;
  }
  const direct = get(written);
  if (direct !== undefined) return direct;
  for (const o of opens) {
    const hit = within(o);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

/**
 * Whether the definitions the text finds in a statement are the ones Lean lists for it. Only then may
 * the page say so. `listed` are all the names shown as standing in the statement; `fromText` the ones
 * found by reading; `fromLean` is the report's `statementUses`, which names only declarations of the
 * modules the report was built for: an empty list says nothing about definitions elsewhere.
 */
export function matchesLean(fromText: readonly string[], listed: readonly string[], fromLean: readonly string[] | undefined): boolean {
  if (!fromLean?.length) return false;
  const lean = new Set(fromLean);
  const shown = new Set(listed);
  return fromText.every((n) => lean.has(n)) && fromLean.every((n) => shown.has(n));
}
