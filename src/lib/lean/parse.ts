import { lineOf, lineStarts, mask, type Comment } from "./scan";

/**
 * A text-level reader of Lean 4 files: it finds the declarations, splits each into its
 * statement and its proof, and runs the checks that can be done honestly without Lean
 * (sorry, admit, native_decide, axioms). It does not elaborate anything, so names are
 * resolved by spelling only; the UI says so wherever that matters.
 */

export type DeclKind =
  | "theorem"
  | "lemma"
  | "def"
  | "abbrev"
  | "instance"
  | "structure"
  | "class"
  | "inductive"
  | "axiom"
  | "opaque"
  | "example";

export const PROPOSITION_KINDS: DeclKind[] = ["theorem", "lemma", "example"];
export const DEFINITION_KINDS: DeclKind[] = ["def", "abbrev", "structure", "class", "inductive", "opaque", "instance"];

export interface TextFlag {
  kind: "sorry" | "admit" | "native_decide" | "axiom" | "unsafe";
  line: number;
}

export interface Decl {
  /** Name as written, e.g. `MustReach` or `LTS.IsRanking`; examples get `example@L12`. */
  name: string;
  /** Name with the enclosing namespaces, e.g. `Cslib.LTS.MustReach`. */
  fullName: string;
  kind: DeclKind;
  modifiers: string[];
  attributes: string[];
  namespace: string;
  /** Ids of the namespace/section blocks open at the declaration, outermost first. */
  scope: number[];
  doc: string | null;
  startLine: number;
  endLine: number;
  /** Original source of the whole declaration (attributes included, doc comment excluded). */
  source: string;
  /** The part before `:=` / `where` / `|`: binders and type. */
  signature: string;
  /** Binders only (between the name and the top-level colon). */
  binders: string;
  /** The type after the top-level colon; for a theorem this is the statement. */
  type: string;
  /** Offset of `signature` and `body` inside `source`. */
  signatureOffset: number;
  bodyOffset: number;
  body: string;
  proofStyle: "tactic" | "term" | "none";
  flags: TextFlag[];
  /** Identifier-like tokens used in the signature and in the body (masked code only). */
  signatureTokens: string[];
  bodyTokens: string[];
}

/** A command whose effect lasts until the end of the namespace or section it is written in. */
export interface ScopedCommand {
  line: number;
  text: string;
  namespace: string;
  /** Ids of the blocks open where it was written; it applies while all of them are still open. */
  scope: number[];
}

export interface ParsedFile {
  imports: string[];
  moduleDoc: string | null;
  decls: Decl[];
  /** `variable` commands with their line, which change what a statement means. */
  variables: ScopedCommand[];
  /** `notation`, `infix`, `macro_rules` and similar commands, which change what symbols mean. */
  notations: ScopedCommand[];
  opens: string[];
  lineCount: number;
  /**
   * The module doc comments after the file header (`/-! ## Heading … -/`), with their line: the
   * authors' own section headings and connecting prose, in file order.
   */
  sectionDocs: { line: number; text: string }[];
  /**
   * Top-level lines that cannot start a Lean command: prose, Markdown, stray symbols.
   * Lean commands start with a lower-case keyword, `#`, or `@[`; a line starting with
   * `**`, a capital letter or a digit is almost always a comment that lost its opener.
   */
  stray: { line: number; text: string }[];
}

const STRAY_START = /^(\*|`|\$|\p{Lu}|\p{N}|•|>)/u;

const DECL_KEYWORDS = new Set([
  "theorem",
  "lemma",
  "def",
  "abbrev",
  "instance",
  "structure",
  "class",
  "inductive",
  "coinductive",
  "axiom",
  "opaque",
  "example",
]);
/** Commands that give symbols a meaning; `^` can even become real powers through `macro_rules`. */
const NOTATION_WORDS = new Set(["notation", "notation3", "infix", "infixl", "infixr", "prefix", "postfix", "macro_rules", "macro", "syntax"]);
const MODIFIERS = new Set(["private", "protected", "noncomputable", "partial", "unsafe", "nonrec", "scoped", "local", "public", "meta"]);
const CONTINUATION = /^(\||where\b|deriving\b|termination_by\b|decreasing_by\b|with\b|:=|\)|\}|\]|⟩|·|<;>|then\b|else\b|at\b|in\b)/;
const IDENT = /[\p{L}_«][\p{L}\p{N}_'!?₀-₉ₐ-ₜᵢ-ᵪ.»]*/gu;
const OPEN = "([{⦃⟨";
const CLOSE = ")]}⦄⟩";

interface Command {
  start: number; // offset in the file
  end: number;
}

/** Split the masked file into top-level commands: each starts at column 0. */
function splitCommands(code: string): Command[] {
  const starts = lineStarts(code);
  const cmdStarts: number[] = [];
  for (const s of starts) {
    const ch = code[s];
    if (ch === undefined || ch === " " || ch === "\t" || ch === "\n" || ch === "\r") continue;
    const rest = code.slice(s, s + 40);
    // A line at column 0 that starts like the rest of a statement (`: T`, `(x : α)`, `{F : Type*}`, `∀ x, …`)
    // goes on with the command above it. Other stray text (prose left outside a comment) stays apart.
    if (CONTINUATION.test(rest) || /^[:({[⦃⟨∀∃¬→↔∧∨=≠≤≥<>+∑∏]/u.test(rest)) continue;
    cmdStarts.push(s);
  }
  return cmdStarts.map((start, i) => {
    let end = i + 1 < cmdStarts.length ? cmdStarts[i + 1] : code.length;
    while (end > start && /\s/.test(code[end - 1])) end--;
    return { start, end };
  });
}

/** Strip leading `@[...]` attributes and modifiers; return what remains and what was stripped. */
function stripPrefix(text: string): { rest: string; offset: number; attributes: string[]; modifiers: string[] } {
  let i = 0;
  const attributes: string[] = [];
  const modifiers: string[] = [];
  for (;;) {
    while (i < text.length && /\s/.test(text[i])) i++;
    if (text.startsWith("@[", i)) {
      let depth = 0;
      let j = i + 1;
      for (; j < text.length; j++) {
        if (text[j] === "[") depth++;
        else if (text[j] === "]" && --depth === 0) break;
      }
      attributes.push(text.slice(i + 2, j).trim());
      i = j + 1;
      continue;
    }
    const m = /^([a-z]+)\b/.exec(text.slice(i));
    if (m && MODIFIERS.has(m[1])) {
      modifiers.push(m[1]);
      i += m[1].length;
      continue;
    }
    break;
  }
  return { rest: text.slice(i), offset: i, attributes, modifiers };
}

/** First index at bracket depth 0 where `test` matches, or -1. */
function findTopLevel(code: string, from: number, test: (code: string, i: number) => number): { at: number; len: number } | null {
  let depth = 0;
  for (let i = from; i < code.length; i++) {
    const ch = code[i];
    if (OPEN.includes(ch)) depth++;
    else if (CLOSE.includes(ch)) depth = Math.max(0, depth - 1);
    else if (depth === 0) {
      const len = test(code, i);
      if (len > 0) return { at: i, len };
    }
  }
  return null;
}

const isBoundary = (code: string, i: number) => i < 0 || i >= code.length || !/[\p{L}\p{N}_'.]/u.test(code[i]);

function bodyStart(code: string, i: number): number {
  if (code[i] === ":" && code[i + 1] === "=") return 2;
  if (code.startsWith("where", i) && isBoundary(code, i - 1) && isBoundary(code, i + 5)) return 5;
  if (code[i] === "|" && code[i + 1] !== "|" && /\n\s*$/.test(code.slice(Math.max(0, i - 40), i))) return closesAbs(code, i) ? 0 : 1;
  return 0;
}

/**
 * A line that starts with `|` begins the cases of a definition (`| 0 => …`, `| succ n => …`) or the
 * constructors of an inductive type (`| mk (x : α)`, `| leaf | node`), unless it is the statement going
 * on with an absolute value: `|a| = |a / 2| + |a / 2|`, possibly over several lines. Such a `|` is closed
 * by a later `|` at the same depth right after a term (`a|`, `)|`), before any `=>` or `:=`.
 */
function closesAbs(code: string, i: number): boolean {
  let depth = 0;
  for (let k = i + 1; k < code.length; k++) {
    const ch = code[k];
    if ("([{⟨".includes(ch)) depth++;
    else if (")]}⟩".includes(ch)) depth = Math.max(0, depth - 1);
    else if (depth > 0) continue;
    else if (ch === "=" && code[k + 1] === ">") return false;
    else if (ch === ":" && code[k + 1] === "=") return false;
    else if (ch === "|" && code[k + 1] !== "|" && code[k - 1] !== "|") {
      if (/\n[ \t]*$/.test(code.slice(Math.max(0, k - 40), k))) return false;
      if (!/\s/.test(code[k - 1])) return true;
    }
  }
  return false;
}

/**
 * Where the statement ends, as bodyStart, except that `let x := v` and `letI := i` inside the statement
 * have a `:=` of their own: a `:=` is the proof's only once every such binding before it has its value.
 */
function statementEnd(from: number) {
  return (code: string, i: number): number => {
    const n = bodyStart(code, i);
    if (n === 2) {
      const before = code.slice(from, i);
      const opened = (before.match(/(?<![\p{L}\p{N}_'.])(?:let|letI|haveI)(?![\p{L}\p{N}_'])/gu) ?? []).length;
      const given = (before.match(/:=/g) ?? []).length;
      if (opened > given) return 0;
    }
    return n;
  };
}

function colon(code: string, i: number): number {
  return code[i] === ":" && code[i + 1] !== "=" && code[i + 1] !== ":" && code[i - 1] !== ":" ? 1 : 0;
}

function tokens(code: string): string[] {
  const out = new Set<string>();
  for (const m of code.matchAll(IDENT)) {
    const t = m[0].replace(/\.$/, "");
    if (t.length > 1 || /\p{Lu}/u.test(t)) out.add(t);
  }
  return [...out];
}

const FLAG_PATTERNS: [TextFlag["kind"], RegExp][] = [
  ["sorry", /(?<![\p{L}\p{N}_'.])sorry(?![\p{L}\p{N}_'])/gu],
  ["admit", /(?<![\p{L}\p{N}_'.])admit(?![\p{L}\p{N}_'])/gu],
  ["native_decide", /native_decide|decide\s*\+native|Lean\.ofReduceBool/g],
];

export function parseLean(src: string): ParsedFile {
  const { code, comments } = mask(src);
  const starts = lineStarts(src);
  const docs = comments.filter((c) => c.kind === "doc");
  const moduleDocComment = comments.find((c) => c.kind === "moduleDoc");

  const imports: string[] = [];
  const decls: Decl[] = [];
  const variables: ParsedFile["variables"] = [];
  const notations: ParsedFile["notations"] = [];
  const opens = new Set<string>();
  const stray: ParsedFile["stray"] = [];
  const nsStack: { kind: "namespace" | "section"; parts: string[]; id: number }[] = [];
  let nextScopeId = 1;
  const currentScope = () => nsStack.map((e) => e.id);
  const currentNs = () => nsStack.filter((e) => e.kind === "namespace").flatMap((e) => e.parts).join(".");

  const commands = splitCommands(code);
  for (let ci = 0; ci < commands.length; ci++) {
    const { start } = commands[ci];
    let { end } = commands[ci];
    let text = code.slice(start, end);
    let pre = stripPrefix(text);

    // A line with only attributes belongs to the declaration on the next line.
    while (pre.rest.trim() === "" && ci + 1 < commands.length && (pre.attributes.length || pre.modifiers.length)) {
      ci++;
      end = commands[ci].end;
      text = code.slice(start, end);
      pre = stripPrefix(text);
    }

    const head = /^([^\s]+)(?:\s+([^\s]+))?/.exec(pre.rest);
    const word = head?.[1] ?? "";

    if (word === "import") {
      for (const line of text.split("\n")) {
        const m = /^\s*(?:public\s+|private\s+|meta\s+)*import\s+(?:all\s+)?([^\s]+)/.exec(line);
        if (m) imports.push(m[1]);
      }
      continue;
    }
    if (word === "namespace" && head?.[2]) {
      nsStack.push({ kind: "namespace", parts: head[2].split("."), id: nextScopeId++ });
      continue;
    }
    if (word === "section" || (word === "noncomputable" && head?.[2] === "section")) {
      nsStack.push({ kind: "section", parts: [], id: nextScopeId++ });
      continue;
    }
    if (word === "mutual") {
      nsStack.push({ kind: "section", parts: [], id: nextScopeId++ });
      continue;
    }
    if (word === "end") {
      nsStack.pop();
      continue;
    }
    if (word === "open") {
      for (const t of pre.rest.slice(4).split(/\s+/)) if (/^\p{Lu}/u.test(t)) opens.add(t);
      continue;
    }
    if (word === "variable") {
      variables.push({ line: lineOf(starts, start), text: src.slice(start, end).trim(), namespace: currentNs(), scope: currentScope() });
      continue;
    }
    if (NOTATION_WORDS.has(word)) {
      const full = src.slice(start, end).trim();
      notations.push({ line: lineOf(starts, start), text: full.length > 400 ? full.slice(0, 399) + "…" : full, namespace: currentNs(), scope: currentScope() });
      continue;
    }

    let kindWord = word;
    let afterKind = pre.offset + word.length;
    if (word === "class" && head?.[2] === "inductive") {
      kindWord = "class";
      afterKind = pre.offset + pre.rest.indexOf("inductive") + "inductive".length;
    }
    if (!DECL_KEYWORDS.has(kindWord)) {
      if (STRAY_START.test(pre.rest)) {
        const line = src.slice(start + pre.offset).split("\n")[0].trim();
        stray.push({ line: lineOf(starts, start + pre.offset), text: line.length > 90 ? line.slice(0, 89) + "…" : line });
      }
      continue;
    }
    const kind = (kindWord === "coinductive" ? "inductive" : kindWord) as DeclKind;

    // Name.
    const local = text; // masked command text
    let i = afterKind;
    while (i < local.length && /\s/.test(local[i])) i++;
    if (kind === "instance" && local.startsWith("(priority", i)) {
      const close = local.indexOf(")", i);
      i = close + 1;
      while (i < local.length && /\s/.test(local[i])) i++;
    }
    let name = "";
    const nameMatch = /^(?:_root_\.)?[\p{L}_«][\p{L}\p{N}_'!?₀-₉ₐ-ₜᵢ-ᵪ.«»]*/u.exec(local.slice(i));
    let rootName = false;
    if (nameMatch && kind !== "example") {
      name = nameMatch[0];
      if (name.startsWith("_root_.")) {
        rootName = true;
        name = name.slice(7);
      }
      i += nameMatch[0].length;
    }
    const startLine = lineOf(starts, start);
    if (!name) name = kind === "instance" ? `instance@L${startLine}` : `example@L${startLine}`;
    const ns = currentNs();
    const fullName = rootName || name.includes("@") ? name : ns ? `${ns}.${name}` : name;

    // Statement / body split, on the masked text so comments cannot confuse it.
    const split = findTopLevel(local, i, statementEnd(i));
    const sigEnd = split ? split.at : local.length;
    const typeColon = findTopLevel(local.slice(0, sigEnd), i, colon);
    const binders = src.slice(start + i, start + (typeColon ? typeColon.at : sigEnd)).trim();
    const type = typeColon ? src.slice(start + typeColon.at + 1, start + sigEnd).trim() : "";
    const signature = src.slice(start + i, start + sigEnd).trim();
    const bodyFrom = split ? split.at + (code[start + split.at] === "|" ? 0 : split.len) : local.length;
    const body = src.slice(start + bodyFrom, end).trim();
    const maskedBody = local.slice(bodyFrom);
    const proofStyle: Decl["proofStyle"] =
      !split || ["structure", "class", "inductive"].includes(kind) ? "none" : /^\s*by\b/.test(maskedBody) ? "tactic" : "term";

    const flags: TextFlag[] = [];
    for (const [fk, re] of FLAG_PATTERNS) {
      for (const m of local.matchAll(re)) flags.push({ kind: fk, line: lineOf(starts, start + (m.index ?? 0)) });
    }
    if (kind === "axiom") flags.push({ kind: "axiom", line: startLine });
    if (pre.modifiers.includes("unsafe")) flags.push({ kind: "unsafe", line: startLine });

    const doc = attachDoc(docs, start, code);
    const srcStart = start;
    decls.push({
      name,
      fullName,
      kind,
      modifiers: pre.modifiers,
      attributes: pre.attributes,
      namespace: ns,
      scope: currentScope(),
      doc,
      startLine,
      endLine: lineOf(starts, Math.max(start, end - 1)),
      source: src.slice(srcStart, end),
      signature,
      binders,
      type,
      signatureOffset: src.slice(srcStart, end).indexOf(signature),
      bodyOffset: bodyFrom,
      body,
      proofStyle,
      flags,
      signatureTokens: tokens(local.slice(i, sigEnd)),
      bodyTokens: tokens(maskedBody),
    });
  }

  return {
    imports,
    moduleDoc: moduleDocComment ? dedent(moduleDocComment.text) : null,
    decls,
    variables,
    notations,
    opens: [...opens],
    lineCount: starts.length,
    sectionDocs: comments
      .filter((c) => c.kind === "moduleDoc" && c !== moduleDocComment)
      .map((c) => ({ line: lineOf(starts, c.start), text: dedent(c.text) })),
    stray,
  };
}

/** The doc comment that ends right before `start`, with only whitespace in between. */
function attachDoc(docs: Comment[], start: number, code: string): string | null {
  for (let k = docs.length - 1; k >= 0; k--) {
    const d = docs[k];
    if (d.end <= start) {
      return code.slice(d.end, start).trim() === "" ? dedent(d.text) : null;
    }
  }
  return null;
}

function dedent(s: string): string {
  const lines = s.replace(/^\n/, "").replace(/\s+$/, "").split("\n");
  const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)![0].length));
  return lines.map((l) => l.slice(Number.isFinite(indent) ? indent : 0)).join("\n").trim();
}

export function isProposition(d: Decl): boolean {
  return PROPOSITION_KINDS.includes(d.kind);
}
