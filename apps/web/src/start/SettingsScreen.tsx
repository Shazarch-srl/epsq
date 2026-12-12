/**
 * EPSq Desktop's Settings window: what holds for the person in every project (ADR-0034). A
 * project's own settings are beside it on the start screen.
 */
import { useCallback, useEffect, useState } from "react";
import type { DesktopBridge, SettingsState } from "../desktop-types.ts";
import { LanguageModelSection } from "./LanguageModelSection.tsx";

/** The settings, on the shell's bridge. */
export function SettingsScreen(props: { readonly bridge: DesktopBridge }) {
  const { bridge } = props;
  const [state, setState] = useState<SettingsState>();
  const [problem, setProblem] = useState<string>();

  const load = useCallback(() => {
    setProblem(undefined);
    bridge.settings().then(setState, (error: unknown) => setProblem(String(error)));
  }, [bridge]);
  useEffect(load, [load]);
  useEffect(() => {
    document.title = "Settings";
  }, []);

  return (
    <main className="start">
      <h1 className="start-title">Settings</h1>
      {problem !== undefined && (
        <div className="error-state" role="alert">
          <p>Your settings could not be read: {problem}</p>
          <button type="button" className="button" onClick={load}>
            Try again
          </button>
        </div>
      )}
      {state === undefined ? (
        problem === undefined && <p className="support">Reading your settings…</p>
      ) : (
        <LanguageModelSection bridge={bridge} state={state} onChanged={load} />
      )}
    </main>
  );
}
