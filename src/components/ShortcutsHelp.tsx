"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";

const groups = (MAC: boolean): { title: string; keys: [string[], string][] }[] => [
  {
    title: "Anywhere",
    keys: [
      [[MAC ? "⌘" : "Ctrl", "K"], "Jump to a file, theorem or page"],
      [["/"], "Search, from anywhere on the page"],
      [["?"], "Show these shortcuts"],
      [["Esc"], "Close a menu, search or dialog"],
    ],
  },
  {
    title: "Reading a file",
    keys: [
      [["j"], "Next declaration"],
      [["k"], "Previous declaration"],
    ],
  },
  {
    title: "On a theorem",
    keys: [
      [["["], "Previous declaration in the file"],
      [["]"], "Next declaration in the file"],
    ],
  },
  {
    title: "Writing",
    keys: [[[MAC ? "⌘" : "Ctrl", "Enter"], "Send a question, audit or comparison"]],
  },
];

const noSubscribe = () => () => {};

/**
 * The keyboard shortcuts, in a dialog opened with ? (or the footer link). A native <dialog>, so focus
 * moves into it, Esc closes it and the page behind is inert.
 */
export function ShortcutsHelp() {
  const dialog = useRef<HTMLDialogElement>(null);
  // Known only in the browser; the server's HTML says Ctrl, and a Mac shows ⌘ once mounted.
  const mac = useSyncExternalStore(
    noSubscribe,
    () => /Mac|iPhone|iPad/.test(navigator.platform),
    () => false,
  );
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "?" || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      e.preventDefault();
      if (!dialog.current?.open) dialog.current?.showModal();
    };
    const onOpen = () => dialog.current?.showModal();
    window.addEventListener("keydown", onKey);
    window.addEventListener("lean-lens:shortcuts", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("lean-lens:shortcuts", onOpen);
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="shortcuts"
      aria-labelledby="shortcuts-h"
      onClick={(e) => {
        // A click on the backdrop (the dialog itself, outside its panel) closes it.
        if (e.target === dialog.current) dialog.current.close();
      }}
    >
      <div className="shortcuts-panel">
        <div className="shortcuts-head">
          <h2 id="shortcuts-h">Keyboard shortcuts</h2>
          <button type="button" className="btn-text" onClick={() => dialog.current?.close()} autoFocus>
            Close
          </button>
        </div>
        {groups(mac).map((g) => (
          <section key={g.title} className="shortcuts-group">
            <h3>{g.title}</h3>
            <dl>
              {g.keys.map(([keys, what]) => (
                <div key={what} className="shortcuts-row">
                  <dt>
                    {keys.map((k) => (
                      <kbd key={k}>{k}</kbd>
                    ))}
                  </dt>
                  <dd>{what}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </dialog>
  );
}

/** A link-like button that opens the shortcuts, for footers and sidebars. */
export function ShortcutsButton({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new Event("lean-lens:shortcuts"))}>
      {children}
    </button>
  );
}
