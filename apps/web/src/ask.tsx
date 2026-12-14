/**
 * Ask EPSq (docs/architecture/llm-tools.md): a question or an instruction in words, answered by
 * the language model the person set up, which sees the selection and uses the same tools as MCP
 * clients. What it found can be selected, the features it names are links, and a change it
 * prepares is a draft change set the person opens, reviews and commits (ADR-0007).
 */
import { type FeatureQuery, MAX_OBJECTIDS } from "@epsq/core";
import { classLabel } from "@epsq/schema";
import { Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { usePendingActivity } from "./activity.tsx";
import { send } from "./api.ts";
import type { Member } from "./Completeness.tsx";
import { findAll } from "./FindResults.tsx";
import { PanelHelp, Term } from "./help.tsx";
import { Icon } from "./icons.tsx";
import { readReply, type Span } from "./reply-text.ts";

/** What the model did on the way to its answer, as the server reports it. */
interface Step {
  readonly tool: string;
  readonly ok: boolean;
  readonly error?: string;
  readonly changeSet?: string;
  readonly found?: { readonly total: number; readonly more?: true; readonly query: FeatureQuery };
  readonly features?: readonly string[];
  readonly file?: { readonly name: string; readonly type: string; readonly content: string };
}

interface Answer {
  readonly reply?: string;
  readonly error?: string;
  readonly steps: readonly Step[];
}

/** What one can ask, offered before the first question; the first asks EPSq itself. */
const EXAMPLES = [
  "What can you do?",
  "Which buildings have no roof type?",
  "Which building parts enclose more than 10,000 m³?",
];

/** Asks whose answer is about the selection, offered when there is one. */
const ABOUT_SELECTION = {
  one: "Explain the history of the selected feature",
  many: "Which of the selected features have no roof type?",
};

/** The Ask EPSq side of the command bar, asking `question` at once when there is one. */
export function Ask(props: {
  readonly question: string;
  /** The provider and model that answer, as the server names them. */
  readonly model: string;
  readonly selection: readonly Member[];
  readonly onSelect: (members: readonly Member[]) => void;
  readonly onGoTo: (objectid: string) => void;
  readonly onOpenDraft: (changeSet: string) => void;
  readonly onBack: () => void;
}) {
  const [query, setQuery] = useState(props.question);
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<Answer>();
  usePendingActivity("Waiting for the assistant", busy);
  const asked = useRef<AbortController>(undefined);
  useEffect(() => () => asked.current?.abort(), []);

  async function ask(question: string) {
    asked.current?.abort();
    const controller = new AbortController();
    asked.current = controller;
    setQuery(question);
    setBusy(true);
    setAnswer(undefined);
    const sent = await send<{ reply: string; steps: Step[] }>(
      "POST",
      "/assistant",
      { instruction: question, selection: props.selection.map((m) => m.objectid) },
      controller.signal,
    );
    if (controller.signal.aborted) return;
    setBusy(false);
    setAnswer(sent.ok ? sent.data : { error: sent.message, steps: [] });
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: the first question, asked once.
  useEffect(() => {
    if (props.question.trim() !== "") void ask(props.question);
  }, []);

  const { selection } = props;
  const examples =
    selection.length === 0
      ? EXAMPLES
      : [...EXAMPLES, selection.length === 1 ? ABOUT_SELECTION.one : ABOUT_SELECTION.many];
  return (
    <div className="ask">
      <header className="ask-header">
        <h2>
          <Icon name="ask" />
          Ask EPSq
        </h2>
        <PanelHelp topic="ask" name="Ask EPSq" />
      </header>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(query);
        }}
      >
        <label htmlFor="ask-input" className="muted">
          Ask about the model, or say what to prepare. Changes come back as a draft{" "}
          <Term topic="change-set">change set</Term> for you to review.
        </label>
        <div className="command-row">
          <input
            id="ask-input"
            className="input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. Which buildings have no roof type?"
            required
            // biome-ignore lint/a11y/noAutofocus: the person chose to ask; the question goes here.
            autoFocus
          />
          {busy ? (
            <button
              type="button"
              className="button"
              onClick={() => {
                asked.current?.abort();
                setBusy(false);
                setAnswer({
                  error:
                    "Stopped waiting. A draft it was preparing may still appear among the change sets.",
                  steps: [],
                });
              }}
            >
              Stop
            </button>
          ) : (
            <button type="submit" className="button primary">
              Ask
            </button>
          )}
          <button type="button" className="button" onClick={props.onBack}>
            Commands
          </button>
        </div>
        {selection.length > 0 && (
          <p className="ask-context muted">
            <Icon name="select" size={16} />
            With the selection: {selectionText(selection)}
          </p>
        )}
      </form>
      {busy && <Progress />}
      {!busy && answer === undefined && (
        <div className="ask-examples">
          <span className="muted">For example</span>
          {examples.map((example) => (
            <button
              key={example}
              type="button"
              className="link-button"
              onClick={() => void ask(example)}
            >
              {example}
            </button>
          ))}
        </div>
      )}
      {answer !== undefined && (
        <AnswerView
          answer={answer}
          selection={selection}
          onSelect={props.onSelect}
          onGoTo={props.onGoTo}
          onOpenDraft={props.onOpenDraft}
        />
      )}
      <p className="ask-footer muted">
        Answered by {props.model}. It prepares drafts; only you commit.
      </p>
    </div>
  );
}

/** "Building DEBE…" for one feature, "3 features" for more. */
function selectionText(selection: readonly Member[]): string {
  const [only] = selection;
  return selection.length === 1 && only !== undefined
    ? `${classLabel(only.className)} ${only.objectid}`
    : `${selection.length.toLocaleString()} features`;
}

/** Seconds since the question went, so a long answer is seen to be under way. */
function Progress() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="ask-progress" role="status">
      <div className="progress-bar" aria-hidden="true" />
      <span className="muted">
        Working for {seconds} s: it looks features up and reads them, and may prepare a draft.
        Answers take up to a minute.
      </span>
    </div>
  );
}

/** The reply, what the model did, and what the person can do with it. */
function AnswerView(props: {
  readonly answer: Answer;
  readonly selection: readonly Member[];
  readonly onSelect: (members: readonly Member[]) => void;
  readonly onGoTo: (objectid: string) => void;
  readonly onOpenDraft: (changeSet: string) => void;
}) {
  const { answer } = props;
  const [problem, setProblem] = useState<string>();
  const [selecting, setSelecting] = useState(false);
  usePendingActivity("Selecting what was found", selecting);
  // Features known to exist: those the tools named, and the selection the question went with.
  const named = new Set([
    ...answer.steps.flatMap((s) => s.features ?? []),
    ...props.selection.map((m) => m.objectid),
  ]);
  const drafts = [...new Set(answer.steps.flatMap((s) => s.changeSet ?? []))];
  const select = async (query: FeatureQuery) => {
    setSelecting(true);
    const sent = await findAll(query);
    setSelecting(false);
    if (sent.ok) props.onSelect(sent.data);
    else setProblem(`Could not select them: ${sent.message}`);
  };
  return (
    <section className="ask-answer" aria-live="polite">
      {answer.error !== undefined && (
        <p className="import-problem" role="alert">
          {answer.error}
        </p>
      )}
      {answer.reply !== undefined && (
        <div className="ask-reply">
          {readReply(answer.reply, named).map((block, i) =>
            block.kind === "paragraph" ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: a reply's blocks never reorder.
              <p key={i}>
                <Spans spans={block.spans} onGoTo={props.onGoTo} />
              </p>
            ) : (
              // biome-ignore lint/suspicious/noArrayIndexKey: as above.
              <List key={i} ordered={block.ordered}>
                {block.items.map((item, j) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: as above.
                  <li key={j}>
                    <Spans spans={item} onGoTo={props.onGoTo} />
                  </li>
                ))}
              </List>
            ),
          )}
        </div>
      )}
      {answer.steps.length > 0 && (
        <ul className="ask-steps">
          {answer.steps.map((step, i) => {
            const { found } = step;
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: steps never reorder.
              <li key={i} className={step.ok ? "muted" : undefined}>
                <span>{stepText(step)}</span>
                {found !== undefined && found.total > 0 && (
                  <button
                    type="button"
                    className="link-button"
                    disabled={selecting}
                    onClick={() => void select(found.query)}
                  >
                    {found.more !== undefined
                      ? `Select the first ${MAX_OBJECTIDS.toLocaleString()}`
                      : found.total === 1
                        ? "Select it"
                        : `Select all ${found.total.toLocaleString()}`}
                  </button>
                )}
                {step.file !== undefined && <SaveFile file={step.file} />}
              </li>
            );
          })}
        </ul>
      )}
      {problem !== undefined && (
        <p className="import-problem" role="alert">
          {problem}
        </p>
      )}
      {drafts.map((id) => (
        <button
          key={id}
          type="button"
          className="button primary"
          onClick={() => props.onOpenDraft(id)}
        >
          Open the draft to review it
        </button>
      ))}
    </section>
  );
}

/** A link that saves a file a tool made, from the answer's own data. */
function SaveFile(props: { readonly file: NonNullable<Step["file"]> }) {
  const { file } = props;
  const href = useMemo(
    () => URL.createObjectURL(new Blob([file.content], { type: file.type })),
    [file],
  );
  useEffect(() => () => URL.revokeObjectURL(href), [href]);
  return (
    <a className="link-button" href={href} download={file.name}>
      Save {file.name}
    </a>
  );
}

function List(props: { readonly ordered: boolean; readonly children: ReactNode }) {
  return props.ordered ? <ol>{props.children}</ol> : <ul>{props.children}</ul>;
}

/** A line of a reply; a feature the tools named is a link that goes to it. */
function Spans(props: { readonly spans: readonly Span[]; readonly onGoTo: (id: string) => void }) {
  return props.spans.map((span, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: a line's spans never reorder.
    <Fragment key={i}>
      {span.kind === "strong" ? (
        <strong>{span.text}</strong>
      ) : span.kind === "code" ? (
        <code>{span.text}</code>
      ) : span.kind === "feature" ? (
        <button
          type="button"
          className="link-button ask-feature"
          title={`Go to ${span.text}`}
          onClick={() => props.onGoTo(span.text)}
        >
          {span.text}
        </button>
      ) : (
        span.text
      )}
    </Fragment>
  ));
}

/** What went wrong, by tool, before the tool's own reason. */
const FAILED: Readonly<Record<string, string>> = {
  overview: "Reading the model failed",
  schema: "Reading the schema failed",
  find: "The search failed",
  explain: "Reading failed",
  aggregate: "Counting failed",
  check: "The check failed",
  export: "The export failed",
  sql: "The query failed",
  drafts: "Reading the drafts failed",
  propose: "The draft was not prepared",
  undo: "Undo failed",
  map_import: "The import was not prepared",
};

/** What a tool did, in plain words, when its answer needs no more. */
const DONE: Readonly<Record<string, string>> = {
  overview: "Read the model's overview",
  schema: "Read the schema",
  find: "Searched the model",
  aggregate: "Counted and summed up features",
  check: "Checked the model",
  sql: "Queried the database",
  drafts: "Read the drafts",
  propose: "Prepared a draft change set",
  undo: "Took back steps of the draft",
  map_import: "Prepared an import",
};

/** One step in plain words, as the person would say what was done. */
function stepText(step: Step): string {
  if (!step.ok)
    return `${FAILED[step.tool] ?? `${step.tool} failed`}: ${step.error ?? "no reason given"}`;
  if (step.found !== undefined) {
    const { total, more } = step.found;
    return `Found ${more === undefined ? "" : "more than "}${total.toLocaleString()} ${total === 1 ? "feature" : "features"}`;
  }
  const [feature] = step.features ?? [];
  if (step.tool === "explain" && feature !== undefined) return `Read ${feature}`;
  if (step.file !== undefined) return `Exported ${step.file.name}`;
  return DONE[step.tool] ?? `Used ${step.tool}`;
}
