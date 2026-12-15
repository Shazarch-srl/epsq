/**
 * One answer of EPSq's assistant (docs/architecture/llm-tools.md): the steps the model took,
 * listed as they come and folded once it has answered; the reply, with the features it names
 * as links; and what the person can do with it: select what a search found, save a file it
 * made, review a draft it prepared (ADR-0007).
 */
import type { FeatureQuery } from "@epsq/core";
import { MAX_OBJECTIDS } from "@epsq/core";
import { Fragment, type ReactNode, useEffect, useMemo, useState } from "react";
import { usePendingActivity } from "./activity.tsx";
import type { Member } from "./Completeness.tsx";
import { findAll } from "./FindResults.tsx";
import { Icon } from "./icons.tsx";
import { readReply, type Span } from "./reply-text.ts";

/** A file a tool made; its content is not kept once the conversation is stored. */
export interface SavedFile {
  readonly name: string;
  readonly type: string;
  readonly content?: string;
}

/** How many features a query finds, and the query, to select them. */
interface Found {
  readonly total: number;
  readonly more?: true;
  readonly query: FeatureQuery;
}

/** What the model did on the way to its answer, as the server reports it. */
export interface Step {
  readonly tool: string;
  readonly ok: boolean;
  readonly error?: string;
  readonly changeSet?: string;
  readonly found?: Found;
  /** What the model selected in the editor. */
  readonly selected?: Found;
  /**
   * How many features a geometry check read and found something in, and the query that
   * finds those.
   */
  readonly checked?: {
    readonly features: number;
    readonly withFindings: number;
    readonly flagged?: FeatureQuery;
  };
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
  /** True while the answer is still coming. */
  readonly working: boolean;
  /** The objectids selected when it was asked, which the reply may name. */
  readonly selected: readonly string[];
  readonly onSelect: (members: readonly Member[]) => void;
  readonly onGoTo: (objectid: string) => void;
  readonly onOpenDraft: (changeSet: string) => void;
}) {
  const { answer, working } = props;
  const [problem, setProblem] = useState<string>();
  const [selecting, setSelecting] = useState(false);
  usePendingActivity("Selecting what was found", selecting);
  // Features known to exist: those the tools named, and the selection the question went with.
  const named = new Set([...answer.steps.flatMap((s) => s.features ?? []), ...props.selected]);
  const drafts = [...new Set(answer.steps.flatMap((s) => s.changeSet ?? []))];
  const modelSelected = answer.steps.some((s) => s.selected !== undefined);
  const select = async (query: FeatureQuery) => {
    setSelecting(true);
    const sent = await findAll(query);
    setSelecting(false);
    if (sent.ok) props.onSelect(sent.data);
    else setProblem(`Could not select them: ${sent.message}`);
  };
  const steps = (
    <ul className="assistant-steps">
      {answer.steps.map((step, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: steps never reorder.
        <li key={i} className={step.ok ? undefined : "failed"}>
          <Icon name={step.ok ? "check" : "error"} size={14} />
          {stepText(step)}
        </li>
      ))}
    </ul>
  );
  return (
    <section className="assistant-answer" aria-busy={working}>
      <p className="assistant-answer-by">
        <Icon name="ask" size={16} /> EPSq
      </p>
      {working ? (
        <>
          {answer.steps.length > 0 && steps}
          <Progress />
        </>
      ) : (
        answer.steps.length > 0 && (
          <details className="assistant-trace">
            <summary>
              {answer.steps.length === 1 ? "1 step" : `${answer.steps.length} steps`}
              {answer.steps.some((s) => !s.ok) && ", some failed"}
            </summary>
            {steps}
          </details>
        )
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
      {answer.error !== undefined && (
        <p className="import-problem" role="alert">
          {answer.error}
        </p>
      )}
      {problem !== undefined && (
        <p className="import-problem" role="alert">
          {problem}
        </p>
      )}
      {!working && (
        <div className="assistant-actions">
          {answer.steps.map((step, i) => {
            const offer = selectionOffer(step, modelSelected);
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: steps never reorder.
              <Fragment key={i}>
                {offer !== undefined && (
                  <button
                    type="button"
                    className="button"
                    disabled={selecting}
                    onClick={() => void select(offer.query)}
                  >
                    <Icon name="select" size={16} />
                    {offer.label}
                  </button>
                )}
                {step.file?.content !== undefined && (
                  <SaveFile
                    name={step.file.name}
                    type={step.file.type}
                    content={step.file.content}
                  />
                )}
              </Fragment>
            );
          })}
          {drafts.map((id) => (
            <button
              key={id}
              type="button"
              className="button primary"
              onClick={() => props.onOpenDraft(id)}
            >
              <Icon name="draft" size={16} />
              Review the draft
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * The selection a step offers, and its button's words: what the model selected, to select
 * again; what a search found; what a check found something in, unless the model selected
 * already, so the person can always select what the answer is about.
 */
export function selectionOffer(
  step: Step,
  modelSelected: boolean,
): { readonly query: FeatureQuery; readonly label: string } | undefined {
  const found = step.selected ?? step.found;
  if (found !== undefined && found.total > 0) {
    const label =
      found.more !== undefined
        ? `Select the first ${MAX_OBJECTIDS.toLocaleString()}`
        : step.selected !== undefined
          ? found.total === 1
            ? "Select it again"
            : "Select them again"
          : found.total === 1
            ? "Select it"
            : `Select all ${found.total.toLocaleString()}`;
    return { query: found.query, label };
  }
  const { checked } = step;
  if (checked?.flagged === undefined || modelSelected) return undefined;
  const n = checked.withFindings;
  return {
    query: checked.flagged,
    label:
      n === 1 ? "Select the one with findings" : `Select the ${n.toLocaleString()} with findings`,
  };
}

/** Seconds since the question went, so a long answer is seen to be under way. */
function Progress() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="assistant-progress" role="status">
      <div className="progress-bar" aria-hidden="true" />
      <span className="muted">Working… {seconds} s</span>
    </div>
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
    <a className="button" href={href} download={name}>
      <Icon name="import" size={16} />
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
  select: "Selecting failed",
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
  if (step.checked !== undefined) {
    const { features, withFindings } = step.checked;
    return `Checked the geometry of ${features.toLocaleString()} ${features === 1 ? "feature" : "features"}: ${withFindings.toLocaleString()} with findings`;
  }
  if (step.selected !== undefined) {
    const { total } = step.selected;
    return `Selected ${total.toLocaleString()} ${total === 1 ? "feature" : "features"} in the editor`;
  }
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
