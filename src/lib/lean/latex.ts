/**
 * Lean → LaTeX by rules, with no AI: instant, free and repeatable.
 *
 * A small Pratt parser for the term syntax that statements use (binders, logic, relations,
 * arithmetic, sets, big operators, application, dot notation), and a printer with a table of
 * Mathlib names (Nat.Prime, Finset.range, Real.sqrt, Filter.Tendsto, …). Anything it does not
 * understand is printed as code, never guessed, and counted, so a page can say how sure it is.
 */

/* ---------------- Tokens ---------------- */

type Tok = { t: "id" | "num" | "op" | "open" | "close" | "str"; v: string };

const OPS = [
  "++", "←", "→", "↔", "↦", "=>", "<|", "|>", ":=", "∘", "≤", "≥", "≠", "<", ">", "=", "∣", "∈", "∉", "⊆", "⊂", "⊇", "⊃", "∩", "∪", "\\",
  "∧", "∨", "¬", "+", "-", "*", "/", "%", "^", "•", "×", "!", "↑", "⁻¹", "ᶜ", "''", "⁻¹'", ",", ":", "|", "‖", "⌊", "⌋", "⌈", "⌉",
  "∀", "∃!", "∃", "∑", "∏", "⋃", "⋂", "λ", "√", "·", "'", "≡", "∅", "⊤", "⊥", "∞", "⁺", "≃", "≅", "∑'", "#", "@", "..", ".",
].sort((a, b) => b.length - a.length);

const ID_START = /[\p{L}_]/u;
const ID_PART = /[\p{L}\p{N}_'!?₀-₉ₐ-ₜᵢ-ᵪ]/u;

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '"') {
      const j = src.indexOf('"', i + 1);
      out.push({ t: "str", v: src.slice(i, j < 0 ? src.length : j + 1) });
      i = j < 0 ? src.length : j + 1;
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j]) && !(src[j] === "." && !/[0-9]/.test(src[j + 1] ?? ""))) j++;
      out.push({ t: "num", v: src.slice(i, j) });
      i = j;
      continue;
    }
    if (c === "λ" && !ID_PART.test(src[i + 1] ?? "")) {
      out.push({ t: "op", v: "λ" });
      i++;
      continue;
    }
    if (ID_START.test(c) || c === "«") {
      let j = i;
      // Dotted names: Nat.Prime, s.card, h.2 (a number after a dot is a projection).
      while (j < src.length) {
        if (src[j] === "«") {
          const k = src.indexOf("»", j);
          j = k < 0 ? src.length : k + 1;
        } else if (ID_PART.test(src[j])) j++;
        else if (src[j] === "." && (ID_START.test(src[j + 1] ?? "") || /[0-9]/.test(src[j + 1] ?? ""))) j++;
        else break;
      }
      out.push({ t: "id", v: src.slice(i, j) });
      i = j;
      continue;
    }
    if ("([{⟨⦃".includes(c)) {
      out.push({ t: "open", v: c });
      i++;
      continue;
    }
    if (")]}⟩⦄".includes(c)) {
      out.push({ t: "close", v: c });
      i++;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (op) {
      out.push({ t: "op", v: op });
      i += op.length;
      continue;
    }
    out.push({ t: "op", v: c });
    i++;
  }
  return out;
}

/* ---------------- Syntax tree ---------------- */

type Node =
  | { k: "num"; v: string }
  | { k: "id"; v: string }
  | { k: "app"; f: Node; args: Node[] }
  | { k: "bin"; op: string; l: Node; r: Node }
  | { k: "un"; op: string; e: Node }
  | { k: "post"; op: string; e: Node }
  | { k: "bind"; q: string; vars: string[]; ty?: Node; bound?: { op: string; e: Node }; body: Node }
  | { k: "big"; op: string; v: string; dom?: { op: string; e: Node }; ty?: Node; body: Node }
  | { k: "setb"; v: string; ty?: Node; body: Node }
  | { k: "setl"; items: Node[] }
  | { k: "tuple"; items: Node[] }
  | { k: "wrap"; l: string; r: string; e: Node }
  | { k: "cast"; e: Node; ty: Node }
  | { k: "raw"; v: string };

class Parser {
  i = 0;
  unknown = 0;
  toks: Tok[];
  constructor(toks: Tok[]) {
    this.toks = toks;
  }
  peek(o = 0) {
    return this.toks[this.i + o];
  }
  next() {
    return this.toks[this.i++];
  }
  isOp(v: string, o = 0) {
    const t = this.peek(o);
    return !!t && (t.t === "op" || t.t === "open" || t.t === "close") && t.v === v;
  }
  eat(v: string) {
    if (this.isOp(v)) {
      this.i++;
      return true;
    }
    return false;
  }
  done() {
    return this.i >= this.toks.length;
  }

  // Binding powers, low to high.
  static INFIX: Record<string, [number, "l" | "r"]> = {
    "↔": [5, "l"], "→": [10, "r"], "∨": [20, "r"], "∧": [30, "r"],
    "=": [50, "l"], "≠": [50, "l"], "<": [50, "l"], ">": [50, "l"], "≤": [50, "l"], "≥": [50, "l"], "∣": [50, "l"],
    "∈": [50, "l"], "∉": [50, "l"], "⊆": [50, "l"], "⊂": [50, "l"], "⊇": [50, "l"], "≡": [50, "l"], "≃": [50, "l"],
    "∪": [65, "l"], "∩": [70, "l"], "\\": [70, "l"], "+": [65, "l"], "-": [65, "l"], "×": [72, "r"],
    "*": [70, "l"], "/": [70, "l"], "%": [70, "l"], "•": [73, "r"], "∘": [90, "r"], "^": [75, "r"], "''": [80, "l"], "⁻¹'": [80, "l"],
    "<|": [3, "r"], "|>": [3, "l"], "++": [65, "l"],
  };

  expr(minBp = 0): Node {
    let lhs = this.prefix();
    for (;;) {
      const t = this.peek();
      if (!t) break;
      if (t.t === "op" && (t.v === "!" || t.v === "⁻¹" || t.v === "ᶜ" || t.v === "⁺")) {
        this.i++;
        lhs = { k: "post", op: t.v, e: lhs };
        continue;
      }
      if (t.t === "op" && t.v === "." && this.peek(1)?.t === "id") {
        // (expr).field
        this.i++;
        const f = this.next().v;
        lhs = { k: "app", f: { k: "id", v: `.${f}` }, args: [lhs] };
        continue;
      }
      const inf = t.t === "op" ? Parser.INFIX[t.v] : undefined;
      if (inf) {
        const [bp, assoc] = inf;
        if (bp < minBp) break;
        this.i++;
        const rhs = this.expr(assoc === "r" ? bp : bp + 1);
        lhs = { k: "bin", op: t.v, l: lhs, r: rhs };
        continue;
      }
      // Application by juxtaposition: f x y
      if (this.startsAtom() && minBp <= 100) {
        const args: Node[] = [];
        while (this.startsAtom()) args.push(this.atom());
        lhs = lhs.k === "app" ? { ...lhs, args: [...lhs.args, ...args] } : { k: "app", f: lhs, args };
        continue;
      }
      break;
    }
    return lhs;
  }

  startsAtom(): boolean {
    const t = this.peek();
    if (!t) return false;
    if (t.t === "id" || t.t === "num" || t.t === "str") return !["fun", "by", "then", "else", "with", "at", "in"].includes(t.v);
    if (t.t === "open") return true;
    if (t.t === "op") return ["↑", "√", "∅", "⊤", "⊥", "∞", "·", "‖", "⌊", "⌈", "#"].includes(t.v) || (t.v === "|" && false);
    return false;
  }

  prefix(): Node {
    const t = this.peek();
    if (!t) return { k: "raw", v: "" };
    if (t.t === "op") {
      if (t.v === "¬") {
        this.i++;
        return { k: "un", op: "¬", e: this.expr(40) };
      }
      if (t.v === "-") {
        this.i++;
        return { k: "un", op: "-", e: this.expr(75) };
      }
      if (t.v === "∀" || t.v === "∃" || t.v === "∃!") return this.binder();
      if (t.v === "λ") {
        this.i++;
        return this.lambda();
      }
      if (["∑", "∏", "⋃", "⋂", "∑'"].includes(t.v)) return this.bigop();
      if (t.v === "|") {
        this.i++;
        const e = this.expr(0);
        this.eat("|");
        return { k: "wrap", l: "\\left|", r: "\\right|", e };
      }
    }
    if (t.t === "id" && t.v === "fun") {
      this.i++;
      return this.lambda();
    }
    return this.atom();
  }

  atom(): Node {
    const t = this.next();
    if (!t) return { k: "raw", v: "" };
    if (t.t === "num") return { k: "num", v: t.v };
    if (t.t === "str") return { k: "raw", v: t.v };
    if (t.t === "id") return { k: "id", v: t.v };
    if (t.t === "op") {
      if (t.v === "↑") return { k: "un", op: "↑", e: this.atom() };
      if (t.v === "√") return { k: "app", f: { k: "id", v: "Real.sqrt" }, args: [this.atom()] };
      if (t.v === "#") return { k: "app", f: { k: "id", v: "Finset.card" }, args: [this.atom()] };
      if (t.v === "‖") {
        const e = this.expr(0);
        this.eat("‖");
        return { k: "wrap", l: "\\lVert", r: "\\rVert", e };
      }
      if (t.v === "⌊") {
        const e = this.expr(0);
        this.eat("⌋");
        return { k: "wrap", l: "\\lfloor", r: "\\rfloor", e };
      }
      if (t.v === "⌈") {
        const e = this.expr(0);
        this.eat("⌉");
        return { k: "wrap", l: "\\lceil", r: "\\rceil", e };
      }
      if (["∅", "⊤", "⊥", "∞", "·"].includes(t.v)) return { k: "id", v: t.v };
    }
    if (t.t === "open") return this.group(t.v);
    this.unknown++;
    return { k: "raw", v: t.v };
  }

  group(open: string): Node {
    const close = { "(": ")", "[": "]", "{": "}", "⟨": "⟩", "⦃": "⦄" }[open] ?? ")";
    if (open === "{") {
      // {x | P}, {x : T | P}, {a, b, c}
      const save = this.i;
      if (this.peek()?.t === "id" && (this.isOp("|", 1) || this.isOp(":", 1))) {
        const v = this.next().v;
        let ty: Node | undefined;
        if (this.eat(":")) ty = this.expr(4);
        if (this.eat("|")) {
          const body = this.expr(0);
          this.eat("}");
          return { k: "setb", v, ty, body };
        }
        this.i = save;
      }
    }
    const items: Node[] = [];
    if (!this.eat(close)) {
      for (;;) {
        const e = this.expr(0);
        if (this.eat(":")) {
          const ty = this.expr(0);
          items.push({ k: "cast", e, ty });
        } else items.push(e);
        if (this.eat(",")) continue;
        if (!this.eat(close)) {
          // Skip to the matching close; count what we could not read.
          this.unknown++;
          let depth = 0;
          while (!this.done()) {
            const t = this.next();
            if (t.t === "open") depth++;
            if (t.t === "close") {
              if (depth === 0) break;
              depth--;
            }
          }
        }
        break;
      }
    }
    if (open === "{" ) return { k: "setl", items };
    if (open === "⟨" || (items.length > 1 && open === "(")) return { k: "tuple", items };
    if (open === "[") return { k: "setl", items }; // a list, shown like a set of entries
    return items.length === 1 ? items[0] : { k: "tuple", items };
  }

  /** ∀ x y : T, body · ∀ x ∈ s, body · ∀ x > 0, body · ∃ x, body · binders in parentheses */
  binder(): Node {
    const q = this.next().v;
    const vars: string[] = [];
    let ty: Node | undefined;
    let bound: { op: string; e: Node } | undefined;
    const groups: { vars: string[]; ty?: Node }[] = [];
    while (!this.done() && !this.isOp(",")) {
      const t = this.peek();
      if (t.t === "id") {
        vars.push(this.next().v);
        continue;
      }
      if (t.t === "open" && (t.v === "(" || t.v === "{" || t.v === "⦃" || t.v === "[")) {
        // (x y : T)
        this.i++;
        const gv: string[] = [];
        while (this.peek()?.t === "id") gv.push(this.next().v);
        let gt: Node | undefined;
        if (this.eat(":")) gt = this.expr(0);
        this.eat({ "(": ")", "{": "}", "⦃": "⦄", "[": "]" }[t.v] ?? ")");
        groups.push({ vars: gv, ty: gt });
        continue;
      }
      if (this.isOp(":")) {
        this.i++;
        ty = this.expr(4);
        continue;
      }
      if (t.t === "op" && ["∈", "∉", "<", ">", "≤", "≥", "≠", "⊆"].includes(t.v)) {
        this.i++;
        bound = { op: t.v, e: this.expr(55) };
        continue;
      }
      if (t.t === "op" && t.v === "_") {
        this.i++;
        vars.push("_");
        continue;
      }
      this.unknown++;
      this.i++;
    }
    this.eat(",");
    const body = this.expr(0);
    if (groups.length) {
      // Nest: ∀ (a : A) (b : B), P  →  one binder per group, all with the same quantifier.
      let inner = body;
      for (const g of [...groups].reverse()) inner = { k: "bind", q, vars: g.vars, ty: g.ty, body: inner };
      return vars.length ? { k: "bind", q, vars, ty, bound, body: inner } : inner;
    }
    return { k: "bind", q, vars, ty, bound, body };
  }

  lambda(): Node {
    const vars: string[] = [];
    let ty: Node | undefined;
    while (!this.done() && !this.isOp("=>") && !this.isOp("↦")) {
      const t = this.next();
      if (t.t === "id") vars.push(t.v);
      else if (t.t === "op" && t.v === ":") ty = this.expr(4);
      else if (t.t === "open") {
        while (this.peek()?.t === "id") vars.push(this.next().v);
        if (this.eat(":")) ty = this.expr(0);
        this.eat(")");
      }
    }
    if (!this.eat("=>")) this.eat("↦");
    return { k: "bind", q: "λ", vars, ty, body: this.expr(0) };
  }

  /** ∑ i ∈ s, f i · ∑ i in s, f i · ∑ i : Fin n, f i · ∑ i, f i */
  bigop(): Node {
    const op = this.next().v;
    let v = "";
    let dom: { op: string; e: Node } | undefined;
    let ty: Node | undefined;
    if (this.peek()?.t === "id") v = this.next().v;
    else if (this.eat("(")) {
      if (this.peek()?.t === "id") v = this.next().v;
      if (this.eat(":")) ty = this.expr(0);
      this.eat(")");
    }
    if (this.isOp("∈") || (this.peek()?.t === "id" && this.peek()?.v === "in")) {
      this.i++;
      dom = { op: "∈", e: this.expr(55) };
    } else if (this.eat(":")) ty = this.expr(4);
    else if (this.peek()?.t === "op" && ["<", "≤"].includes(this.peek()!.v)) {
      const o = this.next().v;
      dom = { op: o, e: this.expr(55) };
    }
    this.eat(",");
    return { k: "big", op, v, dom, ty, body: this.expr(66) };
  }
}

/* ---------------- Printing ---------------- */

const TYPES: Record<string, string> = {
  ℕ: "\\mathbb{N}", ℤ: "\\mathbb{Z}", ℚ: "\\mathbb{Q}", ℝ: "\\mathbb{R}", ℂ: "\\mathbb{C}",
  Nat: "\\mathbb{N}", Int: "\\mathbb{Z}", Rat: "\\mathbb{Q}", Real: "\\mathbb{R}", Complex: "\\mathbb{C}",
  "ℝ≥0": "\\mathbb{R}_{\\ge 0}", NNReal: "\\mathbb{R}_{\\ge 0}", ENNReal: "[0,\\infty]", "ℝ≥0∞": "[0,\\infty]", Prop: "\\mathrm{Prop}", Bool: "\\mathrm{Bool}",
};

const GREEK: Record<string, string> = {
  α: "\\alpha", β: "\\beta", γ: "\\gamma", δ: "\\delta", ε: "\\varepsilon", ζ: "\\zeta", η: "\\eta", θ: "\\theta", ι: "\\iota", κ: "\\kappa",
  μ: "\\mu", ν: "\\nu", ξ: "\\xi", π: "\\pi", ρ: "\\rho", σ: "\\sigma", τ: "\\tau", φ: "\\varphi", χ: "\\chi", ψ: "\\psi", ω: "\\omega",
  Γ: "\\Gamma", Δ: "\\Delta", Θ: "\\Theta", Λ: "\\Lambda", Ξ: "\\Xi", Π: "\\Pi", Σ: "\\Sigma", Φ: "\\Phi", Ψ: "\\Psi", Ω: "\\Omega", ℙ: "\\mathbb{P}", "𝓝": "\\mathcal{N}",
};

const SUB: Record<string, string> = { "₊": "+", "₋": "-", "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4", "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9", ₐ: "a", ₑ: "e", ᵢ: "i", ⱼ: "j", ₖ: "k", ₙ: "n", ₘ: "m" };

const REL: Record<string, string> = {
  "=": "=", "≠": "\\neq", "<": "<", ">": ">", "≤": "\\le", "≥": "\\ge", "∣": "\\mid", "∈": "\\in", "∉": "\\notin", "⊆": "\\subseteq",
  "⊂": "\\subsetneq", "⊇": "\\supseteq", "↔": "\\iff", "∧": "\\land", "∨": "\\lor", "∪": "\\cup", "∩": "\\cap", "\\": "\\setminus",
  "+": "+", "++": "\\mathbin{+\\!\\!+}", "-": "-", "*": "\\cdot", "×": "\\times", "∘": "\\circ", "•": "\\cdot", "%": "\\bmod", "≡": "\\equiv", "≃": "\\simeq",
};

/** Predicates read as words: `Nat.Prime p` → “p is prime”. */
const PRED: Record<string, string> = {
  "Nat.Prime": "prime", Prime: "prime", Even: "even", Odd: "odd", Squarefree: "squarefree", Irreducible: "irreducible",
  "Function.Injective": "injective", Injective: "injective", "Function.Surjective": "surjective", Surjective: "surjective",
  "Function.Bijective": "bijective", Bijective: "bijective", Monotone: "monotone", Antitone: "antitone", StrictMono: "strictly increasing",
  StrictAnti: "strictly decreasing", Continuous: "continuous", "Set.Infinite": "infinite", "Set.Finite": "finite", "Set.Nonempty": "nonempty",
  "Finset.Nonempty": "nonempty", IsOpen: "open", IsClosed: "closed", IsCompact: "compact", IsConnected: "connected", Bounded: "bounded",
  Measurable: "measurable", Integrable: "integrable", Summable: "summable", IsUnit: "a unit", IsSquare: "a square", Nonempty: "nonempty",
  Infinite: "infinite", Finite: "finite", Countable: "countable", Irrational: "irrational", Differentiable: "differentiable",
  IsCoprime: "coprime", "Nat.Coprime": "coprime", Coprime: "coprime", Periodic: "periodic", "Function.Periodic": "periodic",
  BddAbove: "bounded above", BddBelow: "bounded below", Subsingleton: "a set with at most one element",
  "Set.Subsingleton": "a set with at most one element", AEMeasurable: "almost everywhere measurable", Bornology: "bounded",
  IsDense: "dense", Dense: "dense", IsGreatest: "the greatest element of", IsLeast: "the least element of", IsMax: "maximal", IsMin: "minimal",
  Convex: "convex", ConvexOn: "convex", ConcaveOn: "concave", UniformContinuous: "uniformly continuous", Pairwise: "pairwise",
  IsCauSeq: "a Cauchy sequence", CauchySeq: "a Cauchy sequence", IsPrimePow: "a prime power", "Nat.Perfect": "perfect", IsCyclic: "cyclic",
  IsSimpleGroup: "simple", "Function.Involutive": "an involution", Involutive: "an involution", StrictMonoOn: "strictly increasing",
  MonotoneOn: "monotone", AntitoneOn: "antitone", ContinuousOn: "continuous on", DifferentiableOn: "differentiable on", IsField: "a field",
};

/** Functions with standard notation. */
const FN: Record<string, (a: string[]) => string> = {
  "Real.sqrt": (a) => `\\sqrt{${a[0]}}`, "Real.exp": (a) => `e^{${a[0]}}`, "Complex.exp": (a) => `e^{${a[0]}}`, "Real.log": (a) => `\\log ${p(a[0])}`,
  "Real.sin": (a) => `\\sin ${p(a[0])}`, "Real.cos": (a) => `\\cos ${p(a[0])}`, "Real.tan": (a) => `\\tan ${p(a[0])}`, "Real.arctan": (a) => `\\arctan ${p(a[0])}`,
  "Nat.gcd": (a) => `\\gcd(${a.join(", ")})`, gcd: (a) => `\\gcd(${a.join(", ")})`, "Nat.lcm": (a) => `\\operatorname{lcm}(${a.join(", ")})`,
  "Int.gcd": (a) => `\\gcd(${a.join(", ")})`, "Finset.card": (a) => `|${a[0]}|`, "Fintype.card": (a) => `|${a[0]}|`, "Nat.card": (a) => `|${a[0]}|`,
  "Set.ncard": (a) => `|${a[0]}|`, card: (a) => `|${a[0]}|`, ncard: (a) => `|${a[0]}|`, natAbs: (a) => `|${a[0]}|`,
  factorial: (a) => `${p(a[0])}!`, sqrt: (a) => `\\sqrt{${a[0]}}`, succ: (a) => `${a[0]} + 1`, toReal: (a) => a[0], toNat: (a) => a[0],
  "Finset.range": (a) => {
    const m = /^(.*) \+ 1$/.exec(a[0]);
    return m ? `\\{0, \\dots, ${m[1]}\\}` : `\\{0, \\dots, ${a[0]} - 1\\}`;
  }, "Finset.Icc": (a) => `\\{${a[0]}, \\dots, ${a[1]}\\}`,
  "Finset.Ico": (a) => `\\{${a[0]}, \\dots, ${a[1]} - 1\\}`, "Set.Icc": (a) => `[${a[0]}, ${a[1]}]`, "Set.Ico": (a) => `[${a[0]}, ${a[1]})`,
  "Set.Ioc": (a) => `(${a[0]}, ${a[1]}]`, "Set.Ioo": (a) => `(${a[0]}, ${a[1]})`, "Set.Ici": (a) => `[${a[0]}, \\infty)`, "Set.Ioi": (a) => `(${a[0]}, \\infty)`,
  "Set.univ": () => `\\text{everything}`, "Nat.succ": (a) => `${a[0]} + 1`, "Nat.factorial": (a) => `${p(a[0])}!`, max: (a) => `\\max(${a.join(", ")})`,
  min: (a) => `\\min(${a.join(", ")})`, abs: (a) => `|${a[0]}|`, "Int.natAbs": (a) => `|${a[0]}|`, "Int.toNat": (a) => `${a[0]}`,
  deriv: (a) => (a.length > 1 ? `${p(a[0])}'(${a[1]})` : `${p(a[0])}'`), "Matrix.det": (a) => `\\det ${p(a[0])}`, dist: (a) => `d(${a.join(", ")})`,
  norm: (a) => `\\lVert ${a[0]} \\rVert`, "Polynomial.eval": (a) => `${p(a[1])}(${a[0]})`, "Polynomial.degree": (a) => `\\deg ${p(a[0])}`,
  "Polynomial.natDegree": (a) => `\\deg ${p(a[0])}`, "Nat.choose": (a) => `\\binom{${a[0]}}{${a[1]}}`, "Real.pi": () => "\\pi", "Real.rpow": (a) => `${p(a[0])}^{${a[1]}}`,
  Fin: (a) => (/^\d+$/.test(a[0]) && Number(a[0]) <= 6 ? `\\{${[...Array(Number(a[0])).keys()].join(", ")}\\}` : `\\{0, \\dots, ${a[0]} - 1\\}`), "Nat.totient": (a) => `\\varphi(${a[0]})`, "Nat.divisors": (a) => `\\{d : d \\mid ${a[0]}\\}`,
  "Set.range": (a) => `\\operatorname{range} ${p(a[0])}`, "Finset.sum": (a) => `\\sum_{${a[0]}} ${a[1] ?? ""}`, "Real.cosh": (a) => `\\cosh ${p(a[0])}`,
  ZMod: (a) => `\\mathbb{Z}/${a[0]}\\mathbb{Z}`, Set: (a) => `\\text{subsets of } ${a[0]}`, Finset: (a) => `\\text{finite subsets of } ${a[0]}`,
  List: (a) => `\\text{lists in } ${a[0]}`, Polynomial: (a) => `${a[0]}[X]`,
  Submodule: (a) => (a.length > 1 ? `\\text{submodules of } ${a[1]} \\text{ over } ${a[0]}` : `\\text{submodules over } ${a[0]}`),
  // `(μ : Measure Ω).real s`: the measure of a set, as a real number.
  real: (a) => (a.length === 2 ? `${a[0].replace(/^\\mathrm\{(.*)\}$/, "$1")}(${a[1]})` : `\\operatorname{real}(${a.join(", ")})`),
  "Nat.minFac": (a) => `\\operatorname{minFac}(${a[0]})`, minFac: (a) => `\\operatorname{minFac}(${a[0]})`,
  IsUniform: (a) => (a.length > 1 ? `${a[1]} \\text{ is uniform on } ${a[0]}` : `\\text{uniform on } ${a[0]}`),
  IndepFun: (a) => (a.length > 1 ? `${a[0]} \\text{ and } ${a[1]} \\text{ are independent}` : `${a[0]} \\text{ independent}`),
  // Structures over a type, read as their elements: `Subgroup G` → "subgroups of G".
  Option: (a) => `${p(a[0])} \\cup \\{\\text{none}\\}`, Multiset: (a) => `\\text{finite multisets of } ${a[0]}`,
  Subgroup: (a) => `\\text{subgroups of } ${a[0]}`, AddSubgroup: (a) => `\\text{additive subgroups of } ${a[0]}`,
  Ideal: (a) => `\\text{ideals of } ${a[0]}`, Subring: (a) => `\\text{subrings of } ${a[0]}`, Subfield: (a) => `\\text{subfields of } ${a[0]}`,
  Matrix: (a) => (a.length === 3 ? `${a[2]}^{${a[0]} \\times ${a[1]}}` : `\\text{matrices}`), Equiv: (a) => `${a[0]} \\simeq ${a[1]}`,
  "Function.update": (a) => `${p(a[0])}[${a[1]} \\mapsto ${a[2]}]`, "Function.const": (a) => `\\text{the constant } ${a[a.length - 1]}`,
  "Sum.elim": (a) => `[${a[0]}, ${a[1]}]`, "Sum.inl": (a) => `\\iota_1(${a[0]})`, "Sum.inr": (a) => `\\iota_2(${a[0]})`,
  "Prod.fst": (a) => `${p(a[0])}_1`, "Prod.snd": (a) => `${p(a[0])}_2`, fst: (a) => `${p(a[0])}_1`, snd: (a) => `${p(a[0])}_2`,
  "Finset.filter": (a) => `\\{x \\in ${a[1]} \\mid ${a[0]}(x)\\}`, "Finset.image": (a) => `${p(a[0])}(${a[1]})`, "Set.image": (a) => `${p(a[0])}(${a[1]})`,
  "Finset.Ioc": (a) => `\\{${a[0]} + 1, \\dots, ${a[1]}\\}`, "Finset.Ioo": (a) => `\\{${a[0]} + 1, \\dots, ${a[1]} - 1\\}`,
  "Int.floor": (a) => `\\lfloor ${a[0]} \\rfloor`, "Int.ceil": (a) => `\\lceil ${a[0]} \\rceil`, "Int.fract": (a) => `\\{${a[0]}\\}`,
  "Nat.sqrt": (a) => `\\lfloor \\sqrt{${a[0]}} \\rfloor`, "Real.logb": (a) => `\\log_{${a[0]}} ${p(a[1])}`, exp: (a) => `e^{${a[0]}}`,
  "Complex.abs": (a) => `|${a[0]}|`, "Complex.re": (a) => `\\operatorname{Re} ${p(a[0])}`, "Complex.im": (a) => `\\operatorname{Im} ${p(a[0])}`,
  "Polynomial.roots": (a) => `\\text{roots of } ${a[0]}`, "Polynomial.X": () => `X`, "Polynomial.C": (a) => a[0],
  "Nat.digits": (a) => `\\text{digits of } ${a[1]} \\text{ in base } ${a[0]}`, "List.sum": (a) => `\\sum ${a[0]}`, "List.length": (a) => `|${a[0]}|`,
  "Nat.primeFactors": (a) => `\\text{prime factors of } ${a[0]}`, "Nat.factorization": (a) => `\\text{factorization of } ${a[0]}`,
  "padicValNat": (a) => `v_{${a[0]}}(${a[1]})`, "Nat.log": (a) => `\\lfloor \\log_{${a[0]}} ${a[1]} \\rfloor`,
};

/** Parenthesize a printed expression if it is not a single symbol. */
function p(s: string): string {
  return /^[\w\\{}^'.]+$/.test(s) && !/[+\-=<>]/.test(s) ? s : `(${s})`;
}

function ident(v: string): string {
  if (TYPES[v]) return TYPES[v];
  const base = v.replace(/^.*\./, ""); // drop namespaces in display
  let out = "";
  let sub = "";
  for (const ch of base) {
    if (SUB[ch]) sub += SUB[ch];
    else if (GREEK[ch]) out += GREEK[ch] + " ";
    else out += ch;
  }
  out = out.trim();
  if (out === "π") out = "\\pi";
  if (/^[A-Za-z]$/.test(out) || /^\\[a-zA-Z]+$/.test(out)) return sub ? `${out}_{${sub}}` : out;
  if (/^[A-Za-z]'+$/.test(out)) return sub ? `${out}_{${sub}}` : out;
  const esc = out.replace(/_/g, "\\_").replace(/'/g, "'");
  return `\\mathrm{${esc}}${sub ? `_{${sub}}` : ""}`;
}

interface Ctx {
  unknown: number;
  /** Names and symbols the rules had no translation for: candidates for new rules. */
  misses: Set<string>;
}

function print(n: Node, c: Ctx, prec = 0): string {
  switch (n.k) {
    case "num":
      return n.v;
    case "raw":
      c.unknown++;
      if (n.v) c.misses.add(n.v.slice(0, 40));
      return n.v ? `\\texttt{${n.v.replace(/[\\{}$&#%_^~]/g, (m) => `\\${m === "\\" ? "backslash " : m}`)}}` : "";
    case "id":
      if (n.v === "∅") return "\\emptyset";
      if (n.v === "∞") return "\\infty";
      if (n.v === "⊤") return "\\top";
      if (n.v === "⊥") return "\\bot";
      if (n.v === "·") return "\\cdot";
      if (n.v === "True") return "\\text{true}";
      if (n.v === "False") return "\\text{false}";
      if (n.v === "Set.univ") return "\\text{everything}";
      if (n.v === "Real.pi" || n.v === "π") return "\\pi";
      if (n.v === "Filter.atTop" || n.v === "atTop") return "\\infty";
      if (n.v === "Complex.I") return "i";
      {
        const r = splitReceiver(n.v);
        if (r) return printApp({ k: "app", f: { k: "id", v: `.${r.field}` }, args: [{ k: "id", v: r.recv }] }, c, prec);
      }
      return ident(n.v);
    case "un":
      if (n.op === "↑") return print(n.e, c, prec); // casts are invisible on paper
      if (n.op === "¬") return `\\neg ${print(n.e, c, 90)}`;
      return `-${print(n.e, c, 90)}`;
    case "post":
      if (n.op === "!") return `${print(n.e, c, 95)}!`;
      if (n.op === "⁻¹") return `${print(n.e, c, 95)}^{-1}`;
      if (n.op === "ᶜ") return `${print(n.e, c, 95)}^{c}`;
      return `${print(n.e, c, 95)}^{+}`;
    case "cast":
      return print(n.e, c, prec); // (x : ℝ) is x, seen as a real number
    case "wrap":
      return `${n.l} ${print(n.e, c)} ${n.r}`;
    case "tuple":
      return `(${n.items.map((x) => print(x, c)).join(", ")})`;
    case "setl":
      return `\\{${n.items.map((x) => print(x, c)).join(", ")}\\}`;
    case "setb":
      return `\\{ ${ident(n.v)}${n.ty ? ` \\in ${print(n.ty, c)}` : ""} \\mid ${print(n.body, c)} \\}`;
    case "big": {
      const sym = { "∑": "\\sum", "∏": "\\prod", "⋃": "\\bigcup", "⋂": "\\bigcap", "∑'": "\\sum" }[n.op] ?? "\\sum";
      const v = ident(n.v || "i");
      const lim = n.dom
        ? n.dom.op === "∈" ? `_{${v} \\in ${print(n.dom.e, c)}}` : `_{${v} ${REL[n.dom.op] ?? n.dom.op} ${print(n.dom.e, c)}}`
        : n.ty ? `_{${v} \\in ${print(n.ty, c)}}` : n.op === "∑'" ? `_{${v}=0}^{\\infty}` : `_{${v}}`;
      const out = `${sym}${lim} ${print(n.body, c, 66)}`;
      return prec > 65 ? `\\left(${out}\\right)` : out;
    }
    case "bind": {
      if (n.q === "λ") return `${n.vars.map(ident).join(", ")} \\mapsto ${print(n.body, c)}`;
      const sym = n.q === "∀" ? "\\forall" : n.q === "∃!" ? "\\exists!" : "\\exists";
      const vs = n.vars.filter((v) => v !== "_").map(ident).join(", ");
      const fnType = n.ty?.k === "bin" && n.ty.op === "→";
      const dom = n.bound
        ? ` ${REL[n.bound.op] ?? n.bound.op} ${print(n.bound.e, c)}`
        : n.ty
          ? fnType
            ? ` : ${print(n.ty, c).replace(/\\implies/g, "\\to")}`
            : ` \\in ${print(n.ty, c)}`
          : "";
      const out = `${sym} ${vs}${dom},\\ ${print(n.body, c)}`;
      return prec > 0 ? `\\left(${out}\\right)` : out;
    }
    case "bin": {
      const bp = Parser.INFIX[n.op]?.[0] ?? 50;
      let out: string;
      if (n.op === "→") out = `${print(n.l, c, bp + 1)} \\implies ${print(n.r, c, bp)}`;
      else if (n.op === "^") out = `${print(n.l, c, 96)}^{${print(n.r, c)}}`;
      else if (n.op === "/") out = `\\frac{${print(n.l, c)}}{${print(n.r, c)}}`;
      else if (n.op === "''") out = `${print(n.l, c, 95)}(${print(n.r, c)})`;
      else if (n.op === "⁻¹'") out = `${print(n.l, c, 95)}^{-1}(${print(n.r, c)})`;
      else if (n.op === "*" && juxtaposable(n.l, n.r)) out = `${print(n.l, c, bp)}${n.r.k === "id" && n.l.k !== "num" ? "\\," : ""}${print(n.r, c, bp + 1)}`
      else if (n.op === "<|") out = print({ k: "app", f: n.l, args: [n.r] }, c, prec);
      else if (n.op === "|>") out = print({ k: "app", f: n.r, args: [n.l] }, c, prec);
      else out = `${print(n.l, c, bp)} ${REL[n.op] ?? n.op} ${print(n.r, c, bp + 1)}`;
      // A fraction or a power raised to a power needs brackets: (a/b)², (aᵇ)ᶜ.
      return prec > bp && ((n.op !== "/" && n.op !== "^") || prec >= 96) ? `\\left(${out}\\right)` : out;
    }
    case "app":
      return printApp(n, c, prec);
  }
}

/** `p.Prime`, `A.card`, `hx.1`: a variable followed by a field. Namespaces (Nat, Real, Set…) are capitalised words. */
function splitReceiver(name: string): { recv: string; field: string } | null {
  const dot = name.indexOf(".");
  if (dot <= 0) return null;
  const first = name.slice(0, dot);
  const receiverLike = /^[\p{L}][₀-₉'ᵢ-ᵪ]*$/u.test(first) || /^[a-z]/.test(first);
  if (!receiverLike) return null;
  return { recv: first, field: name.slice(dot + 1) };
}

/** 2x, K|A|, n(n+1), πi: write a product without a dot when the factors are simple. */
function juxtaposable(l: Node, r: Node): boolean {
  const simpleL = l.k === "num" || l.k === "id" || l.k === "wrap" || (l.k === "app" && l.f.k === "id");
  const simpleR = r.k === "id" || r.k === "wrap" || (r.k === "bin" && r.op === "+") || (r.k === "app" && r.f.k === "id") || (r.k === "bin" && r.op === "^");
  return simpleL && simpleR;
}

function headName(f: Node): string | null {
  return f.k === "id" ? f.v : null;
}

function printApp(n: Extract<Node, { k: "app" }>, c: Ctx, prec: number): string {
  let name = headName(n.f);
  let args = n.args;
  // Dot notation: s.card, p.Prime, (expr).foo, x.1
  if (name && name.startsWith(".")) {
    name = name.slice(1);
  } else if (name && !FN[name] && !PRED[name]) {
    const r = splitReceiver(name);
    if (r) {
      name = r.field;
      args = [{ k: "id", v: r.recv }, ...args];
    }
  }
  if (name && /^\d+$/.test(name)) return `${print(args[0], c, 95)}_{${name}}`;

  if (name) {
    // Tendsto f atTop (𝓝 l): lim f = l
    if (/(^|\.)Tendsto$/.test(name) && args.length >= 3) {
      const lam = args[0].k === "bind" && args[0].q === "λ" && args[0].vars.length === 1 ? args[0] : null;
      const f = lam ? print(lam.body, c, 66) : `${print(args[0], c, 96)}(n)`;
      const lim = args[2].k === "app" && /(^|\.)(nhds|𝓝)$/.test(headName(args[2].f) ?? "") ? print(args[2].args[0], c) : print(args[2], c);
      const v = lam ? ident(lam.vars[0]) : "n";
      const at = args[1].k === "id" && /atTop$/.test(args[1].v) ? `${v} \\to \\infty` : print(args[1], c);
      return `\\lim_{${at}} ${f} = ${lim}`;
    }
    const short = name.replace(/^.*\./, "");
    const pred = PRED[name] ?? PRED[short];
    if (pred && args.length >= 1) {
      const subject = args.length === 1 ? print(args[0], c, 96) : args.map((a) => print(a, c, 96)).join(", ");
      const out = `${subject} \\text{ is ${pred}}`;
      return prec > 50 ? `(${out})` : out;
    }
    if (pred && args.length === 0) return `\\text{${pred}}`;
    const fn = FN[name] ?? FN[short];
    if (fn) return fn(args.map((a) => print(a, c)));
    if (name === "Nat.cast" || name === "Int.cast" || name === "Rat.cast") return print(args[0], c, prec);
  }
  // A library name shown as plain \mathrm{name}(…): it has no rule yet.
  if (name && (/^\p{Lu}[\p{L}\d_']*\./u.test(name) || /^\p{Lu}[\p{L}\d_']{2,}$/u.test(name))) c.misses.add(name);
  const head = name ? ident(name) : print(n.f, c, 96);
  const shown = args.filter((a) => !(a.k === "id" && /^(ℝ|ℂ|ℚ)$/.test(a.v) && name && /Differentiable|Continuous/.test(name)));
  return `${head}(${shown.map((a) => print(a, c)).join(", ")})`;
}

/* ---------------- Public API ---------------- */

export interface Translated {
  latex: string;
  /** How much was understood: 1 = everything, lower = some pieces shown as code. */
  confidence: number;
  /** Names and symbols without a rule. */
  misses: string[];
}

/** Translate one Lean term to LaTeX (no dollar signs). */
/** `![a, b, c]` (a vector literal) reads as the tuple (a, b, c). */
const vectors = (s: string) => s.replace(/!\[([^\[\]]*)\]/g, "($1)");

export function leanToLatex(src: string): Translated {
  const toks = tokenize(vectors(src).replace(/\s+/g, " ").trim());
  if (!toks.length) return { latex: "", confidence: 0, misses: [] };
  try {
    const parser = new Parser(toks);
    const tree = parser.expr(0);
    const c: Ctx = { unknown: parser.unknown, misses: new Set() };
    let latex = print(tree, c);
    if (!parser.done()) {
      c.unknown += toks.length - parser.i;
      latex += ` \\ \\texttt{…}`;
    }
    const confidence = Math.max(0, 1 - c.unknown / Math.max(4, toks.length / 2));
    return { latex, confidence, misses: [...c.misses] };
  } catch {
    return { latex: `\\texttt{${src.slice(0, 80).replace(/[\\{}$&#%_^~]/g, " ")}}`, confidence: 0, misses: ["(could not parse)"] };
  }
}

/* ---------------- Sentences: the top of a formula in words ---------------- */

/** Number systems and the words for their elements: `∃ n : ℕ` → "a natural number n". */
const TYPE_WORDS: Record<string, [string, string]> = {
  ℕ: ["natural number", "natural numbers"], Nat: ["natural number", "natural numbers"],
  ℤ: ["integer", "integers"], Int: ["integer", "integers"],
  ℚ: ["rational number", "rational numbers"], Rat: ["rational number", "rational numbers"],
  ℝ: ["real number", "real numbers"], Real: ["real number", "real numbers"],
  ℂ: ["complex number", "complex numbers"], Complex: ["complex number", "complex numbers"],
  Prop: ["statement", "statements"], Bool: ["boolean", "booleans"],
};

/** Words for the elements of a type: "natural numbers", "subsets of X", or null to keep `x ∈ T`. */
function typeWords(ty: Node | undefined, plural: boolean, c: Ctx): string | null {
  if (!ty) return null;
  if (ty.k === "id" && TYPE_WORDS[ty.v]) return TYPE_WORDS[ty.v][plural ? 1 : 0];
  if (ty.k === "app" && ty.f.k === "id" && ty.args.length === 1) {
    const head = ty.f.v.replace(/^.*\./, "");
    const of = `$${print(ty.args[0], c)}$`;
    if (head === "Set") return `${plural ? "subsets" : "subset"} of ${of}`;
    if (head === "Finset") return `${plural ? "finite subsets" : "finite subset"} of ${of}`;
    if (head === "List") return `${plural ? "lists" : "list"} of elements of ${of}`;
    if (head === "Polynomial") return `${plural ? "polynomials" : "polynomial"} over ${of}`;
  }
  return null;
}

/** The conjuncts of `A ∧ B ∧ C`, in order. */
function conjuncts(n: Node): Node[] {
  return n.k === "bin" && n.op === "∧" ? [...conjuncts(n.l), ...conjuncts(n.r)] : [n];
}

function listWords(xs: string[], last = "and"): string {
  if (xs.length <= 1) return xs.join("");
  return `${xs.slice(0, -1).join(", ")} ${last} ${xs[xs.length - 1]}`;
}

/** `p.Prime` / `Nat.Prime p` as its predicate words and subjects, when n is one. */
function asPredicate(n: Node): { words: string; subject: Node[] } | null {
  if (n.k === "id") {
    const r = splitReceiver(n.v);
    const pred = r && (PRED[r.field] ?? PRED[r.field.replace(/^.*\./, "")]);
    return r && pred ? { words: pred, subject: [{ k: "id", v: r.recv }] } : null;
  }
  if (n.k !== "app" || n.f.k !== "id") return null;
  let name = n.f.v;
  let args = n.args;
  if (name.startsWith(".")) name = name.slice(1);
  else if (!PRED[name]) {
    const r = splitReceiver(name);
    if (r) {
      name = r.field;
      args = [{ k: "id", v: r.recv }, ...args];
    }
  }
  const pred = PRED[name] ?? PRED[name.replace(/^.*\./, "")];
  return pred && args.length >= 1 ? { words: pred, subject: args } : null;
}

const NEGATED: Record<string, string> = { "=": "\\neq", "≠": "=", "<": "\\ge", ">": "\\le", "≤": ">", "≥": "<", "∈": "\\notin", "∉": "\\in", "∣": "\\nmid" };

/** A proposition in words, with the terms in $…$: what a paper would write. */
function prose(n: Node, c: Ctx): string {
  const m = (x: Node, prec = 0) => `$${print(x, c, prec)}$`;
  switch (n.k) {
    case "id": {
      if (n.v === "True") return "true";
      if (n.v === "False") return "a contradiction";
      const pred = asPredicate(n);
      if (pred) return `${m(pred.subject[0], 96)} is ${pred.words}`;
      break;
    }
    case "un":
      if (n.op === "¬") {
        const e = n.e;
        const pred = asPredicate(e);
        if (pred) return `${listWords(pred.subject.map((s) => m(s, 96)))} ${pred.subject.length > 1 ? "are" : "is"} not ${pred.words}`;
        if (e.k === "bin" && NEGATED[e.op]) return `$${print(e.l, c, 51)} ${NEGATED[e.op]} ${print(e.r, c, 51)}$`;
        if (e.k === "bind" && e.q === "∃") return `there is no ${prose(e, c).replace(/^there (is|are) (an? )?/, "")}`;
        return `it is not the case that ${prose(e, c)}`;
      }
      break;
    case "bin": {
      if (n.op === "∧") return listWords(conjuncts(n).map((x) => prose(x, c)));
      if (n.op === "∨") return listWords([n.l, n.r].map((x) => prose(x, c)), "or");
      if (n.op === "↔") return `${prose(n.l, c)} if and only if ${prose(n.r, c)}`;
      if (n.op === "→") return `if ${prose(n.l, c)}, then ${prose(n.r, c)}`;
      break;
    }
    case "bind": {
      if (n.q === "λ") break;
      // Nested binders of one kind read as one: ∃ a, ∃ b, P → "there are a and b such that P".
      let body = n.body;
      const groups: { vars: string[]; ty?: Node; bound?: { op: string; e: Node } }[] = [{ vars: n.vars.filter((v) => v !== "_"), ty: n.ty, bound: n.bound }];
      while (body.k === "bind" && body.q === n.q) {
        groups.push({ vars: body.vars.filter((v) => v !== "_"), ty: body.ty, bound: body.bound });
        body = body.body;
      }
      const all = groups.flatMap((g) => g.vars);
      const plural = all.length > 1;
      const describe = (g: (typeof groups)[number]) => {
        const vs = g.vars.map(ident).join(", ");
        if (g.bound) return `$${vs} ${REL[g.bound.op] ?? g.bound.op} ${print(g.bound.e, c)}$`;
        const words = typeWords(g.ty, g.vars.length > 1, c);
        if (words) return `${words} $${vs}$`;
        if (g.ty) return `$${vs} ${g.ty.k === "bin" && g.ty.op === "→" ? ":" : "\\in"} ${print(g.ty, c).replace(/\\implies/g, "\\to")}$`;
        return `$${vs}$`;
      };
      if (n.q === "∃" || n.q === "∃!") {
        // "there is a prime p such that n ≤ p": a one-word predicate on the only variable moves in front.
        let parts = conjuncts(body);
        let noun = "";
        if (all.length === 1 && groups.length === 1 && !groups[0].bound && !typeWords(groups[0].ty, false, c)) {
          const i = parts.findIndex((x) => {
            const pr = asPredicate(x);
            return !!pr && pr.subject.length === 1 && pr.subject[0].k === "id" && pr.subject[0].v === all[0] && !/ /.test(pr.words);
          });
          if (i >= 0) {
            noun = asPredicate(parts[i])!.words;
            parts = parts.filter((_, j) => j !== i);
          }
        }
        const single = !plural ? typeWords(groups[0].ty, false, c) : null;
        const who = noun ? `${noun} $${ident(all[0])}$` : groups.map(describe).join(" and ");
        const lead = n.q === "∃!" ? "there is exactly one" : plural ? "there are" : "there is";
        const art = n.q === "∃!" ? "" : noun ? `${article(noun)} ` : single ? `${article(single)} ` : "";
        const rest = parts.length ? ` such that ${listWords(parts.map((x) => prose(x, c)))}` : "";
        return `${lead} ${art}${who}${rest}`;
      }
      // ∀: "for every natural number n, …" / "for all x, y ∈ S, if …, then …"
      return `for ${plural ? "all" : "every"} ${groups.map(describe).join(" and ")}, ${prose(body, c)}`;
    }
    case "app": {
      const pred = asPredicate(n);
      if (pred) return `${listWords(pred.subject.map((s) => m(s, 96)))} ${pred.subject.length > 1 ? "are" : "is"} ${pred.words}`;
      break;
    }
  }
  return m(n);
}

/** A Lean proposition as a sentence: words for the logic, LaTeX for the terms (in `latex`, with $…$). */
export function leanProse(src: string): Translated {
  const toks = tokenize(vectors(src).replace(/\s+/g, " ").trim());
  if (!toks.length) return { latex: "", confidence: 0, misses: [] };
  try {
    const parser = new Parser(toks);
    const tree = parser.expr(0);
    const c: Ctx = { unknown: parser.unknown, misses: new Set() };
    let text = prose(tree, c);
    if (!parser.done()) {
      c.unknown += toks.length - parser.i;
      text += " $\\texttt{…}$";
    }
    const confidence = Math.max(0, 1 - c.unknown / Math.max(4, toks.length / 2));
    return { latex: text, confidence, misses: [...c.misses] };
  } catch {
    return { latex: `$\\texttt{${src.slice(0, 80).replace(/[\\{}$&#%_^~]/g, " ")}}$`, confidence: 0, misses: ["(could not parse)"] };
  }
}

/** The negation of a proposition, pushed through one relation: ¬(n ≤ p) is n > p. */
export function negateLean(src: string): string {
  const s = src.trim();
  if (s.startsWith("¬")) return s.slice(1).trim().replace(/^\((.*)\)$/, "$1");
  const m = /^([^<>≤≥=≠∣∧∨→↔∀∃,]+?)\s*(≤|<|≥|>|=|≠)\s*([^<>≤≥=≠∧∨→↔∀∃,]+)$/.exec(s);
  if (m) {
    const flip: Record<string, string> = { "≤": ">", "<": "≥", "≥": "<", ">": "≤", "=": "≠", "≠": "=" };
    return `${m[1].trim()} ${flip[m[2]]} ${m[3].trim()}`;
  }
  return `¬(${s})`;
}

/* ---------------- Statements: Let / Assume / Then ---------------- */

export interface StatementPart {
  role: "variable" | "structure" | "hypothesis" | "conclusion";
  /** Exact Lean text this part comes from (to highlight it in the code). */
  lean: string;
  /** The part in mathematics: words with $…$ math. */
  math: string;
}

export interface RuleStatement {
  /** Names and symbols the rules could not translate (see the coverage page). */
  misses: string[];
  /** One paragraph in the style of a paper, with $…$ math. */
  statement: string;
  parts: StatementPart[];
  confidence: number;
}

/** Type classes read as words: [Group G] → “G is a group”. */
const CLASSES: Record<string, string> = {
  Group: "a group", CommGroup: "an abelian group", AddGroup: "an additive group", AddCommGroup: "an abelian group", Monoid: "a monoid",
  CommMonoid: "a commutative monoid", Ring: "a ring", CommRing: "a commutative ring", Field: "a field", DivisionRing: "a division ring",
  Semiring: "a semiring", CommSemiring: "a commutative semiring", IsDomain: "an integral domain", EuclideanDomain: "a Euclidean domain",
  TopologicalSpace: "a topological space", MetricSpace: "a metric space", PseudoMetricSpace: "a pseudometric space",
  NormedAddCommGroup: "a normed abelian group", NormedField: "a normed field", NormedSpace: "a normed space", InnerProductSpace: "an inner product space",
  CompleteSpace: "complete", T2Space: "Hausdorff", CompactSpace: "compact", LinearOrder: "linearly ordered", PartialOrder: "partially ordered",
  Preorder: "preordered", Lattice: "a lattice", Fintype: "finite", Finite: "finite", Infinite: "infinite", Nonempty: "nonempty",
  MeasurableSpace: "a measurable space", MeasureSpace: "a measure space", Module: "a module", Algebra: "an algebra", Countable: "countable",
  CharZero: "of characteristic zero", LinearOrderedField: "an ordered field", OrderedRing: "an ordered ring", SeminormedGroup: "a seminormed group",
  SeminormedAddGroup: "a seminormed additive group", NormedGroup: "a normed group", Fact: "such that", IsProbabilityMeasure: "a probability measure",
};

const SKIP_CLASSES = /^(DecidableEq|Decidable|DecidablePred|DecidableRel|Inhabited|Repr|BEq|Hashable|ToString|MeasurableSingletonClass|BorelSpace)$/;

interface Binder {
  open: string;
  text: string;
  names: string[];
  type: string;
}

function splitBinders(src: string): Binder[] {
  const out: Binder[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const close = { "(": ")", "{": "}", "[": "]", "⦃": "⦄" }[c];
    if (!close) {
      i++;
      continue;
    }
    let depth = 0;
    let j = i;
    for (; j < src.length; j++) {
      if ("([{⦃⟨".includes(src[j])) depth++;
      else if (")]}⦄⟩".includes(src[j])) {
        depth--;
        if (depth === 0) break;
      }
    }
    const text = src.slice(i, j + 1);
    const inner = src.slice(i + 1, j);
    const colon = topLevelColon(inner);
    if (colon >= 0) out.push({ open: c, text, names: inner.slice(0, colon).trim().split(/\s+/).filter(Boolean), type: inner.slice(colon + 1).trim() });
    else out.push({ open: c, text, names: [], type: inner.trim() });
    i = j + 1;
  }
  return out;
}

function topLevelColon(s: string): number {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if ("([{⟨".includes(s[i])) depth++;
    else if (")]}⟩".includes(s[i])) depth--;
    else if (s[i] === ":" && depth === 0 && s[i + 1] !== "=") return i;
  }
  return -1;
}

/** Heads of propositions that are not in PRED: two-argument predicates and measure-theoretic ones. */
const PROP_HEADS = new Set(["IsUniform", "IndepFun", "Measurable", "AEMeasurable", "Integrable", "HasDerivAt", "ContinuousOn", "DifferentiableAt", "Tendsto", "Filter.Tendsto"]);

/** Does a binder's type look like a proposition (so the binder is a hypothesis, not a variable)? */
function looksLikeProp(type: string): boolean {
  const head = /^\s*([\w.']+)/.exec(type)?.[1] ?? "";
  return PROP_HINT.test(type) || head in PRED || PROP_HEADS.has(head) || PROP_HEADS.has(head.replace(/^.*\./, ""));
}

const PROP_HINT = /[=≠<>≤≥∣∈∉⊆↔→∧∨¬∀∃]|^(Nat\.)?Prime\b|\.(Prime|Infinite|Finite|Nonempty)\b|^(Even|Odd|Continuous|Injective|Surjective|Monotone|Tendsto|IsOpen|IsClosed|IsCompact|Irrational|Summable|Differentiable|Squarefree)\b/;

function isTypeLike(type: string): boolean {
  return /^(Type|Sort)\b|^Type\*|^Sort\*/.test(type);
}

function article(name: string): string {
  if (/^[A-Za-z]$/.test(name)) return /^[aefhilmnorsx]$/i.test(name) ? "an" : "a";
  return /^[aeiou]/i.test(name) ? "an" : "a";
}

/**
 * A theorem's statement in the style of a paper: “Let n ∈ ℕ. Assume 0 < n. Then …”.
 * Binders become variables, structures and hypotheses; the type after the colon is the conclusion.
 */
export function ruleStatement(kind: string, name: string, binders: string, type: string): RuleStatement {
  const parts: StatementPart[] = [];
  let unknown = 0;
  let total = 0;
  const misses = new Set<string>();
  const tr = (s: string) => {
    const t = leanToLatex(s);
    total++;
    unknown += 1 - t.confidence;
    for (const m of t.misses) misses.add(m);
    return t.latex;
  };
  // A proposition as a sentence (words with $…$), counted the same way.
  const trProse = (s: string) => {
    const t = leanProse(s);
    total++;
    unknown += 1 - t.confidence;
    for (const m of t.misses) misses.add(m);
    return t.latex;
  };

  const types: string[] = [];
  // What each type is: "G" → ["finite", "an abelian group"], to say "Let G be a finite abelian group".
  const about = new Map<string, string[]>();
  const extraStructs: string[] = [];
  for (const b of splitBinders(binders)) {
    if (b.open === "[") {
      const m = /^([\w.]+)\s+(.*)$/.exec(b.type);
      const cls = m?.[1].replace(/^.*\./, "") ?? b.type;
      if (SKIP_CLASSES.test(cls)) continue;
      if (cls === "Fact" && m) {
        parts.push({ role: "hypothesis", lean: b.text, math: `$${tr(m[2].trim())}$` });
        continue;
      }
      const args = m ? topLevelArgs(m[2]) : [];
      let math: string;
      if (/^(Module|Algebra|NormedSpace|InnerProductSpace)$/.test(cls) && args.length === 2) {
        const [r, x] = args.map((a) => leanToLatex(a.replace(/^\((.*)\)$/, "$1")).latex);
        const kind = { Module: "module", Algebra: "algebra", NormedSpace: "normed space", InnerProductSpace: "inner product space" }[cls] ?? "module";
        math = cls === "Module" || cls === "Algebra" ? `$${x}$ is ${article(r)} $${r}$-${kind}` : `$${x}$ is ${article(kind)} ${kind} over $${r}$`;
        extraStructs.push(math);
      } else if (CLASSES[cls] && args.length === 1) {
        math = `$${leanToLatex(args[0]).latex}$ is ${CLASSES[cls]}`;
        about.set(args[0], [...(about.get(args[0]) ?? []), CLASSES[cls]]);
      } else {
        math = `$${tr(b.type)}$`;
        extraStructs.push(math);
      }
      parts.push({ role: "structure", lean: b.text, math });
      continue;
    }
    if (isTypeLike(b.type)) {
      types.push(...b.names);
      continue;
    }
    const named = b.names.every((n) => /^h|^H|^_/.test(n));
    const arrowsOnly = /→/.test(b.type) && !/[=≠<>≤≥∣∈∉⊆↔∧∨¬∀∃]/.test(b.type);
    const isProp = named || (!arrowsOnly && looksLikeProp(b.type));
    if (isProp) parts.push({ role: "hypothesis", lean: b.text, math: trProse(b.type) });
    else {
      const vs = b.names.map((n) => leanToLatex(n).latex).join(", ");
      const many = b.names.length > 1;
      const t = b.type.trim();
      const words = TYPE_WORDS[t];
      const setOf = /^(Set|Finset)\s+(.+)$/.exec(t);
      const math = words
        ? `$${vs}$ be ${many ? words[1] : `${article(words[0])} ${words[0]}`}`
        : setOf
          ? `$${vs}$ be ${many ? "" : "a "}${setOf[1] === "Finset" ? "finite " : ""}${many ? "subsets" : "subset"} of $${tr(setOf[2])}$`
          : /→/.test(t) && arrowsOnly
            ? `$${vs} : ${tr(t).replace(/\\implies/g, "\\to")}$ be ${many ? "functions" : "a function"}`
            : `$${vs} \\in ${tr(t)}$`;
      parts.push({ role: "variable", lean: b.text, math });
    }
  }

  const isTheorem = ["theorem", "lemma", "example"].includes(kind);
  if (type && isTheorem) parts.push({ role: "conclusion", lean: type, math: trProse(type) });

  const vars = parts.filter((x) => x.role === "variable").map((x) => x.math);
  const hyps = parts.filter((x) => x.role === "hypothesis").map((x) => x.math);
  const concl = parts.find((x) => x.role === "conclusion")?.math;

  const sentences: string[] = [];
  // "Let G be a finite abelian group", "Let X be a compact metric space", "Let α be a type".
  const subjects = [...new Set([...types, ...about.keys()])];
  const described = subjects.map((t) => {
    const words = about.get(t) ?? [];
    const adjectives = words.filter((w) => !/^(a|an) /.test(w));
    const nouns = words.filter((w) => /^(a|an) /.test(w)).map((w) => w.replace(/^(a|an) /, ""));
    const head = nouns.length ? nouns.join(" and ") : "type";
    const phrase = [...adjectives, head].join(" ");
    return `$${leanToLatex(t).latex}$ be ${article(phrase)} ${phrase}`;
  });
  if (described.length) sentences.push(`Let ${joinWords(described)}.`);
  if (extraStructs.length) sentences.push(`Assume ${joinWords(extraStructs)}.`);
  if (vars.length) sentences.push(`Let ${joinWords(vars)}.`);
  if (hyps.length) sentences.push(`Assume ${joinWords(hyps)}.`);
  if (concl) sentences.push(sentences.length ? `Then ${concl}.` : `${concl.charAt(0).toUpperCase()}${concl.slice(1)}.`);
  if (!isTheorem && type) sentences.push(`Defines $\\mathrm{${name.replace(/^.*\./, "").replace(/_/g, "\\_")}}$ of type $${tr(type)}$.`);

  return {
    statement: sentences.join(" ").replace(/\s+/g, " ").trim(),
    parts,
    confidence: total ? Math.max(0, 1 - unknown / total) : 1,
    misses: [...misses],
  };
}

function joinWords(xs: string[]): string {
  if (xs.length <= 1) return xs.join("");
  return `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

/* ---------------- Hidden assumptions and definitions ---------------- */

/** What an instance assumption means, in words. `[DecidableEq α]` → "equality on α can be decided…". */
/** Arguments of an application, split at top level: `(ZMod 2) G` gives ["(ZMod 2)", "G"]. */
function topLevelArgs(src: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of src.trim()) {
    if ("([{⟨".includes(ch)) depth++;
    if (")]}⟩".includes(ch)) depth--;
    if (/\s/.test(ch) && depth === 0) {
      if (cur) out.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

export function describeInstance(text: string): { math: string; note: string } {
  const inner = text.replace(/^\[|\]$/g, "").replace(/^\w+\s*:\s*/, "").trim();
  const m = /^([\w.]+)\s*(.*)$/.exec(inner);
  const cls = m?.[1].replace(/^.*\./, "") ?? inner;
  const arg = m?.[2] ?? "";
  // `(ℙ : Measure Ω)` names ℙ; the type ascription only helps Lean.
  const shown = arg.replace(/^\(\s*([^\s:()]+)\s*:\s*[^()]*\)$/, "$1");
  const a = shown ? `$${leanToLatex(shown).latex}$` : "";
  const TECH: Record<string, string> = {
    DecidableEq: `equality on ${a} can be decided by computation. Always true in classical mathematics; it only lets Lean compute.`,
    Decidable: `the statement ${a} can be decided by computation. Always true classically.`,
    DecidablePred: `the predicate ${a} can be decided by computation. Always true classically.`,
    DecidableRel: `the relation ${a} can be decided by computation. Always true classically.`,
    Inhabited: `${a} has a chosen element.`,
    Nonempty: `${a} has at least one element.`,
    NeZero: `${a} $\\neq 0$.`,
    Fact: `it assumes ${a}.`,
    Fintype: `${a} is finite (with its elements listed).`,
    Finite: `${a} is finite.`,
    Infinite: `${a} is infinite.`,
    Countable: `${a} is countable.`,
    CharZero: `${a} has characteristic zero.`,
    MeasurableSingletonClass: `single points of ${a} are measurable.`,
    BorelSpace: `the measurable sets of ${a} are its Borel sets.`,
    MeasureSpace: `${a} comes with a chosen measure, written $\\mathbb{P}$ or \`volume\`.`,
    IsProbabilityMeasure: `${a} is a probability measure: the whole space has measure 1.`,
    IsFiniteMeasure: `${a} is a finite measure.`,
  };
  if (TECH[cls]) return { math: text, note: TECH[cls] };
  // Two-argument structures: `[Module R M]` says M is an R-module, not that "R M" is a module.
  const two = topLevelArgs(arg);
  if (/^(Module|Algebra|NormedSpace|InnerProductSpace)$/.test(cls) && two.length === 2) {
    const [r, x] = two.map((t) => leanToLatex(t.replace(/^\((.*)\)$/, "$1")).latex);
    const kind = { Module: "module", Algebra: "algebra", NormedSpace: "normed space", InnerProductSpace: "inner product space" }[cls] ?? "module";
    return { math: text, note: cls === "Module" || cls === "Algebra" ? `$${x}$ is ${article(r)} $${r}$-${kind}.` : `$${x}$ is ${article(kind)} ${kind} over $${r}$.` };
  }
  const what = CLASSES[cls];
  if (what) return { math: text, note: `${a} is ${what}.` };
  return { math: text, note: `an instance of \`${cls}\`${a ? ` for ${a}` : ""}, filled in automatically by Lean.` };
}

/**
 * A definition in mathematical language, by rules: the value of a short `def`, the fields of a
 * `structure` or `class`, the cases of an `inductive`. Empty when nothing reliable can be said.
 */
export function definitionText(kind: string, name: string, binders: string, body: string): string {
  const short = name.replace(/^.*\./, "");
  const head = `\\mathrm{${short.replace(/_/g, "\\_")}}`;
  const args = splitBinders(binders)
    .filter((b) => b.open === "(" && !b.names.every((n) => /^h/.test(n)))
    .flatMap((b) => b.names)
    .map((n) => leanToLatex(n).latex);
  const b = body.replace(/^\s*:=\s*/, "").trim();
  if (kind === "def" || kind === "abbrev") {
    if (!b || /^by\b/.test(b) || b.length > 240 || /\bmatch\b|\n\s*\|/.test(b)) return "";
    const t = leanToLatex(b);
    if (t.confidence < 0.6) return "";
    return `$${head}${args.length ? `(${args.join(", ")})` : ""} := ${t.latex}$`;
  }
  if (kind === "structure" || kind === "class") {
    const fields = [...b.matchAll(/^\s*(\w[\w']*)\s*:\s*(.+)$/gm)].slice(0, 8);
    if (!fields.length) return "";
    return `Has ${fields.length === 1 ? "one field" : `${fields.length} fields`}: ${fields
      .map((f) => `$\\mathrm{${f[1].replace(/_/g, "\\_")}}$ ${/^h/.test(f[1]) || PROP_HINT.test(f[2]) ? "asserting" : "in"} $${leanToLatex(f[2]).latex}$`)
      .join("; ")}.`;
  }
  if (kind === "inductive") {
    const cases = [...b.matchAll(/^\s*\|\s*(\w[\w']*)\s*(.*)$/gm)].slice(0, 8);
    if (!cases.length) return "";
    return `Built from ${cases.length === 1 ? "one rule" : `${cases.length} rules`}: ${cases
      .map((c) => {
        const ty = c[2].trim().startsWith(":") ? c[2].trim().replace(/^:\s*/, "") : "";
        return `\`${c[1]}\`${ty ? `, giving $${leanToLatex(ty).latex}$` : ""}`;
      })
      .join("; ")}.`;
  }
  return "";
}
