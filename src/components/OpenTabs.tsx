"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { OpenForm } from "./OpenForm";

/**
 * The two ways in, side by side: a GitHub repository, or Lean code pasted from a chat with Claude or
 * ChatGPT. A paste goes to /paste through the draft it already restores, so nothing is put in the URL.
 */
export function OpenTabs() {
  const [mode, setMode] = useState<"repo" | "paste">("repo");
  const [code, setCode] = useState("");
  const router = useRouter();

  const audit = () => {
    try {
      localStorage.setItem("lean-lens:paste-draft", code);
    } catch {
      /* /paste then opens empty, with the text still on this page */
    }
    router.push("/paste");
  };

  return (
    <div className="open-tabs">
      <div className="open-switch" role="tablist" aria-label="What to read">
        <button type="button" role="tab" aria-selected={mode === "repo"} className={mode === "repo" ? "on" : undefined} onClick={() => setMode("repo")}>
          GitHub repository
        </button>
        <button type="button" role="tab" aria-selected={mode === "paste"} className={mode === "paste" ? "on" : undefined} onClick={() => setMode("paste")}>
          Paste Lean code
        </button>
      </div>
      {mode === "repo" ? (
        <OpenForm />
      ) : (
        <div className="open-paste">
          <textarea
            className="input textarea"
            rows={4}
            spellCheck={false}
            value={code}
            autoFocus
            aria-label="Lean code"
            placeholder="theorem from_chatgpt (n : ℕ) : … := by …"
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && code.trim()) audit();
            }}
          />
          <button type="button" className="btn btn-primary" disabled={!code.trim()} onClick={audit}>
            Audit
          </button>
        </div>
      )}
    </div>
  );
}
