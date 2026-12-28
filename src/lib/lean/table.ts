/**
 * A dictionary looked up by names from Lean code. A plain object also answers to "constructor", "toString", …
 * (inherited from Object.prototype), and `constructor` is a Lean tactic: such a lookup must say "not found".
 */
export function table<T extends object>(entries: T): T {
  return Object.setPrototypeOf(entries, null) as T;
}

/** The entry for a name in a plain object (one that goes to the browser, so it cannot be a `table`). */
export function own<T>(entries: Record<string, T> | undefined, name: string): T | undefined {
  return entries && Object.hasOwn(entries, name) ? entries[name] : undefined;
}
