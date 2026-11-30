"use client";

import { useId, useState } from "react";
import { CodeBlock } from "./CodeBlock";

const PLACEHOLDER = "MyProject";

const WORKFLOW = `name: Lean Lens report
on:
  push:
    branches: [main]
  workflow_dispatch:
permissions:
  contents: write
jobs:
  report:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      # Installs Lean, fetches the Mathlib cache if the project uses Mathlib, runs lake build.
      - uses: leanprover/lean-action@v1
      - name: Write the report
        run: |
          curl -sSfL -o "$RUNNER_TEMP/LeanLensExport.lean" https://lean-lens.vercel.app/LeanLensExport.lean
          mkdir -p .lean-lens
          lake env lean --run "$RUNNER_TEMP/LeanLensExport.lean" MyProject > .lean-lens/report.json
      # Optional: replay every proof through Lean's kernel with leanchecker (Lean 4.28 and later).
      # With Mathlib, keep LEAN_NUM_THREADS low so it fits in memory.
      # - name: Re-check with leanchecker
      #   env:
      #     LEAN_NUM_THREADS: "1"
      #   run: lake env leanchecker MyProject
      - name: Commit it
        run: |
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git add .lean-lens/report.json
          git diff --cached --quiet || git commit -m "Update Lean Lens report [skip ci]"
          git push`;

const MANUAL: { title: string; text: string; code: string }[] = [
  {
    title: "Build the project",
    text: "From the root of your repository. With Mathlib, fetch the prebuilt cache first so this takes minutes, not hours.",
    code: "lake exe cache get   # only if the project uses Mathlib\nlake build",
  },
  {
    title: "Download the export script",
    text: "One Lean file that reads the built project and writes the report. It changes nothing in your code; keep it outside the repository.",
    code: "curl -sSfL -o /tmp/LeanLensExport.lean https://lean-lens.vercel.app/LeanLensExport.lean",
  },
  {
    title: "Write the report",
    text: "Lean compiles nothing new here: it reads the environment you just built and records what each proof depends on.",
    code: "mkdir -p .lean-lens\nlake env lean --run /tmp/LeanLensExport.lean MyProject > .lean-lens/report.json",
  },
  {
    title: "Commit it",
    text: "Lean Lens finds the report by itself the next time anyone opens the repository.",
    code: 'git add .lean-lens/report.json\ngit commit -m "Add Lean Lens report"\ngit push',
  },
];

/** The steps, with the reader's own module name filled into every command. */
export function ReportGuide() {
  const [path, setPath] = useState<"github" | "manual">("github");
  const [name, setName] = useState("");
  const id = useId();
  const valid = /^[A-Za-z_][A-Za-z0-9_.']*$/.test(name.trim());
  const root = valid ? name.trim() : PLACEHOLDER;
  const fill = (s: string) => s.split(PLACEHOLDER).join(root);

  return (
    <section className="rg" aria-labelledby="rg-h">
      <div className="rg-top">
        <div>
          <h2 id="rg-h" className="rg-h">Add a report to your repository</h2>
          <p className="rg-lead">Pick how. Both write the same file, <code>.lean-lens/report.json</code>.</p>
        </div>
        <label className="rg-field" htmlFor={id}>
          <span>Your project&apos;s root module</span>
          <input
            id={id}
            className="input"
            placeholder={PLACEHOLDER}
            value={name}
            onChange={(e) => setName(e.target.value)}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            aria-describedby={`${id}-hint`}
          />
          <small id={`${id}-hint`} className={name && !valid ? "rg-bad" : undefined}>
            {name && !valid ? "A Lean module name, like LeanProject or Mathlib." : "The name in your lakefile. Every command below uses it."}
          </small>
        </label>
      </div>

      <div className="seg rg-switch" role="tablist" aria-label="How to add the report">
        <button type="button" role="tab" aria-selected={path === "github"} className={path === "github" ? "on" : undefined} onClick={() => setPath("github")}>
          Let GitHub do it <span className="rg-rec">recommended</span>
        </button>
        <button type="button" role="tab" aria-selected={path === "manual"} className={path === "manual" ? "on" : undefined} onClick={() => setPath("manual")}>
          Run it yourself
        </button>
      </div>

      {path === "github" ? (
        <ol className="rg-steps" role="tabpanel" aria-label="Let GitHub do it">
          <li>
            <h3>Save this file in your repository</h3>
            <p>
              As <code>.github/workflows/lean-lens.yml</code>. On every push to <code>main</code>, GitHub builds the project, writes the report
              and commits it, signed by GitHub Actions rather than by a person.
            </p>
            <CodeBlock lang="yaml" title=".github/workflows/lean-lens.yml" code={fill(WORKFLOW)} highlight={root} />
          </li>
          <li>
            <h3>Push</h3>
            <p>The first run takes 5 to 15 minutes for a project that uses Mathlib, then a few minutes per push. Its log is under the Actions tab.</p>
          </li>
          <li>
            <h3>Open your repository on Lean Lens</h3>
            <p>Labels now say “from Lean”. A file you change goes back to “from the text” until the next run.</p>
          </li>
        </ol>
      ) : (
        <ol className="rg-steps" role="tabpanel" aria-label="Run it yourself">
          {MANUAL.map((s) => (
            <li key={s.title}>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
              <CodeBlock lang="shell" title="Terminal" code={fill(s.code)} highlight={s.code.includes(PLACEHOLDER) ? root : undefined} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** `#audit` with the reader's module name. */
export const AUDIT_CODE = `import MyProject.LeanLensAudit

#audit MyProject.mainTheorem`;
