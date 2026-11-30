import { CodeBlock, type CodeLang } from "./CodeBlock";

/** A block of commands with a copy button (kept for older call sites; see CodeBlock). */
export function CopyCode({ code, label, lang = "shell" }: { code: string; label: string; lang?: CodeLang }) {
  return <CodeBlock code={code} lang={lang} title={label} />;
}
