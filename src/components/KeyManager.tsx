"use client";

import { useState, useTransition } from "react";
import { deleteKey, modelsForKey, saveKey, setDefaultKey, setKeyModel } from "@/app/actions";
import { PROVIDERS, PROVIDER_IDS, type Provider } from "@/lib/ai/catalog";
import { AiWait } from "./Progress";

export interface KeyRow {
  provider: Provider;
  model: string;
  last4: string;
  is_default: boolean;
  updated_at: string;
}

/** Add, check, switch and remove the reader's own AI keys. Secrets go to the server once and never come back. */
export function KeyManager({ initial, storageReady }: { initial: KeyRow[]; storageReady: boolean }) {
  return (
    <div className="keys">
      {PROVIDER_IDS.map((p) => (
        <KeyCard key={p} provider={p} row={initial.find((k) => k.provider === p) ?? null} storageReady={storageReady} />
      ))}
    </div>
  );
}

function KeyCard({ provider, row, storageReady }: { provider: Provider; row: KeyRow | null; storageReady: boolean }) {
  const info = PROVIDERS[provider];
  const [editing, setEditing] = useState(!row);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [models, setModels] = useState<{ id: string; label: string }[] | null>(null);
  const [pending, start] = useTransition();

  const submit = () =>
    start(async () => {
      setError(null);
      const r = await saveKey(provider, value);
      if (!r.ok) return setError(r.error);
      setValue("");
      setModels(r.models);
      setEditing(false);
    });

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
        {row ? (
          <span className={`pill ${row.is_default ? "pill-positive" : "pill-neutral"}`}>{row.is_default ? "Default" : "Saved"}</span>
        ) : (
          <span className="pill pill-neutral">Not added</span>
        )}
      </div>

      {row && !editing && (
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
                Use by default
              </button>
            )}
            <button type="button" className="btn btn-secondary btn-small" onClick={() => setEditing(true)}>
              Replace
            </button>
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
      )}

      {editing && (
        <form
          className="key-body"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <label className="sr-only" htmlFor={`new-${provider}`}>
            {info.label} API key
          </label>
          <input
            id={`new-${provider}`}
            className="input"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={info.keyHint}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            disabled={!storageReady || pending}
          />
          <div className="key-actions">
            <button className="btn btn-primary btn-small" type="submit" disabled={!storageReady || pending || value.trim().length < 20}>
              {pending ? "Testing models…" : "Check and save"}
            </button>
            {row && (
              <button type="button" className="btn btn-secondary btn-small" onClick={() => setEditing(false)}>
                Cancel
              </button>
            )}
            <a className="btn-text" href={info.keyUrl} target="_blank" rel="noreferrer">
              Get a key
            </a>
          </div>
          {pending && (
            <AiWait
              compact
              steps={["Checking the key with " + info.company, "Listing the models it can use", "Sending each a one-line test", "Saving the first that answers"]}
              expected={6}
            />
          )}
        </form>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
