"use client";

import { useState, useTransition } from "react";
import { saveKey } from "@/app/actions";
import { PROVIDERS, PROVIDER_IDS, detectProvider, type Provider } from "@/lib/ai/catalog";
import { here, rememberWaiting } from "@/lib/ai/client";
import { AiWait } from "./Progress";

/** Leaves for a route that redirects to another site: a full page load, which client navigation cannot follow. */
function go(path: string, next: string) {
  const url = new URL(path, location.origin);
  url.searchParams.set("next", next);
  location.assign(url.href);
}

/**
 * One field for a key from any company: the company is recognised from the key, the key is checked, and a
 * model that answers is chosen. Only when the prefix is unknown is the reader asked whose key it is.
 */
export function PasteKey({ onSaved, ready = true }: { onSaved?: (provider: Provider) => void; ready?: boolean }) {
  const [value, setValue] = useState("");
  const [picked, setPicked] = useState<Provider | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const found = detectProvider(value);
  const provider = found ?? picked;
  const long = value.trim().length >= 20;

  const submit = () =>
    start(async () => {
      if (!provider) return;
      setError(null);
      const r = await saveKey(provider, value);
      if (!r.ok) return setError(r.error);
      setValue("");
      onSaved?.(provider);
    });

  return (
    <form
      className="paste-key"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="paste-key-row">
        <input
          className="input"
          type="password"
          autoComplete="off"
          spellCheck={false}
          aria-label="An API key from Claude, ChatGPT, Gemini or OpenRouter"
          placeholder="Paste a Claude, ChatGPT or Gemini key"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
          disabled={!ready || pending}
        />
        <button className="btn btn-primary btn-small" type="submit" disabled={!ready || pending || !long || !provider}>
          {pending ? "Checking…" : "Save key"}
        </button>
      </div>
      {long && !found && (
        <div className="paste-key-which">
          <span>Whose key is it?</span>
          {PROVIDER_IDS.map((p) => (
            <button key={p} type="button" className={`chip-btn${picked === p ? " on" : ""}`} aria-pressed={picked === p} onClick={() => setPicked(p)}>
              {p === "openrouter" ? "OpenRouter" : PROVIDERS[p].label}
            </button>
          ))}
        </div>
      )}
      {pending ? (
        <AiWait compact steps={[`Checking the key with ${provider ? PROVIDERS[provider].company : "its company"}`, "Choosing a model that answers", "Saving it encrypted"]} expected={5} />
      ) : (
        <p className="paste-key-note" aria-live="polite">
          {found ? (
            `This is a ${found === "openrouter" ? "OpenRouter" : PROVIDERS[found].label} key.`
          ) : (
            <>
              Get one from{" "}
              <a href={PROVIDERS.google.keyUrl} target="_blank" rel="noreferrer">
                Gemini
              </a>{" "}
              (has a free tier),{" "}
              <a href={PROVIDERS.anthropic.keyUrl} target="_blank" rel="noreferrer">
                Claude
              </a>{" "}
              or{" "}
              <a href={PROVIDERS.openai.keyUrl} target="_blank" rel="noreferrer">
                ChatGPT
              </a>
              . It is stored encrypted.
            </>
          )}
        </p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/** The one-click way: the reader's own free OpenRouter account. Signs in first when needed, then comes back here. */
export function FreeAiButton({ next, className = "btn btn-ai btn-small" }: { next?: string; className?: string }) {
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        if (!next) rememberWaiting();
        go("/api/ai/connect", next ?? here());
      }}
    >
      Use free AI
    </button>
  );
}

/** Turning AI on in the place it is wanted: free in one click, or any key pasted. What was asked for then runs by itself. */
export function AiSetup({ signedIn, adds, onReady }: { signedIn: boolean; adds: string; onReady: () => void }) {
  const [paste, setPaste] = useState(false);
  return (
    <div className="ai-setup">
      <div className="ai-setup-head">
        <div>
          <div className="ai-polish-title">Want {adds}?</div>
          <div className="ai-polish-sub">Free, through your own OpenRouter account{signedIn ? "" : "; you sign in with Google first"}. The page is complete without it.</div>
        </div>
        <div className="ai-setup-acts">
          <FreeAiButton />
          <button
            type="button"
            className="btn-text"
            aria-expanded={paste}
            onClick={() => {
              if (signedIn) return setPaste((p) => !p);
              go("/auth/login", here());
            }}
          >
            {signedIn ? "I have a key" : "Sign in to use a key"}
          </button>
        </div>
      </div>
      {paste && signedIn && <PasteKey onSaved={onReady} />}
    </div>
  );
}
