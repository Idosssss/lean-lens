/**
 * The words for library functions, used by the plain reading (words.ts) and by the hover cards on
 * names. Each entry says how to read an application in English and what the name means, in one or
 * two sentences a mathematician can check against the documentation it links to.
 */

import { table } from "./table";
import { termLatex, type TermNode as Node } from "./latex";

type L = (label: string) => string;

export interface Entry {
  /** The full Mathlib name, for the documentation link. */
  full?: string;
  /** What the name means, for the hover card ($…$ allowed). */
  gloss: string;
  /** Arguments the reading needs (default 1); `max` is how many it can use. */
  arity?: number;
  max?: number;
  /** Leading arguments that are not part of the reading (a field ℝ, a ring R). */
  drop?: number;
  /** With dot notation (p.eval x) the receiver is this argument of the function (eval x p: 1). */
  recv?: number;
  /** The function itself, named without an argument: "the exponential function". */
  fn?: (link: L) => string;
  /** As a noun: "the derivative of p". */
  say?: (a: string[], raw: Node[], link: L) => string;
  /** The noun for "any" of it, when its argument is used nowhere else: "any constant polynomial". */
  any?: (link: L) => string;
  /** As a property: "x is a root of p". */
  claim?: (a: string[], raw: Node[], link: L) => string;
  /** Membership in it: x ∈ p.roots → "x is a root of p". */
  member?: (x: string, a: string[], link: L, raw?: Node[]) => string;
}

const tex = (n: Node) => termLatex(n).latex;
/** A number, a letter, or n + 1: small enough to sit inside a formula like X^n. */
const simple = (n: Node | undefined): boolean =>
  !!n && (n.k === "num" || (n.k === "id" && /^[\p{L}][₀-₉']*$/u.test(n.v)) || (n.k === "bin" && ["+", "-"].includes(n.op) && simple(n.l) && simple(n.r)));
// X^n, X^{e'}: only a single digit run or letter goes without braces (X^e' would be a double superscript).
const sup = (n: Node) => (/^(\d+|[\p{L}]|\\[a-zA-Z]+)$/u.test(tex(n)) ? tex(n) : `{${tex(n)}}`);

/**
 * `range n` (the numbers below n) or `range f` (the values of f)? Lean tells them apart by type; a
 * reading only sees the argument, so a count (a numeral, arithmetic, n or m, a cardinality) means
 * numbers and anything else a function.
 */
function isCount(n: Node | undefined): boolean {
  if (!n) return false;
  if (n.k === "num") return true;
  if (n.k === "bin") return ["+", "-", "*", "/", "^", "%"].includes(n.op);
  if (n.k === "id") return /^[nmkNMKj][₀-₉']*$/.test(n.v) || /(card|length|natDegree|size)$/.test(n.v);
  if (n.k === "app" && n.f.k === "id") return /(card|length|natDegree|size|succ|pred|finrank)$/.test(n.f.v);
  return false;
}

const of = (word: string, gloss: string, full?: string, extra: Partial<Entry> = {}): Entry => ({
  full,
  gloss,
  say: (a, _r, link) => `the ${link(word)} of ${a[0]}`,
  ...extra,
});

export const VOCAB: Record<string, Entry> = table({
  /* ---- Polynomials ---- */
  derivative: of("derivative", "The formal derivative of a polynomial: it sends $\\sum_n a_n X^n$ to $\\sum_n n\\,a_n X^{n-1}$, with no limits involved.", "Polynomial.derivative"),
  C: {
    full: "Polynomial.C",
    gloss: "$C\\,a$ is the constant polynomial with value $a$: the number $a$ seen as a polynomial.",
    say: (a, _r, link) => (a[0].startsWith("$") ? `the ${link("constant polynomial")} ${a[0]}` : `the ${link("constant polynomial")} equal to ${a[0]}`),
    any: (link) => `any ${link("constant polynomial")}`,
  },
  X: { full: "Polynomial.X", gloss: "The variable $X$ of a polynomial ring: the polynomial whose only term is $X$.", arity: 0, say: (_a, _r, link) => link("$X$") },
  coeff: {
    full: "Polynomial.coeff",
    gloss: "$p.\\mathrm{coeff}\\ n$ is the coefficient of $X^n$ in the polynomial $p$ (zero if that term is absent).",
    arity: 2,
    say: (a, r, link) => (simple(r[1]) ? `the ${link("coefficient")} of $X^${sup(r[1])}$ in ${a[0]}` : `the ${link("coefficient")} number ${a[1]} of ${a[0]}`),
  },
  degree: {
    full: "Polynomial.degree",
    gloss: "The degree. Of a polynomial: the largest exponent with a nonzero coefficient ($\\bot$ for the zero polynomial). Of a vertex in a graph: its number of neighbours.",
    max: 2,
    say: (a, _r, link) => (a.length > 1 ? `the ${link("degree")} of ${a[1]} in ${a[0]}` : `the ${link("degree")} of ${a[0]}`),
  },
  natDegree: of("degree", "The degree of a polynomial as a natural number: the largest exponent with a nonzero coefficient, and $0$ for the zero polynomial.", "Polynomial.natDegree"),
  leadingCoeff: of("leading coefficient", "The coefficient of the highest power of $X$ in a polynomial.", "Polynomial.leadingCoeff"),
  natTrailingDegree: of("lowest degree", "The smallest exponent with a nonzero coefficient in a polynomial.", "Polynomial.natTrailingDegree"),
  roots: of("roots", "The roots of a polynomial, listed with multiplicity (a multiset).", "Polynomial.roots", {
    member: (x, a, link) => `${x} is a ${link("root")} of ${a[0]}`,
  }),
  support: of("support", "The support: for a polynomial, the exponents with a nonzero coefficient; for a function, the points where it is nonzero; for a walk, the vertices it visits.", "Polynomial.support"),
  eval: {
    full: "Polynomial.eval",
    gloss: "$p.\\mathrm{eval}\\ x$ is the value of the polynomial $p$ at $x$: substitute $x$ for $X$.",
    arity: 2,
    recv: 1,
    say: (a, _r, link) => `${a[1]} ${link("evaluated")} at ${a[0]}`,
  },
  aeval: { full: "Polynomial.aeval", gloss: "Evaluates a polynomial at an element of an algebra: substitute $x$ for $X$.", arity: 2, recv: 1, say: (a, _r, link) => `${a[1]} ${link("evaluated")} at ${a[0]}` },
  "eval₂": { full: "Polynomial.eval₂", gloss: "Evaluates a polynomial after mapping its coefficients by a ring homomorphism.", arity: 3, recv: 2, say: (a, _r, link) => `${a[2]} ${link("evaluated")} at ${a[1]} (coefficients mapped by ${a[0]})` },
  IsRoot: { full: "Polynomial.IsRoot", gloss: "$p.\\mathrm{IsRoot}\\ x$ says that $p$ evaluated at $x$ is zero.", arity: 2, claim: (a, _r, link) => `${a[1]} is a ${link("root")} of ${a[0]}` },
  rootMultiplicity: { full: "Polynomial.rootMultiplicity", gloss: "How many times $(X - a)$ divides the polynomial.", arity: 2, say: (a, _r, link) => `the ${link("multiplicity")} of ${a[0]} as a root of ${a[1]}` },
  monomial: {
    full: "Polynomial.monomial",
    gloss: "$\\mathrm{monomial}\\ n\\ a$ is the one-term polynomial $a X^n$.",
    arity: 2,
    say: (a, r, link) => (simple(r[0]) && simple(r[1]) ? `the ${link("monomial")} $${tex(r[1])}X^${sup(r[0])}$` : `the ${link("monomial")} of degree ${a[0]} with coefficient ${a[1]}`),
  },
  comp: { full: "Polynomial.comp", gloss: "$p.\\mathrm{comp}\\ q$ is $p(q(X))$: the polynomial $q$ substituted for $X$ in $p$.", arity: 2, say: (a, _r, link) => `${a[0]} ${link("composed")} with ${a[1]}` },
  map: { full: "Polynomial.map", gloss: "Transports an object along $f$: for a polynomial, applies $f$ to every coefficient; for a list, to every entry.", arity: 2, recv: 1, say: (a, _r, link) => `${a[1]} ${link("mapped")} by ${a[0]}` },
  "Polynomial.sum": { full: "Polynomial.sum", gloss: "$p.\\mathrm{sum}\\ f$ adds up $f\\,n\\,a_n$ over the terms $a_n X^n$ of $p$.", arity: 2, say: (a, _r, link) => `the ${link("sum")} of ${a[1]} over the terms of ${a[0]}` },
  divByMonic: { full: "Polynomial.divByMonic", gloss: "The quotient of polynomial division by a monic polynomial.", arity: 2, say: (a, _r, link) => `the ${link("quotient")} of ${a[0]} by ${a[1]}` },
  modByMonic: { full: "Polynomial.modByMonic", gloss: "The remainder of polynomial division by a monic polynomial.", arity: 2, say: (a, _r, link) => `the ${link("remainder")} of ${a[0]} divided by ${a[1]}` },
  Splits: { full: "Polynomial.Splits", gloss: "A polynomial splits when it is a product of linear factors.", arity: 1, max: 2, claim: (a, _r, link) => `${a[a.length - 1]} ${link("splits")} into linear factors` },

  /* ---- Options: a computation that may fail ---- */
  some: { full: "Option.some", gloss: "$\\mathrm{some}\\ x$: a computation that succeeded, with result $x$ (the alternative is $\\mathrm{none}$, no result).", say: (a, _r, link) => `the ${link("result")} ${a[0]}` },
  "Option.some": { full: "Option.some", gloss: "$\\mathrm{some}\\ x$: a computation that succeeded, with result $x$.", say: (a, _r, link) => `the ${link("result")} ${a[0]}` },
  none: { full: "Option.none", gloss: "$\\mathrm{none}$: a computation that gave no result (it failed or was refused).", arity: 0, say: (_a, _r, link) => link("no result") },
  "Option.none": { full: "Option.none", gloss: "$\\mathrm{none}$: a computation that gave no result.", arity: 0, say: (_a, _r, link) => link("no result") },

  /* ---- Numbers ---- */
  choose: { full: "Nat.choose", gloss: "$\\binom{n}{k}$: the number of ways to choose $k$ elements from $n$.", arity: 2, say: (a, _r, link) => `${a[0]} ${link("choose")} ${a[1]}` },
  gcd: { full: "Nat.gcd", gloss: "The greatest common divisor: the largest number dividing both.", arity: 2, say: (a, _r, link) => `the ${link("greatest common divisor")} of ${a[0]} and ${a[1]}` },
  lcm: { full: "Nat.lcm", gloss: "The least common multiple: the smallest positive number both divide.", arity: 2, say: (a, _r, link) => `the ${link("least common multiple")} of ${a[0]} and ${a[1]}` },
  succ: { full: "Nat.succ", gloss: "The successor of a natural number: $n + 1$.", say: (a, r) => (simple(r[0]) ? `$${tex(r[0])} + 1$` : `${a[0]} plus one`) },
  pred: { full: "Nat.pred", gloss: "The predecessor of a natural number: $n - 1$, and $0$ for $0$.", say: (a, r) => (simple(r[0]) ? `$${tex(r[0])} - 1$` : `${a[0]} minus one`) },
  factorial: { full: "Nat.factorial", gloss: "$n! = 1 \\cdot 2 \\cdots n$, with $0! = 1$.", say: (a, _r, link) => `${a[0]} ${link("factorial")}` },
  minFac: of("smallest prime factor", "The smallest prime dividing $n$ (and $1$ for $n = 1$).", "Nat.minFac"),
  totient: of("Euler totient", "$\\varphi(n)$: how many numbers from $1$ to $n$ are coprime to $n$.", "Nat.totient"),
  divisors: of("divisors", "The finite set of positive divisors of $n$.", "Nat.divisors", { member: (x, a, link) => `${x} is a ${link("divisor")} of ${a[0]}` }),
  properDivisors: of("proper divisors", "The divisors of $n$ smaller than $n$.", "Nat.properDivisors", { member: (x, a, link) => `${x} is a ${link("proper divisor")} of ${a[0]}` }),
  primeFactors: of("prime factors", "The finite set of primes dividing $n$.", "Nat.primeFactors", { member: (x, a, link) => `${x} is a ${link("prime factor")} of ${a[0]}` }),
  factorization: { full: "Nat.factorization", gloss: "$n.\\mathrm{factorization}\\ p$ is the exponent of the prime $p$ in $n$.", arity: 2, say: (a, _r, link) => `the ${link("exponent")} of ${a[1]} in ${a[0]}` },
  digits: { full: "Nat.digits", gloss: "The digits of $n$ in base $b$, least significant first.", arity: 2, say: (a, _r, link) => `the ${link("digits")} of ${a[1]} in base ${a[0]}` },
  fib: { full: "Nat.fib", gloss: "The Fibonacci numbers: $F_0 = 0$, $F_1 = 1$, $F_{n+2} = F_n + F_{n+1}$.", say: (a, r, link) => (simple(r[0]) ? `the ${link("Fibonacci number")} $F_${sup(r[0])}$` : `the ${link("Fibonacci number")} with index ${a[0]}`) },
  natAbs: of("absolute value", "The absolute value of an integer, as a natural number.", "Int.natAbs"),
  toNat: { full: "Int.toNat", gloss: "An integer as a natural number: itself if non-negative, $0$ otherwise.", say: (a) => a[0] },
  abs: of("absolute value", "$|x|$: $x$ if $x \\ge 0$, and $-x$ otherwise.", "abs"),
  max: { full: "Max.max", gloss: "The larger of two values.", arity: 2, say: (a, _r, link) => `the ${link("larger")} of ${a[0]} and ${a[1]}` },
  min: { full: "Min.min", gloss: "The smaller of two values.", arity: 2, say: (a, _r, link) => `the ${link("smaller")} of ${a[0]} and ${a[1]}` },
  "Nat.sqrt": of("integer square root", "The largest natural number whose square is at most $n$.", "Nat.sqrt"),
  "Nat.log": { full: "Nat.log", gloss: "$\\log_b n$ rounded down: the largest $k$ with $b^k \\le n$.", arity: 2, say: (a, _r, link) => `the base-${a[0]} ${link("logarithm")} of ${a[1]}, rounded down` },
  ModEq: { full: "Nat.ModEq", gloss: "$a \\equiv b \\pmod n$: $a$ and $b$ leave the same remainder when divided by $n$.", arity: 3, claim: (a, _r, link) => `${a[1]} and ${a[2]} are ${link("congruent")} modulo ${a[0]}` },
  "Nat.ModEq": { full: "Nat.ModEq", gloss: "$a \\equiv b \\pmod n$: $a$ and $b$ leave the same remainder when divided by $n$.", arity: 3, claim: (a, _r, link) => `${a[1]} and ${a[2]} are ${link("congruent")} modulo ${a[0]}` },
  "Int.ModEq": { full: "Int.ModEq", gloss: "$a \\equiv b \\pmod n$ for integers.", arity: 3, claim: (a, _r, link) => `${a[1]} and ${a[2]} are ${link("congruent")} modulo ${a[0]}` },

  /* ---- Real analysis ---- */
  "Real.sqrt": of("square root", "The non-negative square root, with $\\sqrt{x} = 0$ for $x < 0$.", "Real.sqrt", { fn: (link) => `the ${link("square root")} function` }),
  sqrt: of("square root", "The non-negative square root.", "Real.sqrt", { fn: (link) => `the ${link("square root")} function` }),
  "Real.exp": { fn: (link) => `the ${link("exponential function")}`, full: "Real.exp", gloss: "The exponential function $e^x$.", say: (a, r, link) => (simple(r[0]) ? `${link("$e$")} to the power $${tex(r[0])}$` : `the ${link("exponential")} of ${a[0]}`) },
  exp: { fn: (link) => `the ${link("exponential function")}`, full: "Real.exp", gloss: "The exponential function $e^x$.", say: (a, r, link) => (simple(r[0]) ? `${link("$e$")} to the power $${tex(r[0])}$` : `the ${link("exponential")} of ${a[0]}`) },
  "Real.log": of("natural logarithm", "The natural logarithm, with $\\log 0 = 0$ and $\\log(-x) = \\log x$ (a Lean convention).", "Real.log", { fn: (link) => `the ${link("logarithm")}` }),
  log: of("logarithm", "The natural logarithm.", "Real.log", { fn: (link) => `the ${link("logarithm")}` }),
  "Real.sin": of("sine", "The sine function.", "Real.sin", { fn: (link) => `the ${link("sine")} function` }),
  "Real.cos": of("cosine", "The cosine function.", "Real.cos", { fn: (link) => `the ${link("cosine")} function` }),
  "Real.tan": of("tangent", "The tangent function.", "Real.tan", { fn: (link) => `the ${link("tangent")} function` }),
  sin: of("sine", "The sine function.", "Real.sin", { fn: (link) => `the ${link("sine")} function` }),
  cos: of("cosine", "The cosine function.", "Real.cos", { fn: (link) => `the ${link("cosine")} function` }),
  tan: of("tangent", "The tangent function.", "Real.tan", { fn: (link) => `the ${link("tangent")} function` }),
  "Real.arctan": of("arctangent", "The inverse of the tangent, with values in $(-\\pi/2, \\pi/2)$.", "Real.arctan", { fn: (link) => `the ${link("arctangent")}` }),
  "Real.pi": { full: "Real.pi", gloss: "The number $\\pi$.", arity: 0, say: (_a, _r, link) => link("$\\pi$") },
  "π": { full: "Real.pi", gloss: "The number $\\pi$.", arity: 0, say: (_a, _r, link) => link("$\\pi$") },
  deriv: {
    full: "deriv",
    gloss: "$\\mathrm{deriv}\\ f\\ x$ is the derivative of $f$ at $x$ (and $0$ where $f$ is not differentiable).",
    arity: 1,
    max: 2,
    say: (a, _r, link) => (a.length > 1 ? `the ${link("derivative")} of ${a[0]} at ${a[1]}` : `the ${link("derivative")} of ${a[0]}`),
  },
  HasDerivAt: { full: "HasDerivAt", gloss: "$f$ has derivative $f'$ at $x$: the limit of the difference quotient at $x$ is $f'$.", arity: 3, claim: (a, _r, link) => `${a[0]} has ${link("derivative")} ${a[1]} at ${a[2]}` },
  ContinuousAt: { full: "ContinuousAt", gloss: "$f$ is continuous at the point $x$.", arity: 2, claim: (a, _r, link) => `${a[0]} is ${link("continuous")} at ${a[1]}` },
  ContinuousOn: { full: "ContinuousOn", gloss: "$f$ is continuous at every point of the set $s$ (looking only at points of $s$).", arity: 2, claim: (a, _r, link) => `${a[0]} is ${link("continuous")} on ${a[1]}` },
  DifferentiableAt: { full: "DifferentiableAt", gloss: "$f$ is differentiable at the point $x$.", arity: 2, drop: 1, claim: (a, _r, link) => `${a[0]} is ${link("differentiable")} at ${a[1]}` },
  DifferentiableOn: { full: "DifferentiableOn", gloss: "$f$ is differentiable at every point of $s$.", arity: 2, drop: 1, claim: (a, _r, link) => `${a[0]} is ${link("differentiable")} on ${a[1]}` },
  HasStrictDerivAt: { full: "HasStrictDerivAt", gloss: "$f$ has derivative $f'$ at $x$ in a strong sense (strict differentiability).", arity: 3, claim: (a, _r, link) => `${a[0]} has ${link("derivative")} ${a[1]} at ${a[2]}` },
  HasDerivWithinAt: { full: "HasDerivWithinAt", gloss: "$f$ has derivative $f'$ at $x$, looking only at points of $s$.", arity: 4, claim: (a, _r, link) => `${a[0]} has ${link("derivative")} ${a[1]} at ${a[3]} within ${a[2]}` },
  HasSum: { full: "HasSum", gloss: "$\\mathrm{HasSum}\\ f\\ a$: the series $\\sum f(n)$ converges (unconditionally) to $a$.", arity: 2, claim: (a, _r, link) => `the ${link("series")} of ${a[0]} sums to ${a[1]}` },
  Summable: { full: "Summable", gloss: "The series $\\sum f(n)$ converges (unconditionally).", claim: (a, _r, link) => `the ${link("series")} of ${a[0]} converges` },
  ContDiff: { full: "ContDiff", gloss: "$\\mathrm{ContDiff}\\ 𝕜\\ n\\ f$: $f$ is $n$ times continuously differentiable.", arity: 2, drop: 1, claim: (a, _r, link) => `${a[1]} is ${a[0]} times ${link("continuously differentiable")}` },
  ContDiffOn: { full: "ContDiffOn", gloss: "$f$ is $n$ times continuously differentiable on $s$.", arity: 3, drop: 1, claim: (a, _r, link) => `${a[1]} is ${a[0]} times ${link("continuously differentiable")} on ${a[2]}` },
  ContDiffAt: { full: "ContDiffAt", gloss: "$f$ is $n$ times continuously differentiable at $x$.", arity: 3, drop: 1, claim: (a, _r, link) => `${a[1]} is ${a[0]} times ${link("continuously differentiable")} at ${a[2]}` },
  AnalyticOn: { full: "AnalyticOn", gloss: "$f$ is analytic on $s$: near each point it equals a convergent power series.", arity: 2, drop: 1, claim: (a, _r, link) => `${a[0]} is ${link("analytic")} on ${a[1]}` },
  AnalyticOnNhd: { full: "AnalyticOnNhd", gloss: "$f$ is analytic on a neighbourhood of every point of $s$.", arity: 2, drop: 1, claim: (a, _r, link) => `${a[0]} is ${link("analytic")} near every point of ${a[1]}` },
  AnalyticAt: { full: "AnalyticAt", gloss: "$f$ equals a convergent power series near $x$.", arity: 2, drop: 1, claim: (a, _r, link) => `${a[0]} is ${link("analytic")} at ${a[1]}` },
  DifferentiableWithinAt: { full: "DifferentiableWithinAt", gloss: "$f$ is differentiable at $x$, looking only at points of $s$.", arity: 3, drop: 1, claim: (a, _r, link) => `${a[0]} is ${link("differentiable")} at ${a[2]} within ${a[1]}` },
  // Calculus on manifolds. The first arguments are the models with corners I and J (one for a set or a
  // point), which say how each manifold looks like a vector space; a reader does not need them.
  MDifferentiable: { full: "MDifferentiable", gloss: "$f$ is differentiable at every point, as a map between manifolds.", arity: 1, drop: 2, claim: (a, _r, link) => `${a[0]} is ${link("differentiable")}` },
  MDifferentiableAt: { full: "MDifferentiableAt", gloss: "$f$ is differentiable at $x$, as a map between manifolds.", arity: 2, drop: 2, claim: (a, _r, link) => `${a[0]} is ${link("differentiable")} at ${a[1]}` },
  MDifferentiableOn: { full: "MDifferentiableOn", gloss: "$f$ is differentiable at every point of $s$, looking only at points of $s$ (manifolds).", arity: 2, drop: 2, claim: (a, _r, link) => `${a[0]} is ${link("differentiable")} on ${a[1]}` },
  MDifferentiableWithinAt: { full: "MDifferentiableWithinAt", gloss: "$f$ is differentiable at $x$, looking only at points of $s$ (manifolds).", arity: 3, drop: 2, claim: (a, _r, link) => `${a[0]} is ${link("differentiable")} at ${a[2]} within ${a[1]}` },
  // Module.Finite R M: the module M, over the ring R. Said of M, never "R and M are finite".
  "Module.Finite": { full: "Module.Finite", gloss: "$M$ is a finitely generated $R$-module: finitely many elements span it.", arity: 2, claim: (a, _r, link) => `${a[1]} is a ${link("finitely generated")} module over ${a[0]}` },
  "Module.Free": { full: "Module.Free", gloss: "$M$ is a free $R$-module: it has a basis.", arity: 2, claim: (a, _r, link) => `${a[1]} is a ${link("free")} module over ${a[0]}` },
  "Module.Projective": { full: "Module.Projective", gloss: "$M$ is a projective $R$-module: a direct summand of a free module.", arity: 2, claim: (a, _r, link) => `${a[1]} is a ${link("projective")} module over ${a[0]}` },
  FiniteDimensional: { full: "FiniteDimensional", gloss: "$V$ has a finite basis over the field $K$.", arity: 2, claim: (a, _r, link) => `${a[1]} is ${link("finite-dimensional")} over ${a[0]}` },
  "Matrix.IsHermitian": { full: "Matrix.IsHermitian", gloss: "$M$ equals its conjugate transpose $M^{*}$.", arity: 1, claim: (a, _r, link) => `${a[0]} is ${link("Hermitian")}` },
  IsHermitian: { full: "Matrix.IsHermitian", gloss: "$M$ equals its conjugate transpose $M^{*}$.", arity: 1, claim: (a, _r, link) => `${a[0]} is ${link("Hermitian")}` },
  PosDef: { full: "Matrix.PosDef", gloss: "$M$ is Hermitian and $x^{*} M x > 0$ for every nonzero vector $x$.", arity: 1, claim: (a, _r, link) => `${a[0]} is ${link("positive definite")}` },
  PosSemidef: { full: "Matrix.PosSemidef", gloss: "$M$ is Hermitian and $x^{*} M x \\ge 0$ for every vector $x$.", arity: 1, claim: (a, _r, link) => `${a[0]} is ${link("positive semidefinite")}` },
  IsSymm: { full: "Matrix.IsSymm", gloss: "$M$ equals its transpose $M^{T}$.", arity: 1, claim: (a, _r, link) => `${a[0]} is ${link("symmetric")}` },
  re: of("real part", "The real part of a complex number: $\\operatorname{Re}(a + bi) = a$.", "Complex.re"),
  im: of("imaginary part", "The imaginary part of a complex number: $\\operatorname{Im}(a + bi) = b$.", "Complex.im"),
  "Complex.re": of("real part", "The real part of a complex number: $\\operatorname{Re}(a + bi) = a$.", "Complex.re"),
  "Complex.im": of("imaginary part", "The imaginary part of a complex number: $\\operatorname{Im}(a + bi) = b$.", "Complex.im"),
  "Matrix.IsSymm": { full: "Matrix.IsSymm", gloss: "$M$ equals its transpose $M^{T}$.", arity: 1, claim: (a, _r, link) => `${a[0]} is ${link("symmetric")}` },
  "Matrix.PosDef": { full: "Matrix.PosDef", gloss: "$M$ is Hermitian and $x^{*} M x > 0$ for every nonzero vector $x$.", arity: 1, claim: (a, _r, link) => `${a[0]} is ${link("positive definite")}` },
  "Matrix.PosSemidef": { full: "Matrix.PosSemidef", gloss: "$M$ is Hermitian and $x^{*} M x \\ge 0$ for every vector $x$.", arity: 1, claim: (a, _r, link) => `${a[0]} is ${link("positive semidefinite")}` },
  ContMDiff: { full: "ContMDiff", gloss: "$f$ is $n$ times continuously differentiable ($C^n$) as a map between manifolds; $C^\\infty$ is smooth.", arity: 2, drop: 2, claim: (a, r, link) => `${a[1]} is ${link("of class")} $C^{${tex(r[0])}}$` },
  ContMDiffAt: { full: "ContMDiffAt", gloss: "$f$ is $n$ times continuously differentiable ($C^n$) at $x$ (manifolds).", arity: 3, drop: 2, claim: (a, r, link) => `${a[1]} is ${link("of class")} $C^{${tex(r[0])}}$ at ${a[2]}` },
  ContMDiffOn: { full: "ContMDiffOn", gloss: "$f$ is $n$ times continuously differentiable ($C^n$) on $s$ (manifolds).", arity: 3, drop: 2, claim: (a, r, link) => `${a[1]} is ${link("of class")} $C^{${tex(r[0])}}$ on ${a[2]}` },
  ContMDiffWithinAt: { full: "ContMDiffWithinAt", gloss: "$f$ is $n$ times continuously differentiable ($C^n$) at $x$, looking only at points of $s$ (manifolds).", arity: 4, drop: 2, claim: (a, r, link) => `${a[1]} is ${link("of class")} $C^{${tex(r[0])}}$ at ${a[3]} within ${a[2]}` },
  mfderiv: { full: "mfderiv", gloss: "The derivative of $f$ at $x$: a linear map between tangent spaces.", arity: 2, drop: 2, say: (a, _r, link) => `the ${link("derivative")} of ${a[0]} at ${a[1]}` },
  mfderivWithin: { full: "mfderivWithin", gloss: "The derivative of $f$ at $x$, looking only at points of $s$: a linear map between tangent spaces.", arity: 3, drop: 2, say: (a, _r, link) => `the ${link("derivative")} of ${a[0]} at ${a[2]} within ${a[1]}` },
  HasMFDerivAt: { full: "HasMFDerivAt", gloss: "$f$ is differentiable at $x$ with derivative $f'$ (manifolds).", arity: 3, drop: 2, claim: (a, _r, link) => `${a[0]} has ${link("derivative")} ${a[2]} at ${a[1]}` },
  HasMFDerivWithinAt: { full: "HasMFDerivWithinAt", gloss: "$f$ has derivative $f'$ at $x$, looking only at points of $s$ (manifolds).", arity: 4, drop: 2, claim: (a, _r, link) => `${a[0]} has ${link("derivative")} ${a[3]} at ${a[2]} within ${a[1]}` },
  TangentSpace: { full: "TangentSpace", gloss: "The tangent space of a manifold at the point $x$.", arity: 1, drop: 1, say: (a, _r, link) => `the ${link("tangent space")} at ${a[0]}` },
  tangentMap: { full: "tangentMap", gloss: "The map between tangent bundles induced by $f$: its derivative at every point.", arity: 1, drop: 2, say: (a, _r, link) => `the ${link("tangent map")} of ${a[0]}` },
  tangentMapWithin: { full: "tangentMapWithin", gloss: "The tangent map of $f$, with derivatives taken within $s$.", arity: 2, drop: 2, say: (a, _r, link) => `the ${link("tangent map")} of ${a[0]} within ${a[1]}` },
  UniqueMDiffOn: { full: "UniqueMDiffOn", gloss: "At every point of $s$, derivatives within $s$ are determined uniquely (true for open sets, and for manifolds with boundary).", arity: 1, drop: 1, claim: (a, _r, link) => `derivatives within ${a[0]} are ${link("unique")}` },
  UniqueMDiffWithinAt: { full: "UniqueMDiffWithinAt", gloss: "At $x$, derivatives within $s$ are determined uniquely.", arity: 2, drop: 1, claim: (a, _r, link) => `derivatives within ${a[0]} at ${a[1]} are ${link("unique")}` },
  // !![a, b; c, d]: a matrix given by its entries (the parser puts the number of columns first).
  "matrix:": { full: "Matrix.of", gloss: "A matrix written out entry by entry, row by row.", arity: 2, max: 10000, say: (_a, r) => `the matrix $${tex({ k: "app", f: { k: "id", v: "matrix:" }, args: r })}$` },
  // X⟦n⟧ and f⟦n⟧': an object or a morphism shifted n times (in a triangulated category, for example).
  "CategoryTheory.shift": { full: "CategoryTheory.shiftFunctor", gloss: "$X[n]$: $X$ moved by the shift functor $n$ times, as in a triangulated or derived category.", arity: 2, say: (_a, r) => `$${/[\s+\-*/=<>,]/.test(tex(r[0])) ? `(${tex(r[0])})` : tex(r[0])}[${tex(r[1])}]$` },
  derivWithin: { full: "derivWithin", gloss: "The derivative of $f$ at $x$, looking only at points of $s$.", arity: 3, say: (a, _r, link) => `the ${link("derivative")} of ${a[0]} at ${a[2]} within ${a[1]}` },
  sSup: of("supremum", "The least upper bound of a set (in ℝ: $0$ for an empty or unbounded set, by convention).", "sSup"),
  sInf: of("infimum", "The greatest lower bound of a set (in ℝ: $0$ for an empty or unbounded set, by convention).", "sInf"),
  sinh: of("hyperbolic sine", "$\\sinh x = (e^x - e^{-x})/2$.", "Real.sinh", { fn: (link) => `the ${link("hyperbolic sine")}` }),
  cosh: of("hyperbolic cosine", "$\\cosh x = (e^x + e^{-x})/2$.", "Real.cosh", { fn: (link) => `the ${link("hyperbolic cosine")}` }),
  arsinh: of("inverse hyperbolic sine", "The inverse of $\\sinh$.", "Real.arsinh", { fn: (link) => `the ${link("inverse hyperbolic sine")}` }),
  arctan: of("arctangent", "The inverse of the tangent.", "Real.arctan", { fn: (link) => `the ${link("arctangent")}` }),
  Reachable: { full: "SimpleGraph.Reachable", gloss: "$G.\\mathrm{Reachable}\\ u\\ v$: some walk in the graph $G$ goes from $u$ to $v$.", arity: 3, claim: (a, _r, link) => `${a[2]} is ${link("reachable")} from ${a[1]} in ${a[0]}` },
  neighborSet: { full: "SimpleGraph.neighborSet", gloss: "The vertices adjacent to $v$ in the graph.", arity: 2, say: (a, _r, link) => `the ${link("neighbours")} of ${a[1]} in ${a[0]}` },
  // G.Walk u v used as a premise (a function from walks): "there is a walk from u to v in G".
  Walk: { full: "SimpleGraph.Walk", gloss: "A walk in a graph: a sequence of vertices, each adjacent to the next.", arity: 3, claim: (a, _r, link) => `there is a ${link("walk")} from ${a[1]} to ${a[2]} in ${a[0]}`, say: (a, _r, link) => `the set of ${link("walks")} from ${a[1]} to ${a[2]} in ${a[0]}` },
  // CSLib's labelled transition systems (the course's router and our liveness project).
  LTS: { full: "Cslib.LTS", gloss: "A labelled transition system: states, labels, and a step relation saying which labelled steps from one state to another are allowed." },
  Tr: { full: "Cslib.LTS.Tr", gloss: "$\\mathit{lts}.\\mathrm{Tr}\\ s\\ \\mu\\ t$: the system can take one step from state $s$ to state $t$, labelled $\\mu$.", arity: 4, claim: (a, _r, link) => `${a[0]} can take one ${link("step")} from ${a[1]} to ${a[3]}, labelled ${a[2]}` },
  MTr: { full: "Cslib.LTS.MTr", gloss: "$\\mathit{lts}.\\mathrm{MTr}\\ s\\ \\mu s\\ t$: the system can run from $s$ to $t$ through the labels in the list $\\mu s$, in order.", arity: 4, claim: (a, _r, link) => `${a[0]} can ${link("run")} from ${a[1]} to ${a[3]} through the labels ${a[2].replace(/^the list /, "")}` },
  TrInv: { full: "Cslib.LTS.TrInv", gloss: "A property is a transition invariant when every single step from a state where it holds leads to a state where it holds.", arity: 2, claim: (a, _r, link) => `${a[1]} is an ${link("invariant")} of ${a[0]}: once it holds, it still holds after any step` },
  MTrInv: { full: "Cslib.LTS.MTrInv", gloss: "A property is a multi-step invariant when every run from a state where it holds ends in a state where it holds.", arity: 2, claim: (a, _r, link) => `${a[1]} is an ${link("invariant")} of ${a[0]} along whole runs: once it holds, it still holds after any sequence of steps` },
  CanReach: { full: "Cslib.LTS.CanReach", gloss: "Some run of the system goes from the first state to the second.", arity: 3, claim: (a, _r, link) => `${a[0]} can ${link("reach")} ${a[2]} from ${a[1]}` },
  IsTerminal: { full: "Cslib.LTS.IsTerminal", gloss: "A state is terminal when no step leaves it.", arity: 2, claim: (a, _r, link) => `${a[1]} is a ${link("terminal")} state of ${a[0]} (no step leaves it)` },
  traces: { full: "Cslib.LTS.traces", gloss: "All label lists of runs that start at the given state.", arity: 2, say: (a, _r, link) => `the ${link("traces")} of ${a[0]} from ${a[1]}` },
  dist: { full: "dist", gloss: "The distance between two points of a metric space.", arity: 2, say: (a, _r, link) => `the ${link("distance")} between ${a[0]} and ${a[1]}` },

  /* ---- Sets, finite sets, lists ---- */
  card: of("number of elements", "How many elements a finite set (or type) has.", "Finset.card"),
  "Finset.card": of("number of elements", "How many elements a finite set has.", "Finset.card"),
  "Nat.card": of("number of elements", "How many elements a type has ($0$ if infinite).", "Nat.card"),
  "Fintype.card": of("number of elements", "How many elements a finite type has.", "Fintype.card"),
  ncard: of("number of elements", "How many elements a set has ($0$ if infinite).", "Set.ncard"),
  encard: of("number of elements", "How many elements a set has, possibly $\\infty$.", "Set.encard"),
  range: {
    full: "Finset.range",
    gloss: "$\\mathrm{range}\\ n$ is the finite set $\\{0, 1, \\dots, n - 1\\}$; $\\mathrm{range}\\ f$ of a function is the set of its values.",
    say: (a, r, link) => (isCount(r[0]) ? `the ${link("numbers below")} ${a[0]}` : `the ${link("set of values")} of ${a[0]}`),
    member: (x, a, link, raw) => (isCount(raw?.[0]) ? `${x} is ${link("less than")} ${a[0]}` : `${x} is a ${link("value")} of ${a[0]}`),
  },
  Icc: { full: "Finset.Icc", gloss: "$[a, b]$: everything from $a$ to $b$, both included.", arity: 2, say: (a, _r, link) => `the ${link("values from")} ${a[0]} to ${a[1]}`, member: (x, a, link) => `${x} is ${link("between")} ${a[0]} and ${a[1]} (inclusive)` },
  Ico: { full: "Finset.Ico", gloss: "$[a, b)$: from $a$ (included) to $b$ (excluded).", arity: 2, say: (a, _r, link) => `the ${link("values from")} ${a[0]} up to but not including ${a[1]}`, member: (x, a, link) => `${x} is at least ${a[0]} and ${link("less than")} ${a[1]}` },
  Ioc: { full: "Finset.Ioc", gloss: "$(a, b]$: above $a$, up to $b$ included.", arity: 2, say: (a, _r, link) => `the ${link("values above")} ${a[0]} up to ${a[1]}`, member: (x, a, link) => `${x} is ${link("greater than")} ${a[0]} and at most ${a[1]}` },
  Ioo: { full: "Finset.Ioo", gloss: "$(a, b)$: strictly between $a$ and $b$.", arity: 2, say: (a, _r, link) => `the ${link("values strictly between")} ${a[0]} and ${a[1]}`, member: (x, a, link) => `${x} is ${link("strictly between")} ${a[0]} and ${a[1]}` },
  Ici: { full: "Set.Ici", gloss: "$[a, \\infty)$: everything at least $a$.", say: (a, _r, link) => `the ${link("values at least")} ${a[0]}`, member: (x, a) => `${x} is at least ${a[0]}` },
  Ioi: { full: "Set.Ioi", gloss: "$(a, \\infty)$: everything greater than $a$.", say: (a, _r, link) => `the ${link("values greater than")} ${a[0]}`, member: (x, a) => `${x} is greater than ${a[0]}` },
  Iic: { full: "Set.Iic", gloss: "$(-\\infty, b]$: everything at most $b$.", say: (a, _r, link) => `the ${link("values at most")} ${a[0]}`, member: (x, a) => `${x} is at most ${a[0]}` },
  Iio: { full: "Set.Iio", gloss: "$(-\\infty, b)$: everything less than $b$.", say: (a, _r, link) => `the ${link("values less than")} ${a[0]}`, member: (x, a) => `${x} is less than ${a[0]}` },
  image: { full: "Finset.image", gloss: "$s.\\mathrm{image}\\ f$ is $\\{f(x) : x \\in s\\}$.", arity: 2, recv: 1, say: (a, _r, link) => `the ${link("image")} of ${a[1]} under ${a[0]}` },
  filter: { full: "Finset.filter", gloss: "$s.\\mathrm{filter}\\ p$ keeps the elements of $s$ that satisfy $p$.", arity: 2, recv: 1, say: (a, _r, link) => `the elements of ${a[1]} that ${link("satisfy")} ${a[0]}` },
  powerset: of("set of all subsets", "The set of all subsets of $s$.", "Finset.powerset"),
  insert: { full: "Insert.insert", gloss: "$\\mathrm{insert}\\ a\\ s$ is $s \\cup \\{a\\}$.", arity: 2, say: (a, _r, link) => `${a[1]} with ${a[0]} ${link("added")}` },
  "Set.range": of("range", "$\\mathrm{range}\\ f$ is the set of all values $f(x)$.", "Set.range", { member: (x, a, link) => `${x} is a ${link("value")} of ${a[0]}` }),
  fst: { full: "Prod.fst", gloss: "The first component of a pair.", say: (a) => `the first component of ${a[0]}` },
  snd: { full: "Prod.snd", gloss: "The second component of a pair.", say: (a) => `the second component of ${a[0]}` },
  id: { fn: (link) => `the ${link("identity function")}`, full: "id", gloss: "The identity function: $x \\mapsto x$.", arity: 0, say: (_a, _r, link) => `the ${link("identity function")}` },
  length: of("length", "The number of entries in a list.", "List.length"),
  reverse: { full: "List.reverse", gloss: "A list in reverse order.", say: (a, _r, link) => `${a[0]} ${link("reversed")}` },
  "List.sum": of("sum of the entries", "The sum of the entries of a list.", "List.sum"),
  "List.prod": of("product of the entries", "The product of the entries of a list.", "List.prod"),
  "List.map": { full: "List.map", gloss: "$l.\\mathrm{map}\\ f$ applies $f$ to each entry of the list $l$.", arity: 2, recv: 1, say: (a, _r, link) => `${a[1]} with ${a[0]} ${link("applied to each entry")}` },
  count: { full: "List.count", gloss: "How many times an element occurs in a list.", arity: 2, say: (a, _r, link) => `the ${link("number of times")} ${a[0]} occurs in ${a[1]}` },
  replicate: { full: "List.replicate", gloss: "$\\mathrm{replicate}\\ n\\ a$ is the list of $n$ copies of $a$.", arity: 2, say: (a, _r, link) => `the list of ${a[0]} ${link("copies")} of ${a[1]}` },

  "C(": { full: "ContinuousMap", gloss: "$C(X, Y)$: the continuous maps from $X$ to $Y$.", arity: 2, say: (a, _r, link) => `the ${link("continuous maps")} from ${a[0]} to ${a[1]}` },
  "C₀(": { full: "ZeroAtInftyContinuousMap", gloss: "$C_0(X, Y)$: continuous maps that tend to zero at infinity.", arity: 2, say: (a, _r, link) => `the ${link("continuous maps vanishing at infinity")} from ${a[0]} to ${a[1]}` },
  "C_c(": { full: "CompactlySupportedContinuousMap", gloss: "$C_c(X, Y)$: continuous maps with compact support.", arity: 2, say: (a, _r, link) => `the ${link("compactly supported continuous maps")} from ${a[0]} to ${a[1]}` },
  "𝓘(": { full: "modelWithCornersSelf", gloss: "$\\mathcal{I}(\\Bbbk, E)$: the vector space $E$ as a model for manifolds, with no corners.", say: (a, _r, link) => `the ${link("trivial model")} on ${a[a.length - 1]}` },

  /* ---- Algebra ---- */
  orderOf: of("order", "The order of a group element: the least $n > 0$ with $g^n = 1$ (and $0$ if there is none).", "orderOf"),
  index: of("index", "The index of a subgroup: the number of its cosets.", "Subgroup.index"),
  zpowers: of("subgroup generated by", "The subgroup of all integer powers of $g$.", "Subgroup.zpowers", { say: (a, _r, link) => `the ${link("subgroup generated by")} ${a[0]}` }),
  // `closure s` is the topological closure in Mathlib's root namespace and the generated subgroup inside
  // `namespace Subgroup`: "the closure of s" is true of both, and the namespaced names say which.
  closure: { full: "closure", gloss: "The closure of a set: in a space, the set with its limit points; for a group or other structure, the smallest substructure containing it.", say: (a, _r, link) => `the ${link("closure")} of ${a[0]}` },
  ...Object.fromEntries(
    ["Subgroup", "AddSubgroup", "Submonoid", "AddSubmonoid", "Subring", "Subsemiring", "Subfield", "Subsemigroup", "AddSubsemigroup"].map((S) => [
      `${S}.closure`,
      { full: `${S}.closure`, gloss: `The smallest ${S.replace(/^Add/, "additive ").toLowerCase()} containing the set.`, say: (a: string[], _r: Node[], link: L) => `the ${link(`${S.replace(/^Add/, "").replace(/^Sub/, "sub").toLowerCase()} generated by`)} ${a[0]}` } as Entry,
    ]),
  ),
  // `span R s` (a submodule, over the ring R) or `Ideal.span s` (an ideal): told apart by the number of arguments.
  span: { full: "Submodule.span", max: 2, gloss: "The smallest submodule (or ideal) containing the set: all finite linear combinations of its elements.", say: (a, _r, link) => (a.length >= 2 ? `the ${link("span")} of ${a[1]} over ${a[0]}` : `the ${link("ideal generated by")} ${a[0]}`) },
  "Ideal.span": { full: "Ideal.span", gloss: "The smallest ideal containing the set.", say: (a, _r, link) => `the ${link("ideal generated by")} ${a[0]}` },
  ker: of("kernel", "The kernel of a homomorphism: everything it sends to zero (or one).", "MonoidHom.ker"),
  det: of("determinant", "The determinant of a square matrix.", "Matrix.det"),
  "Matrix.det": of("determinant", "The determinant of a square matrix.", "Matrix.det"),
  trace: of("trace", "The trace of a square matrix: the sum of its diagonal entries.", "Matrix.trace"),
  "Matrix.trace": of("trace", "The trace of a square matrix: the sum of its diagonal entries.", "Matrix.trace"),
  finrank: { full: "Module.finrank", gloss: "The dimension of a vector space (or rank of a free module), $0$ if infinite.", arity: 2, say: (a, _r, link) => `the ${link("dimension")} of ${a[1]} over ${a[0]}` },
  Adj: { full: "SimpleGraph.Adj", gloss: "$G.\\mathrm{Adj}\\ u\\ v$: there is an edge between $u$ and $v$ in the graph $G$.", arity: 3, claim: (a, _r, link) => `${a[1]} and ${a[2]} are ${link("adjacent")} in ${a[0]}` },
});

const SHORT = new Map<string, Entry>();
for (const [k, e] of Object.entries(VOCAB)) if (!k.includes(".")) SHORT.set(k, e);

/** The entry for a name as written: exact, then its last part (Polynomial.derivative → derivative). */
let namespaces: Set<string> | null = null;
/** Finset, Nat, Polynomial…: the namespaces the vocabulary has entries in, worked out once. */
const LIBRARY_NAMESPACES = (): Set<string> =>
  (namespaces ??= new Set(Object.keys(VOCAB).filter((k) => /^\p{Lu}[\w]*\./u.test(k)).map((k) => k.slice(0, k.indexOf(".")))));

export function vocabEntry(name: string): Entry | undefined {
  const n = name.replace(/^@/, "").replace(/^_root_\./, "");
  if (Object.prototype.hasOwnProperty.call(VOCAB, n)) return VOCAB[n];
  const last = n.replace(/^.*\./, "");
  // Only a namespace (Polynomial.derivative) is dropped; p.natDegree is a variable's field, read elsewhere.
  if (last !== n && /^\p{Lu}[\p{L}\p{N}_]+\./u.test(n) && SHORT.has(last)) {
    // Real.sqrt and Nat.sqrt differ: a namespaced name only borrows the short entry when no namespaced one exists.
    return SHORT.get(last);
  }
  // Lean 3 (mathlib before the port): finset.range, power_series.mk, nat.prime, polynomial.nat_degree.
  // Namespaces became UpperCamelCase; functions lowerCamelCase; properties UpperCamelCase.
  const lean3 = /^((?:[a-z][a-z0-9]*(?:_[a-z0-9]+)*\.)+)([a-z][\w']*)$/.exec(n);
  if (lean3 && lean3[1].split(".")[0].length >= 3) {
    const camel = (w: string) => w.replace(/_([a-z0-9])/g, (_m, c: string) => c.toUpperCase());
    const ns = lean3[1].split(".").filter(Boolean).map((w) => camel(w).replace(/^./, (c) => c.toUpperCase())).join(".");
    const fn = camel(lean3[2]);
    // Only under a namespace the library has: sub_vars.card is a variable's field, not SubVars.card.
    if (LIBRARY_NAMESPACES().has(ns.split(".")[0]))
      for (const cand of [`${ns}.${fn}`, `${ns}.${fn.replace(/^./, (c) => c.toUpperCase())}`]) {
        const hit = vocabEntry(cand);
        if (hit) return hit;
      }
  }
  return undefined;
}
