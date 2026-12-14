/**
 * One answer of EPSq's assistant (docs/architecture/llm-tools.md): the reply, with the features
 * it names as links, and the steps the model took, each with what the person can do with it:
 * select what a search found, save a file it made, open a draft it prepared (ADR-0007).
 */
import type { FeatureQuery } from "@epsq/core";
import { MAX_OBJECTIDS } from "@epsq/core";
import { Fragment, type ReactNode, useEffect, useMemo, useState } from "react";
import { usePendingActivity } from "./activity.tsx";
import type { Member } from "./Completeness.tsx";
import { findAll } from "./FindResults.tsx";
import { readReply, type Span } from "./reply-text.ts";

/** A file a tool made; its content is not kept once the conversation is stored. */
export interface SavedFile {
  readonly name: string;
  readonly type: string;
  readonly content?: string;
}

/** What the model did on the way to its answer, as the server reports it. */
export interface Step {
  readonly tool: string;
  readonly ok: boolean;
  readonly error?: string;
  readonly changeSet?: string;
  readonly found?: { readonly total: number; readonly more?: true; readonly query: FeatureQuery };
  readonly features?: readonly string[];
  readonly file?: SavedFile;
}

/** The reply or why there is none, and the steps taken so far. */
export interface Answer {
  readonly reply?: string;
  readonly error?: string;
  readonly steps: readonly Step[];
}

/** The reply, what the model did, and what the person can do with it. */
export function AnswerView(props: {
  readonly answer: Answer;
  /** The objectids selected when it was asked, which the reply may name. */
  readonly selected: readonly string[];
  readonly onSelect: (members: readonly Member[]) => void;
  readonly onGoTo: (objectid: string) => void;
  readonly onOpenDraft: (changeSet: string) => void;
}) {
  const { answer } = props;
  const [problem, setProblem] = useState<string>();
  const [selecting, setSelecting] = useState(false);
  usePendingActivity("Selecting what was found", selecting);
  // Features known to exist: those the tools named, and the selection the question went with.
  const named = new Set([...answer.steps.flatMap((s) => s.features ?? []), ...props.selected]);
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
                {step.file?.content !== undefined && (
                  <SaveFile
                    name={step.file.name}
                    type={step.file.type}
                    content={step.file.content}
                  />
                )}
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
function SaveFile(props: {
  readonly name: string;
  readonly type: string;
  readonly content: string;
}) {
  const { name, type, content } = props;
  const href = useMemo(() => URL.createObjectURL(new Blob([content], { type })), [content, type]);
  useEffect(() => () => URL.revokeObjectURL(href), [href]);
  return (
    <a className="link-button" href={href} download={name}>
      Save {name}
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
  if (step.file !== undefined) {
    // A stored conversation keeps a file's name, not the file: it can be made again.
    return step.file.content === undefined
      ? `Exported ${step.file.name}; ask again to save it`
      : `Exported ${step.file.name}`;
  }
  return DONE[step.tool] ?? `Used ${step.tool}`;
}
