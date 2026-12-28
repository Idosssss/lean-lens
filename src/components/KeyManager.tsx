"use client";

import { useState, useTransition } from "react";
import { deleteKey, modelsForKey, setDefaultKey, setKeyModel } from "@/app/actions";
import { PROVIDERS, type Provider } from "@/lib/ai/catalog";
import { useAutoAi } from "@/lib/ai/client";
import { FreeAiButton, PasteKey } from "./AiSetup";

export interface KeyRow {
  provider: Provider;
  model: string;
  last4: string;
  is_default: boolean;
  updated_at: string;
}

/** Free AI in one click or any key in one field; then the keys already saved. Secrets go to the server once and never come back. */
export function KeyManager({ initial, storageReady }: { initial: KeyRow[]; storageReady: boolean }) {
  const hasFree = initial.some((k) => k.provider === "openrouter");
  const [auto, setAuto] = useAutoAi(initial.some((k) => k.provider === "openrouter" && k.is_default));
  return (
    <div className="key-setup">
      {!hasFree && (
        <div className="key-free">
          <div>
            <h3>Free AI</h3>
            <p>Approve once on OpenRouter with a free account. No key to copy; free models have a daily limit.</p>
          </div>
          <FreeAiButton next="/account" className="btn btn-ai" />
        </div>
      )}
      <PasteKey ready={storageReady} />
      {initial.length > 0 && (
        <>
          <div className="keys">
            {initial.map((row) => (
              <KeyCard key={row.provider} provider={row.provider} row={row} />
            ))}
          </div>
          <label className="key-auto">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
            <span>
              Let AI explain by itself when I open a page
              <small>One request for each theorem nobody has explained yet. Saved answers are always free.</small>
            </span>
          </label>
        </>
      )}
    </div>
  );
}

function KeyCard({ provider, row }: { provider: Provider; row: KeyRow }) {
  const info = PROVIDERS[provider];
  const [error, setError] = useState<string | null>(null);
  const [models, setModels] = useState<{ id: string; label: string }[] | null>(null);
  const [pending, start] = useTransition();

  const loadModels = () =>
    start(async () => {
      const r = await modelsForKey(provider);
      if (r.ok) setModels(r.models);
      else setError(r.error);
    });

  return (
    <section className="key-card" aria-labelledby={`key-${provider}`}>
      <div className="key-head">
        <div>
          <h3 id={`key-${provider}`}>{info.label}</h3>
          <div className="muted" style={{ fontSize: 13 }}>
            {info.company}
          </div>
        </div>
        <span className={`pill ${row.is_default ? "pill-positive" : "pill-neutral"}`}>{row.is_default ? "In use" : "Saved"}</span>
      </div>

      <div className="key-body">
          <div className="key-line">
            <span className="muted">Key</span>
            <code>…{row.last4}</code>
          </div>
          <div className="key-line">
            <label className="muted" htmlFor={`model-${provider}`}>
              Model
            </label>
            {models ? (
              <select
                id={`model-${provider}`}
                className="input input-small"
                defaultValue={row.model}
                disabled={pending}
                onChange={(e) => {
                  const select = e.target;
                  const next = select.value;
                  start(async () => {
                    setError(null);
                    const r = await setKeyModel(provider, next);
                    if (!r.ok) {
                      setError(r.error);
                      select.value = row.model; // the server kept the old model
                    }
                  });
                }}
              >
                {!models.some((m) => m.id === row.model) && <option value={row.model}>{row.model}</option>}
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            ) : (
              <button type="button" className="btn-text" onClick={loadModels} disabled={pending}>
                <code>{row.model}</code> · change
              </button>
            )}
          </div>
          <div className="key-actions">
            {!row.is_default && (
              <button type="button" className="btn btn-secondary btn-small" disabled={pending} onClick={() => start(async () => void (await setDefaultKey(provider)))}>
                Use this one
              </button>
            )}
            <button
              type="button"
              className="btn btn-danger btn-small"
              disabled={pending}
              onClick={() => {
                if (confirm(`Remove your ${info.label} key from Lean Lens?`)) start(async () => void (await deleteKey(provider)));
              }}
            >
              Remove
            </button>
          </div>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
