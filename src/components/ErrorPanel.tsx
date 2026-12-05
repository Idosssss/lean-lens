import Link from "next/link";
import type { ReactNode } from "react";
import { EXAMPLES, exampleHref } from "@/lib/examples";

/**
 * Every "not found" and "could not open" screen: the problem as the title, what happened in one
 * sentence, the way forward as a button and, when the reader may have mistyped an address, three
 * examples that are known to open.
 */
export function ErrorPanel({ title, message, children, examples = false }: { title: string; message: string; children?: ReactNode; examples?: boolean }) {
  return (
    <>
      <div className="title-row error-head">
        <div>
          <h1 className="title">{title}</h1>
        </div>
      </div>
      <section className="card">
        <div className="error-box">
          <p>{message}</p>
          {children && <div className="error-actions">{children}</div>}
          {examples && (
            <div className="error-examples">
              <p className="muted">Or open one that is known to work:</p>
              <ul>
                {EXAMPLES.slice(0, 3).map((e) => (
                  <li key={e.file}>
                    <Link href={exampleHref(e)}>{e.title}</Link>
                    <span className="muted"> · {e.owner}/{e.repo}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
