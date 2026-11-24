"use client";

import { useState } from "react";

/** A block of commands with a copy button. */
export function CopyCode({ code, label }: { code: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="copy-code">
      <pre aria-label={label}>
        <code>{code}</code>
      </pre>
      <button
        type="button"
        className="btn btn-secondary btn-small copy-btn"
        onClick={() =>
          navigator.clipboard?.writeText(code).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
          })
        }
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
