/**
 * Places in a Lean statement where a mathematician's reading and Lean's meaning often part ways,
 * found by rules on the text (no AI): truncated subtraction, division by zero, ranges that start at
 * 0, casts, strict versus non-strict inequalities, quantifier order, junk values of partial
 * functions. Each comes with what to check. A trap found here is a reason to look, not a verdict.
 */

export interface Trap {
  id: string;
  title: string;
  /** What to check, in words with $…$ math. */
  explain: string;
}

const ASCRIPTION = /\(\s*[^():]+?\s*:\s*(ℝ|ℚ|ℤ|ℂ|ℕ)\s*\)/;

const RULES: { id: string; title: string; test: (s: { all: string; binders: string; type: string }) => boolean; explain: string }[] = [
  {
    id: "nat-subtraction",
    title: "Subtraction on ℕ",
    test: ({ all }) => /ℕ|\bNat\b/.test(all) && /[\w)\]}]\s+-\s+[\w(↑]/.test(all),
    explain:
      "On $\\mathbb{N}$ subtraction stops at $0$: $3 - 5 = 0$. Where a paper's $a - b$ could be negative, check the statement still says what you expect when the second number is larger.",
  },
  {
    id: "division",
    title: "Division",
    test: ({ all }) => /[\w)\]}]\s*\/\s*[\w(↑]/.test(all),
    explain:
      "In Lean $x / 0 = 0$, and on $\\mathbb{N}$ and $\\mathbb{Z}$ division rounds down ($7 / 2 = 3$). Check the statement does not quietly rely on either.",
  },
  {
    id: "modulo",
    title: "Remainder",
    test: ({ all }) => /[\w)]\s*%\s*[\w(]/.test(all),
    explain: "`a % b` is the remainder of $a$ divided by $b$, and in Lean $a \\% 0 = a$.",
  },
  {
    id: "range",
    title: "Ranges start at 0",
    // `Finset.range`, or a bare `range` under `open Finset`; not `Set.range f`, the image of a function.
    test: ({ all }) => /(?<![\w.])(Finset\.)?range\b/.test(all.replace(/\bSet\.range\b/g, "")),
    explain: "`Finset.range n` is $\\{0, 1, \\dots, n-1\\}$: it starts at $0$ and stops before $n$. A paper's $1 \\le i \\le n$ is a different set.",
  },
  {
    id: "intervals",
    title: "Interval ends",
    test: ({ all }) => /\b(Finset\.|Set\.)?I(cc|co|oc|oo|ci|ic|oi|io)\b/.test(all),
    explain: "`Icc a b` includes both ends, `Ico a b` leaves out $b$, `Ioc a b` leaves out $a$, `Ioo a b` both. Check the ends match.",
  },
  {
    id: "cast",
    title: "A conversion between number systems",
    // `↑x`, or an ascription `(x : ℝ)` inside a type; a binder `(n : ℕ)` only declares a variable.
    test: ({ all, binders, type }) =>
      /↑/.test(all) || ASCRIPTION.test(`${binderTypes(binders)} ${type.replace(/([∃∀∑∏]\s*)\(\s*[^():]+:/g, "$1(")}`),
    explain:
      "A value is converted (for example from $\\mathbb{N}$ to $\\mathbb{R}$). Check where: an operation done before the conversion, like division on $\\mathbb{N}$, rounds first.",
  },
  {
    id: "inequality",
    title: "Strict or not",
    test: ({ type }) => /[<>≤≥]/.test(type),
    explain: "$<$ and $\\le$ differ exactly at the boundary. Check each inequality is the one you mean, in the direction you mean.",
  },
  {
    id: "quantifiers",
    title: "Order of ∀ and ∃",
    test: ({ type }) => /∀[\s\S]*∃|∃[\s\S]*∀/.test(type),
    explain:
      "$\\forall x\\, \\exists y$ lets $y$ depend on $x$; $\\exists y\\, \\forall x$ asks for one $y$ that works for every $x$, which is much stronger. Check the order.",
  },
  {
    id: "card",
    title: "Sizes of possibly infinite sets",
    test: ({ all }) => /\bncard\b|\bNat\.card\b|\bencard\b/.test(all),
    explain: "`Set.ncard` and `Nat.card` are $0$ for an infinite set. Check the set is known to be finite where its size is used.",
  },
  {
    id: "partial-functions",
    title: "Functions defined everywhere",
    test: ({ all }) => /√|\bsqrt\b|\bReal\.log\b|\blog\b|\bsSup\b|\bsInf\b|⨆|⨅|\biSup\b|\biInf\b|\blimUnder\b|\bderiv\b|∫/.test(all),
    explain:
      "Lean gives such functions a value everywhere: $\\sqrt{x} = 0$ for $x < 0$, $\\log 0 = 0$, a supremum of an unbounded set is $0$, the derivative of a non-differentiable function is $0$, a non-integrable function has integral $0$. Check the statement does not pass through one of these values.",
  },
];

/**
 * The binder list with each top-level binder's names removed, `(a b : T)` becoming `(T)`: what is
 * left is the types, where conversions can appear. Inner parentheses, like `(0 : ℝ)` inside a
 * hypothesis, are left alone.
 */
function binderTypes(binders: string): string {
  let out = "";
  let depth = 0;
  for (let i = 0; i < binders.length; i++) {
    const c = binders[i];
    if ("([{⦃".includes(c)) {
      depth++;
      out += c;
      if (depth === 1) {
        const m = /^\s*[^\s:()\[\]{}⦃⦄]+(?:\s+[^\s:()\[\]{}⦃⦄]+)*\s*:(?!=)/.exec(binders.slice(i + 1));
        if (m) i += m[0].length;
      }
      continue;
    }
    if (")]}⦄".includes(c)) depth--;
    out += c;
  }
  return out;
}

export function statementTraps(binders: string, type: string): Trap[] {
  const s = { all: `${binders} ${type}`, binders, type };
  return RULES.filter((r) => r.test(s)).map(({ id, title, explain }) => ({ id, title, explain }));
}
