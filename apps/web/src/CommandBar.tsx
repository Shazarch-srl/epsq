/**
 * The command bar (⌘K / Ctrl+K, docs/architecture/llm-tools.md): say in words what you want
 * looked up or prepared. A configured model answers, using the same tools as MCP clients; any
 * change it prepares is a draft change set you open, review and commit yourself (ADR-0007).
 */
import { useEffect, useRef, useState } from "react";
import { send, useResource } from "./api.ts";
import { useEditing } from "./editing.tsx";
import { Term } from "./help.tsx";

interface Availability {
  readonly available: boolean;
  readonly provider?: string;
  readonly model?: string;
}

interface Step {
  readonly tool: string;
  readonly ok: boolean;
  readonly error?: string;
  readonly changeSet?: string;
}

const TOOL_WORDS: Readonly<Record<string, string>> = {
  find: "Looked for features",
  explain: "Read a feature or class",
  propose: "Prepared a draft change set",
};

/** Opens on ⌘K / Ctrl+K anywhere, and from the shortcut hint in the bar. */
export function useCommandBar(): { readonly open: boolean; setOpen(open: boolean): void } {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return { open, setOpen };
}

export function CommandBar(props: { readonly onClose: () => void }) {
  const editing = useEditing();
  const availability = useResource<Availability>("/assistant");
  const dialog = useRef<HTMLDialogElement>(null);
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<{
    reply?: string;
    error?: string;
    steps: readonly Step[];
  }>();

  useEffect(() => {
    if (dialog.current?.open === false) dialog.current.showModal();
  }, []);

  const ready = availability?.status === "ok" && availability.data.available;
  const drafts = [
    ...new Set(
      (answer?.steps ?? []).flatMap((s) => (s.changeSet === undefined ? [] : [s.changeSet])),
    ),
  ];

  async function ask() {
    setBusy(true);
    setAnswer(undefined);
    const sent = await send<{ reply: string; steps: Step[] }>("POST", "/assistant", {
      instruction,
    });
    setBusy(false);
    setAnswer(sent.ok ? sent.data : { error: sent.message, steps: [] });
  }

  return (
    <dialog
      ref={dialog}
      className="help-dialog command-bar"
      aria-labelledby="command-title"
      onClose={props.onClose}
    >
      <header className="help-header">
        <h2 id="command-title">Ask Gromatica</h2>
        <button type="button" className="button" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </header>

      {availability === undefined || availability.status === "loading" ? (
        <p className="muted">Checking for an assistant…</p>
      ) : !ready ? (
        <p className="empty">
          No language model is set up for this project, so the command bar is off. The administrator
          can connect one with GROMA_LLM_PROVIDER and GROMA_LLM_MODEL (see the deployment notes).
          Models can also work with Gromatica from outside, through MCP.
        </p>
      ) : editing.person === undefined ? (
        <p className="empty">
          The editor is read-only: no person is identified, so nothing can be asked.
        </p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void ask();
          }}
        >
          <label htmlFor="command-input" className="muted">
            Ask a question about the model, or say what to prepare. Changes come back as a draft{" "}
            <Term topic="change-set">change set</Term> for you to review.
          </label>
          <div className="command-row">
            <input
              id="command-input"
              className="input"
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              placeholder="e.g. Which buildings have no roof type?"
              required
              autoFocus
            />
            <button type="submit" className="button primary" disabled={busy}>
              {busy ? "Working…" : "Ask"}
            </button>
          </div>
          <p className="muted">
            Answered by {availability.data.provider} {availability.data.model}. It never commits.
          </p>
        </form>
      )}

      {answer !== undefined && (
        <section className="command-answer" aria-live="polite">
          {answer.error !== undefined && (
            <p className="import-problem" role="alert">
              {answer.error}
            </p>
          )}
          {answer.reply !== undefined && <p className="command-reply">{answer.reply}</p>}
          {answer.steps.length > 0 && (
            <ul className="command-steps muted">
              {answer.steps.map((s, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: steps never reorder.
                <li key={i}>
                  {TOOL_WORDS[s.tool] ?? s.tool}
                  {!s.ok && ` · failed: ${s.error ?? "no reason given"}`}
                </li>
              ))}
            </ul>
          )}
          {drafts.map((id) => (
            <button
              key={id}
              type="button"
              className="button primary"
              onClick={() => {
                editing.openChangeSet(id);
                dialog.current?.close();
              }}
            >
              Open the draft to review it
            </button>
          ))}
        </section>
      )}
    </dialog>
  );
}
