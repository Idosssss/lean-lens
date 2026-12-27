/**
 * The results an author names in the README, in the author's own order and numbering: the rows of a
 * table ("Theorem 1.3 | `boxTrivialAtAllArities_iff_binary` | …"), list items ("Theorem 1.4 is found in
 * `ReductionTo1.lean` under the name `…`"), sentences ("The main result is `Chvatal.exists_maximum_star`")
 * and theorems quoted in Lean code blocks. Text only: whether a name is a theorem is checked against the
 * parsed files by the caller.
 */
export interface NamedResult {
  /** The Lean name as the README writes it. */
  name: string;
  /** "Theorem 1.3", "Furthermore clause of Theorem 1.4", "Main result"; null when the README gives none. */
  label: string | null;
  /** What the README says about it on the same line, if it is a description. */
  remark: string | null;
  /** Files the line mentions, longest path first: where to look for the name. */
  files: string[];
}

const NAME = /^[\p{L}_][\p{L}\p{N}_'₀-₉]*(?:\.[\p{L}_][\p{L}\p{N}_'₀-₉]*)*$/u;
const NUMBERED = /((?:The )?[*_]?(?:furthermore|moreover|second|first|last|in particular)[*_]? (?:clause|part) of )?\b(Main Theorem|Theorem|Corollary|Proposition|Lemma|Claim|Conjecture|Equation)s?\s+(\(?(?:[A-Z]\.)?\d+(?:\.\d+)*\)?|[A-Z]\b)/i;

const plain = (md: string) => md.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_]{1,2}(?=\S)([^*_]+?)[*_]{1,2}/g, "$1").trim();
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function filesIn(line: string): string[] {
  const out = new Set<string>();
  for (const m of line.matchAll(/\]\(([^)#\s]+\.lean)(?:#[^)]*)?\)/g)) out.add(m[1].replace(/^\.\//, "").replace(/^https?:\/\/github\.com\/[^/]+\/[^/]+\/blob\/[^/]+\//, ""));
  for (const m of line.matchAll(/`([\w./-]+\.lean)`/g)) out.add(m[1]);
  return [...out].sort((a, b) => b.length - a.length);
}

/** Lean names written on a line: `code`, or the text of a link to a .lean file. */
function namesIn(line: string): { name: string; at: number; end: number }[] {
  const out: { name: string; at: number; end: number }[] = [];
  const add = (raw: string, at: number, end: number) => {
    const name = raw.replace(/^`|`$/g, "");
    if (NAME.test(name) && !/\.lean$/.test(name) && !out.some((x) => x.name === name)) out.push({ name, at, end });
  };
  for (const m of line.matchAll(/\[([^\]]+)\]\([^)\s]+\.lean(?:#[^)]*)?\)/g)) add(m[1], m.index, m.index + m[0].length);
  for (const m of line.matchAll(/`([^`]+)`/g)) add(m[1], m.index, m.index + m[0].length);
  return out.sort((a, b) => a.at - b.at);
}

export function labelIn(text: string): string | null {
  const m = NUMBERED.exec(text);
  if (m) return cap(`${(m[1] ?? "").replace(/^The /i, "").replace(/[*_]/g, "")}${cap(m[2].toLowerCase()).replace("Main theorem", "Main Theorem")} ${m[3]}`);
  return /\b(main|final|principal) (result|theorem|statement)s?\b/i.test(text) ? "Main result" : null;
}

export function readmeResults(readme: string): NamedResult[] {
  const found = new Map<string, NamedResult>();
  const add = (r: NamedResult) => {
    const old = found.get(r.name);
    if (!old) found.set(r.name, r);
    else {
      old.label ??= r.label;
      old.remark ??= r.remark;
      if (!old.files.length) old.files = r.files;
    }
  };
  const lines = readme.replace(/<!--[\s\S]*?-->/g, "").split(/\r?\n/);
  let fence: string | null = null;
  let header: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    const f = /^\s*(```+|~~~+)\s*(\w*)/.exec(line);
    if (f) {
      fence = fence === null ? f[2].toLowerCase() : null;
      continue;
    }
    if (fence !== null) {
      // A theorem quoted in full.
      const m = /^lean4?$/.test(fence) ? /^\s*(?:@\[[^\]]*\]\s*)?(?:theorem|lemma)\s+(\S+)/.exec(line) : null;
      if (m && NAME.test(m[1])) add({ name: m[1], label: null, remark: null, files: [] });
      continue;
    }
    if (/^\s*\|/.test(line)) {
      const cells = line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim());
      if (/^\s*\|[\s:|-]+$/.test(line)) continue;
      if (header === null) {
        header = line;
        continue;
      }
      const files = filesIn(line).length ? filesIn(line) : filesIn(header);
      const first = namesIn(cells[0]);
      for (const { name } of namesIn(line)) {
        const inFirst = first.some((x) => x.name === name);
        // The row's first cell names the result; when it holds the Lean name itself, the next cell says what it is.
        const said = plain(inFirst ? (cells[1] ?? "") : cells[0]);
        const label = labelIn(said) ?? (inFirst ? null : said.length <= 60 && !/`|\.lean\b/.test(said) ? said : null);
        const rest = label ? said.replace(NUMBERED, "").replace(/^\s*[:.–—-]\s*/, "").trim() : said;
        add({ name, label, remark: rest && rest !== label && !NAME.test(rest) ? cap(rest) : null, files });
      }
      continue;
    }
    header = null;
    if (/^\s*#/.test(line)) continue;
    // A list item or paragraph written over several lines is one sentence.
    while (i + 1 < lines.length && lines[i + 1].trim() && !/^\s*(?:[-*+]\s|\d+[.)]\s|#|\||```|~~~|\$\$)/.test(lines[i + 1])) line += ` ${lines[++i].trim()}`;
    // One sentence at a time in a paragraph, so a label belongs to the name beside it.
    for (const sentence of line.split(/(?<=[.!?])\s+(?=[A-Z*[])/)) {
      const names = namesIn(sentence);
      const files = filesIn(sentence);
      for (const x of names) {
        const lead = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[?`[^`]+`\]?(?:\([^)]*\))?)\s*[:–—-]\s*(.+)$/.exec(sentence);
        add({ name: x.name, label: labelIn(sentence), remark: names[0] === x && lead ? cap(plain(lead[1])) : null, files });
      }
    }
  }
  return [...found.values()];
}

/** The tree file a README means by `Main.lean` or `BoxTriviality/Examples.lean`. */
export function namedFile<T extends { path: string }>(files: T[], written: string): T | undefined {
  const w = written.replace(/^\.?\//, "");
  return files.find((f) => f.path === w) ?? files.find((f) => f.path.endsWith(`/${w}`));
}
