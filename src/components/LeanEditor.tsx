"use client";

import { leanSpans } from "./LeanSnippet";

/**
 * A text box for Lean that colours what is typed: the coloured copy sits underneath and the
 * textarea on top is transparent except for its caret and selection, so typing, pasting, undo and
 * screen readers behave exactly as in a plain textarea. Both wrap the same way and the box grows
 * with its content, so the two always line up.
 */
export function LeanEditor({
  id,
  value,
  onChange,
  onSubmit,
  placeholder,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  onSubmit?: () => void;
  placeholder?: string;
}) {
  const rows = Math.max(8, value.split("\n").length + 1);
  return (
    <div className="lean-editor">
      <pre className="lean-editor-paint" aria-hidden="true">
        {leanSpans(value)}
        {/* Gives a final empty line its height. Not "\n": HTML drops a <pre>'s leading newline, so an empty editor would differ between server and browser. */}
        {" "}
      </pre>
      <textarea
        id={id}
        className="lean-editor-input"
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        value={value}
        rows={rows}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) onSubmit?.();
          // A tab key indents instead of leaving the box.
          if (e.key === "Tab" && !e.shiftKey) {
            e.preventDefault();
            const t = e.currentTarget;
            const { selectionStart: s, selectionEnd: f } = t;
            const next = `${value.slice(0, s)}  ${value.slice(f)}`;
            onChange(next);
            requestAnimationFrame(() => t.setSelectionRange(s + 2, s + 2));
          }
        }}
      />
    </div>
  );
}
