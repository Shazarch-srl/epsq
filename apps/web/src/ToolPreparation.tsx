import type { ReactNode } from "react";
import type { Resource } from "./api.ts";
import { usePublishCommands } from "./commands.tsx";
import { ErrorState } from "./states.tsx";

type Eligibility = { readonly ok: true } | { readonly ok: false; readonly problem: string };

/**
 * While a tool checks the selection before it starts: the check, a failed read with a retry,
 * or what blocks it with a way back to the selection. An eligible selection shows nothing:
 * the tool goes on to its first step.
 */
export function ToolPreparation(props: {
  readonly source: Resource<Eligibility> | undefined;
  readonly checking: string;
  readonly blockedDetails: ReactNode;
  readonly onCancel: () => void;
}) {
  const { source } = props;
  const blocked = source?.status === "ok" && !source.data.ok;
  usePublishCommands(
    "tool-preparation",
    source?.status === "error" ? [{ name: "Try again", run: source.retry }] : [],
  );

  return (
    <>
      {(source === undefined || source.status === "loading") && (
        <p className="muted" role="status">
          {props.checking}
        </p>
      )}
      {source?.status === "error" && (
        <ErrorState
          what="the geometry for this tool"
          message={source.message}
          retry={source.retry}
        />
      )}
      {source?.status === "ok" && !source.data.ok && (
        <>
          <p className="bar-problem" role="alert">
            {source.data.problem}
          </p>
          {props.blockedDetails}
        </>
      )}
      <div className="editor-actions">
        <button type="button" className="link-button" onClick={props.onCancel}>
          {blocked ? "Back to selection" : "Cancel"}
        </button>
      </div>
    </>
  );
}
