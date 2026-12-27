import type { Metadata } from "next";
import { Shell } from "@/components/Shell";

export const metadata: Metadata = { title: "What is stored" };

export default function Privacy() {
  return (
    <Shell>
      <div className="page-head plain-page">
        <h1 className="title">What is stored</h1>
        <p className="finding">Lean Lens keeps as little as it can. Reading public repositories needs no account.</p>
        <div className="card" style={{ marginTop: 24 }}>
          <div className="card-body prose" style={{ paddingTop: 18 }}>
            <h2 style={{ marginTop: 0 }}>Without an account</h2>
            <p>
              Nothing that identifies you is stored. Repositories you opened are remembered only in your own browser. To count visits, the site
              records which page was opened and when, with a random id your browser keeps for itself (in local storage, not a cookie). No IP
              address and no details of your browser or device are recorded.
            </p>
            <h2>When you sign in with Google</h2>
            <p>
              Your name, email address and picture from Google, so the site can show who is signed in. The two people who run Lean Lens can see
              which accounts signed in, when they first and last visited, and how many pages they opened, so they can tell whether the site is
              useful. They never see your AI keys.
            </p>
            <h2>Your AI keys</h2>
            <p>
              Encrypted with AES-256-GCM before they reach the database, with a secret that only the server holds; each key is also bound to
              your account, so a copied row cannot be read for anyone else. Keys are used only to answer your own requests, and are never sent
              back to your browser. Remove a key at any time from your account.
            </p>
            <h2>What you save</h2>
            <p>
              Saved repositories, files and theorems, your notes, watched projects, AI answers made with your key (so you are not billed twice
              for the same answer), and share links. Only you can read them, except share links, which anyone with the link can open.
            </p>
            <h2>The shared library</h2>
            <p>
              When your key explains a theorem or a file from a public repository, that explanation is also kept in a shared library, without
              your name, so later readers of the same commit see it instantly, including readers with no key. Only explanations of public code
              are shared; your questions, meaning checks, notes and saved items never are.
            </p>
            <h2>What is sent elsewhere</h2>
            <p>
              Lean source from public GitHub repositories is sent to the AI company whose key answers the request (Anthropic, OpenAI or Google). With “Use free AI” it goes to OpenRouter, which passes it to the company running the free model it picks; each has its own privacy terms.
              Lemma searches go to LeanSearch and Loogle. Nothing personal is included in either.
            </p>
          </div>
        </div>
      </div>
    </Shell>
  );
}
