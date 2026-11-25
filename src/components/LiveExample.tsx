"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { EXAMPLES, exampleHref } from "@/lib/examples";
import { LeanCode, type CodeRange } from "./LeanCode";
import { MathText } from "./MathText";

/**
 * The home page's first sight: a real theorem read the way every page reads one. Mathematics on
 * the left, Lean on the right, each piece of the statement wired to the code that says it, and
 * the verdict with where it came from. The code is Mathlib's, character for character (pinned
 * commit aad247f, Mathlib/Data/Nat/Prime/Infinite.lean, line 34).
 */

const SOURCE = `theorem exists_infinite_primes (n : ℕ) : ∃ p, n ≤ p ∧ Prime p :=
  let p := minFac (n ! + 1)
  have f1 : n ! + 1 ≠ 1 := ne_of_gt <| succ_lt_succ <| factorial_pos _
  have pp : Prime p := minFac_prime f1
  have np : n ≤ p :=
    le_of_not_ge fun h =>
      have h₁ : p ∣ n ! := dvd_factorial (minFac_pos _) h
      have h₂ : p ∣ 1 := (Nat.dvd_add_iff_right h₁).2 (minFac_dvd _)
      pp.not_dvd_one h₂
  ⟨p, np, pp⟩`;

/** Each line of mathematics and the exact piece of Lean that says it. */
const PIECES: { role: string; math: string; lean: string }[] = [
  { role: "Let", math: "$n \\in \\mathbb{N}$.", lean: "(n : ℕ)" },
  { role: "Then", math: "there is $p$ with $n \\le p$", lean: "∃ p, n ≤ p" },
  { role: "and", math: "$p$ is prime.", lean: "Prime p :=" },
  { role: "Proof", math: "Let $p$ be the least prime factor of $n! + 1$.", lean: "minFac (n ! + 1)" },
  { role: "", math: "If $p \\le n$, then $p \\mid n!$,", lean: "dvd_factorial (minFac_pos _) h" },
  { role: "", math: "so $p \\mid 1$, which no prime does.", lean: "pp.not_dvd_one h₂" },
];

export function LiveExample() {
  const [on, setOn] = useState<number | null>(null);
  const ranges = useMemo<CodeRange[]>(
    () =>
      PIECES.map((p, id) => {
        // "Prime p :=" is matched with its `:=` so that it finds the statement, not `have pp : Prime p`.
        const at = SOURCE.indexOf(p.lean);
        const len = p.lean.endsWith(" :=") ? p.lean.length - 3 : p.lean.length;
        return { start: at, end: at + len, id };
      }).filter((r) => r.start >= 0),
    [],
  );
  const euclid = EXAMPLES.find((e) => e.file.endsWith("Prime/Infinite.lean"))!;

  return (
    <figure className="live card" aria-label="A theorem from Mathlib, read by Lean Lens">
      <div className="live-head">
        <span className="live-dot" aria-hidden="true" />
        <code>Mathlib/Data/Nat/Prime/Infinite.lean</code>
        <span className="live-hint">Point at a line to find it in the code</span>
      </div>
      <div className="live-split">
        <div className="live-math">
          <div className="live-title">Euclid&apos;s theorem</div>
          <ol className="live-pieces">
            {PIECES.map((p, i) => (
              <li
                key={i}
                className={on === i ? "on" : undefined}
                onMouseEnter={() => setOn(i)}
                onMouseLeave={() => setOn(null)}
                onFocus={() => setOn(i)}
                onBlur={() => setOn(null)}
                tabIndex={0}
              >
                <span className="live-role">{p.role}</span>
                <MathText text={p.math} />
              </li>
            ))}
          </ol>
        </div>
        <div className="live-lean">
          <LeanCode source={SOURCE} firstLine={34} ranges={ranges} active={on === null ? [] : [on]} onHover={setOn} label="Lean code" />
        </div>
      </div>
      <figcaption className="live-trust">
        <span className="pill pill-positive">Proved</span>
        <span className="source-tag">from Lean</span>
        <span className="live-axioms">
          <code>#print axioms</code> gives <code>propext</code>, <code>Classical.choice</code>, <code>Quot.sound</code>:{" "}
          <Link href="/about#axioms">the standard three</Link>, and no sorry anywhere below it.
        </span>
        <Link href={exampleHref(euclid)} className="live-open">
          Open the file
        </Link>
      </figcaption>
    </figure>
  );
}
