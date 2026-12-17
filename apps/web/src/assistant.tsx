/**
 * The Assistant tab (docs/architecture/llm-tools.md, docs/ux/guidelines.md), first beside the
 * Inspector, which shows what it selects: a conversation with the language model
 * the person set up, which sees the selection and the open draft and uses the same tools as
 * MCP clients. The thread reads like a chat: the person's questions on
 * the right, each answer below with what the model did folded away and what the person can do
 * with it; the question box stays at the bottom. Changes come back as draft change sets the
 * person reviews and commits (ADR-0007).
 */
import { classLabel } from "@epsq/schema";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useResource } from "./api.ts";
import { AnswerView } from "./ask.tsx";
import { AllRequests, FeaturedRequests, nextBlank, type Request } from "./assistant-requests.tsx";
import type { Member } from "./Completeness.tsx";
import type { AskContext, Conversation } from "./conversation.ts";
import { SETTINGS_URL } from "./desktop-types.ts";
import { useEditing } from "./editing.tsx";
import { Term } from "./help.tsx";
import { Icon } from "./icons.tsx";
import { PastConversations, RecentConversations } from "./past-conversations.tsx";
import { type AttachedPhoto, attachPhoto } from "./photo-attachment.ts";

/** Most photos one question takes, as the server reads them. */
const PHOTOS = 4;

interface Availability {
  readonly available: boolean;
  readonly reason?: string;
  readonly provider?: string;
  readonly model?: string;
}

/** The Assistant panel's content: the conversation, and where to ask. */
export function AssistantPanel(props: {
  readonly conversation: Conversation;
  readonly context: AskContext;
  readonly onSelect: (members: readonly Member[]) => void;
  readonly onGoTo: (objectid: string) => void;
  readonly onOpenDraft: (changeSet: string) => void;
  /** Whether the tab is in sight, so a reply that came while it was not is in view on return. */
  readonly shown: boolean;
}) {
  const { conversation, context } = props;
  const editing = useEditing();
  const availability = useResource<Availability>("/assistant", "Checking for a language model");
  const [question, setQuestion] = useState("");
  const [photos, setPhotos] = useState<readonly AttachedPhoto[]>([]);
  const [photoProblem, setPhotoProblem] = useState<string>();
  const picker = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  /** What shows in place of the conversation: past ones, or requests to start from. */
  const [instead, setInstead] = useState<"past" | "requests">();
  const end = useRef<HTMLDivElement>(null);
  const latest = conversation.exchanges.at(-1)?.answer;
  // biome-ignore lint/correctness/useExhaustiveDependencies: follows each new step or reply, and is there when the tab comes back.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [latest, props.shown]);

  const ready = availability?.status === "ok" && availability.data.available;
  const unavailable =
    editing.readOnly !== undefined
      ? `Read-only: ${editing.readOnly}`
      : availability?.status === "error"
        ? `Could not reach the assistant: ${availability.message}`
        : availability?.status === "ok" && !ready
          ? (availability.data.reason ?? "No language model is set up.")
          : undefined;
  const ask = (words: string) => {
    if (words.trim() === "" || !ready || conversation.busy) return;
    conversation.ask(words.trim(), context, photos);
    setQuestion("");
    setPhotos([]);
  };
  /** Attaches the photos among `files`, up to as many as a question takes. */
  const attach = async (files: readonly File[]) => {
    setPhotoProblem(undefined);
    const read = await Promise.all(files.map(attachPhoto));
    const failed = read.find((r) => !r.ok);
    if (failed !== undefined && !failed.ok) setPhotoProblem(failed.message);
    const added = read.flatMap((r) => (r.ok ? [r.photo] : []));
    if (photos.length + added.length > PHOTOS) {
      setPhotoProblem(`A question takes at most ${PHOTOS} photos.`);
    }
    setPhotos((now) => [...now, ...added].slice(0, PHOTOS));
  };
  /** Asks `request`, or puts it in the box with its first blank selected, and a photo asked for. */
  const start = (request: Request) => {
    setInstead(undefined);
    if (request.start === "ask") return ask(request.words);
    setQuestion(request.words);
    if (request.start === "photo") picker.current?.click();
    const blank = nextBlank(request.words);
    // Once the box holds the words.
    requestAnimationFrame(() => {
      box.current?.focus();
      if (blank !== undefined) box.current?.setSelectionRange(...blank);
    });
  };
  const last = conversation.exchanges.length - 1;
  const reopen = (id: string) => {
    conversation.reopen(id);
    setInstead(undefined);
  };
  const showing = (view: "past" | "requests") => setInstead(instead === view ? undefined : view);

  return (
    <div className="assistant">
      <div className="assistant-thread" role="log" aria-label="Conversation">
        {instead === "past" ? (
          <PastConversations
            past={conversation.past}
            onReopen={reopen}
            onForget={conversation.forget}
          />
        ) : instead === "requests" ? (
          <AllRequests onStart={start} />
        ) : conversation.exchanges.length === 0 ? (
          <Welcome>
            {ready && <FeaturedRequests onStart={start} onMore={() => setInstead("requests")} />}
            <RecentConversations past={conversation.past} onReopen={reopen} />
          </Welcome>
        ) : (
          conversation.exchanges.map((exchange, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: exchanges are only appended.
            <article key={i} className="assistant-exchange">
              <p className="assistant-question">
                {exchange.question}
                {exchange.photos?.map((name) => (
                  <span key={name} className="assistant-question-photo">
                    <Icon name="attach" size={14} />
                    {name}
                  </span>
                ))}
              </p>
              <AnswerView
                answer={exchange.answer}
                working={conversation.busy && i === last}
                selected={exchange.selected}
                onSelect={props.onSelect}
                onGoTo={props.onGoTo}
                onOpenDraft={props.onOpenDraft}
              />
            </article>
          ))
        )}
        <div ref={end} />
      </div>
      {unavailable !== undefined && (
        <p className="import-problem" role="status">
          {unavailable}{" "}
          {editing.readOnly === undefined && window.location.protocol === "epsq:" && (
            <a href={SETTINGS_URL} target="_blank" rel="noreferrer">
              Set up a language model
            </a>
          )}
        </p>
      )}
      <form
        className="assistant-composer"
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
        onDragOver={(e) => {
          if (ready && e.dataTransfer.types.includes("Files")) e.preventDefault();
        }}
        onDrop={(e) => {
          if (!ready) return;
          e.preventDefault();
          void attach([...e.dataTransfer.files]);
        }}
      >
        {photos.length > 0 && (
          <ul className="assistant-photos" aria-label="Photos given with the question">
            {photos.map((photo, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the same photo may be given twice.
              <li key={i}>
                <img src={photo.preview} alt={photo.name} title={photo.name} />
                <button
                  type="button"
                  className="assistant-photo-remove"
                  aria-label={`Remove ${photo.name}`}
                  title="Remove"
                  onClick={() => setPhotos(photos.filter((_, j) => j !== i))}
                >
                  <Icon name="close" size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {photoProblem !== undefined && (
          <p className="import-problem" role="status">
            {photoProblem}
          </p>
        )}
        <div className="assistant-input">
          <textarea
            ref={box}
            aria-label="Ask the assistant"
            rows={2}
            value={question}
            disabled={!ready}
            onChange={(e) => setQuestion(e.target.value)}
            onPaste={(e) => {
              const files = [...e.clipboardData.files];
              if (files.length === 0) return;
              e.preventDefault();
              void attach(files);
            }}
            onKeyDown={(e) => {
              // Tab goes from one [blank] of a request to the next, then on as usual.
              const blank =
                e.key === "Tab" && !e.shiftKey
                  ? nextBlank(question, e.currentTarget.selectionEnd)
                  : undefined;
              if (blank !== undefined) {
                e.preventDefault();
                e.currentTarget.setSelectionRange(...blank);
              }
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                ask(question);
              }
            }}
            placeholder={
              conversation.exchanges.length === 0
                ? "Ask about the model, or say what to prepare"
                : "Ask a follow-up"
            }
          />
          {conversation.busy ? (
            <button
              type="button"
              className="assistant-send"
              aria-label="Stop"
              title="Stop"
              onClick={conversation.stop}
            >
              <Icon name="stop" size={18} />
            </button>
          ) : (
            <button
              type="submit"
              className="assistant-send primary"
              aria-label="Ask"
              title="Ask (Enter; Shift+Enter for a new line)"
              disabled={!ready || question.trim() === ""}
            >
              <Icon name="send" size={18} />
            </button>
          )}
        </div>
        <div className="assistant-toolbar">
          <Context context={context} />
          <input
            ref={picker}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            hidden
            onChange={(e) => {
              void attach([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            className="panel-help"
            aria-label="Attach a photo"
            title="Attach a photo, such as of a facade to put its doors and windows in (or paste or drop it)"
            disabled={!ready || photos.length >= PHOTOS}
            onClick={() => picker.current?.click()}
          >
            <Icon name="attach" size={18} />
          </button>
          <button
            type="button"
            className="panel-help"
            aria-label="Requests to start from"
            title="Requests to start from: what the assistant can do"
            aria-pressed={instead === "requests"}
            disabled={!ready}
            onClick={() => showing("requests")}
          >
            <Icon name="requests" size={18} />
          </button>
          <button
            type="button"
            className="panel-help"
            aria-label="Past conversations"
            title="Past conversations"
            aria-pressed={instead === "past"}
            disabled={instead !== "past" && conversation.past.length === 0}
            onClick={() => showing("past")}
          >
            <Icon name="history" size={18} />
          </button>
          <button
            type="button"
            className="panel-help"
            aria-label="New conversation"
            title="New conversation: this one goes to the past conversations"
            disabled={conversation.exchanges.length === 0}
            onClick={() => {
              conversation.startNew();
              setInstead(undefined);
            }}
          >
            <Icon name="new" size={18} />
          </button>
        </div>
        <p className="assistant-footer muted">
          {availability?.status === "ok" && ready
            ? `${availability.data.provider} ${availability.data.model} · `
            : ""}
          It prepares drafts; only you commit.
          {!conversation.saved && " Your browser could not keep this conversation for next time."}
        </p>
      </form>
    </div>
  );
}

/** Before the first question: what the assistant is for, and requests to start from. */
function Welcome(props: {
  /** The requests to start from and the latest past conversations. */
  readonly children: ReactNode;
}) {
  return (
    <div className="assistant-welcome">
      <Icon name="ask" size={28} />
      <h3>Ask about your city model</h3>
      <p className="muted">
        Find, count, check and export features, select them, or say what to prepare, also from a
        photo: changes come back as a draft <Term topic="change-set">change set</Term> for you to
        review.
      </p>
      {props.children}
    </div>
  );
}

/** What the next question goes with: the selection, and the draft open in the editor. */
function Context(props: { readonly context: AskContext }) {
  const { selection, changeSet } = props.context;
  const [only] = selection;
  return (
    <ul className="assistant-context" aria-label="The question goes with">
      {selection.length > 0 && (
        <li title="The assistant sees what is selected">
          <Icon name="select" size={14} />
          {selection.length === 1 && only !== undefined
            ? `${classLabel(only.className)} ${only.objectid}`
            : `${selection.length.toLocaleString()} selected`}
        </li>
      )}
      {changeSet !== undefined && (
        <li title="Changes the assistant prepares can go into the draft open in the editor">
          <Icon name="draft" size={14} />
          Open draft
        </li>
      )}
    </ul>
  );
}
