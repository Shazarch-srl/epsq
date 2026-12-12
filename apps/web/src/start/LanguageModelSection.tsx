/**
 * The person's language model in Settings (ADR-0034): whose model "Ask EPSq" uses, the
 * same for every project. The model is asked for one word before it is saved; its key goes to
 * the system keychain and never comes back to this page.
 */
import { useId, useRef, useState } from "react";
import type { DesktopBridge, LanguageModel, SettingsState } from "../desktop-types.ts";

/** Whose API answers: a provider EPSq knows, or a server compatible with OpenAI's. */
type Service = "anthropic" | "openai" | "compatible";

const SERVICES: Readonly<Record<Service, string>> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  compatible: "Compatible server (Ollama, vLLM…)",
};

const serviceOf = (model: LanguageModel | undefined): Service =>
  model === undefined || model.provider === "anthropic"
    ? "anthropic"
    : model.provider === "openai"
      ? "openai"
      : "compatible";

/** The model in use, or that none is, and the form that sets it up. */
export function LanguageModelSection(props: {
  readonly bridge: DesktopBridge;
  readonly state: SettingsState;
  /** Something was saved or removed: read the state again. */
  readonly onChanged: () => void;
}) {
  const { languageModel: model, languageModelProblem: problem } = props.state;
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <section className="start-section" aria-labelledby="start-model">
      <h2 id="start-model" className="start-subtitle">
        Language model
      </h2>
      <div className="start-projects">
        <div className="start-project">
          <span className="start-project-text">
            <strong>{model === undefined ? "None set up" : model.model}</strong>
            <span className="support">
              {model === undefined
                ? "With one, you can ask about the city model in words and have drafts prepared."
                : `${nameOf(model)} · used by Ask EPSq in every project`}
            </span>
            {problem !== undefined && (
              <span className="import-problem" role="alert">
                {problem}. Set it up again.
              </span>
            )}
          </span>
          <button
            ref={opener}
            type="button"
            className="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {model === undefined ? "Set up…" : "Change…"}
          </button>
          {open && (
            <LanguageModelForm
              bridge={props.bridge}
              model={model}
              onChanged={props.onChanged}
              onClose={() => {
                setOpen(false);
                opener.current?.focus();
              }}
            />
          )}
        </div>
      </div>
    </section>
  );
}

const nameOf = (model: LanguageModel) => {
  const service = serviceOf(model);
  return service === "compatible" ? `${model.provider} at ${model.address}` : SERVICES[service];
};

/** Provider, model and key; `model` is the one saved, if any. */
function LanguageModelForm(props: {
  readonly bridge: DesktopBridge;
  readonly model: LanguageModel | undefined;
  readonly onChanged: () => void;
  readonly onClose: () => void;
}) {
  const { bridge, model: saved } = props;
  const id = useId();
  const [service, setService] = useState(serviceOf(saved));
  const [name, setName] = useState(service === "compatible" ? (saved?.provider ?? "") : "");
  const [address, setAddress] = useState(saved?.address ?? "");
  const [model, setModel] = useState(saved?.model ?? "");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState<"checking" | "removing">();
  const [problem, setProblem] = useState<string>();

  const compatible = service === "compatible";
  const provider = compatible ? name.trim() : service;
  const sameService =
    saved?.provider === provider && (!compatible || saved.address === address.trim());
  const keepsKey = saved?.keyed === true && sameService;

  const run = async (what: "checking" | "removing", action: () => ReturnType<typeof save>) => {
    setBusy(what);
    setProblem(undefined);
    try {
      const outcome = await action();
      props.onChanged();
      if (outcome.ok) props.onClose();
      else setProblem(outcome.error);
    } catch (error) {
      setProblem(String(error));
    } finally {
      setBusy(undefined);
    }
  };
  const save = () =>
    bridge.saveLanguageModel({ provider, model, key, ...(compatible ? { address } : {}) });

  const field = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    input: { readonly placeholder: string; readonly required?: boolean; readonly type?: string },
  ) => {
    const fieldId = `${id}-${label}`;
    return (
      <div className="field">
        <label htmlFor={fieldId}>{label}</label>
        <input
          {...input}
          id={fieldId}
          className="input"
          value={value}
          disabled={busy !== undefined}
          autoComplete={input.type === "password" ? "new-password" : "off"}
          spellCheck={false}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    );
  };

  return (
    <form
      className="start-form start-project-settings fields"
      aria-label="Language model"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy === undefined) void run("checking", save);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && busy === undefined) props.onClose();
      }}
    >
      <div className="field">
        <label htmlFor={`${id}-service`}>Provider</label>
        <select
          id={`${id}-service`}
          className="input"
          value={service}
          disabled={busy !== undefined}
          onChange={(e) => {
            setService(e.target.value as Service);
            // A model and a key belong to the provider they were entered for.
            setModel("");
            setKey("");
          }}
          // biome-ignore lint/a11y/noAutofocus: the form opens on its first field, by request.
          autoFocus
        >
          {Object.entries(SERVICES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {compatible && (
        <div className="start-form-row">
          {field("Address", address, setAddress, {
            placeholder: "http://localhost:11434/v1",
            required: true,
          })}
          {field("Recorded as", name, setName, { placeholder: "ollama", required: true })}
        </div>
      )}
      {field("Model", model, setModel, {
        placeholder: "The exact id, as the provider writes it",
        required: true,
      })}
      {field("Key", key, setKey, {
        type: "password",
        placeholder: keepsKey ? "Unchanged" : compatible ? "Only if the server asks for one" : "",
        required: !compatible && !keepsKey,
      })}
      <p className="support">
        What you ask, and what EPSq reads from the city model to answer, goes to this provider.
        Changes it prepares are drafts for you to review.
      </p>
      {problem !== undefined && (
        <p className="import-problem" role="alert">
          {problem}
        </p>
      )}
      <div className="editor-actions">
        <button type="submit" className="button primary" disabled={busy !== undefined}>
          {busy === "checking" ? "Asking the model…" : "Check and save"}
        </button>
        <button
          type="button"
          className="button"
          disabled={busy !== undefined}
          onClick={props.onClose}
        >
          Cancel
        </button>
        {saved !== undefined && (
          <button
            type="button"
            className="button"
            disabled={busy !== undefined}
            onClick={() => void run("removing", () => bridge.forgetLanguageModel())}
          >
            {busy === "removing" ? "Removing…" : "Remove it and its key"}
          </button>
        )}
      </div>
    </form>
  );
}
