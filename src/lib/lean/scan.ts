/**
 * A text-level scanner for Lean 4 source.
 *
 * `mask` returns a copy of the source of the same length in which every comment and every
 * string literal is blanked out (newlines are kept), so offsets and line numbers still line up
 * with the original. All later checks run on the masked copy: a `sorry` inside a comment or a
 * string must never count.
 */

export type CommentKind = "line" | "block" | "doc" | "moduleDoc";

export interface Comment {
  kind: CommentKind;
  start: number;
  end: number;
  /** The comment's text without its delimiters. */
  text: string;
}

export interface Masked {
  code: string;
  comments: Comment[];
}

const IDENT_CHAR = /[\p{L}\p{N}_'!?₀-₉ₐ-ₜᵢ-ᵪ.]/u;

export function mask(src: string): Masked {
  const out: string[] = new Array(src.length);
  const comments: Comment[] = [];
  const blank = (from: number, to: number) => {
    for (let k = from; k < to; k++) out[k] = src[k] === "\n" ? "\n" : " ";
  };

  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];

    // Line comment.
    if (c === "-" && n === "-") {
      let j = src.indexOf("\n", i);
      if (j === -1) j = src.length;
      comments.push({ kind: "line", start: i, end: j, text: src.slice(i + 2, j) });
      blank(i, j);
      i = j;
      continue;
    }

    // Block comment, possibly nested: /- ... -/, doc /-- ... -/, module doc /-! ... -/.
    if (c === "/" && n === "-") {
      const kind: CommentKind = src[i + 2] === "-" && src[i + 3] !== "/" ? "doc" : src[i + 2] === "!" ? "moduleDoc" : "block";
      let depth = 1;
      let j = i + 2;
      while (j < src.length && depth > 0) {
        if (src[j] === "/" && src[j + 1] === "-") {
          depth++;
          j += 2;
        } else if (src[j] === "-" && src[j + 1] === "/") {
          depth--;
          j += 2;
        } else j++;
      }
      const open = kind === "block" ? 2 : 3;
      comments.push({ kind, start: i, end: j, text: src.slice(i + open, Math.max(i + open, j - 2)) });
      blank(i, j);
      i = j;
      continue;
    }

    // String literal; keep the quotes, blank the inside.
    if (c === '"') {
      let j = i + 1;
      while (j < src.length && src[j] !== '"') j += src[j] === "\\" ? 2 : 1;
      out[i] = '"';
      blank(i + 1, Math.min(j, src.length));
      if (j < src.length) out[j] = '"';
      i = j + 1;
      continue;
    }

    // Character literal such as 'a' or '\n' (but not the prime in h').
    if (c === "'" && (i === 0 || !IDENT_CHAR.test(src[i - 1]))) {
      const close = n === "\\" ? i + 3 : i + 2;
      if (src[close] === "'") {
        out[i] = "'";
        blank(i + 1, close);
        out[close] = "'";
        i = close + 1;
        continue;
      }
    }

    out[i] = c;
    i++;
  }
  return { code: out.join(""), comments };
}

/** Offsets of the start of each line, for offset → line conversion. */
export function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
  return starts;
}

/** 1-based line number of an offset. */
export function lineOf(starts: number[], offset: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}
