/**
 * The language model check: asks the model the EPSQ_LLM_* environment variables name for one
 * word, offering it a tool as the command bar does, and prints whether it can be used as JSON
 * (`ModelReport`). The question holds nothing of any project. The exit code is 0 when it can.
 * `node apps/server/scripts/check-model.ts`
 */
import { modelFrom, modelSettingsOf } from "../src/model-settings.ts";

/** Whether the command bar can use the model, or why not. */
type ModelReport = { readonly ok: true } | { readonly ok: false; readonly error: string };

// One limit for the whole check, so that a provider that never answers is not waited for twice.
const signal = AbortSignal.timeout(60_000);
const model = modelFrom(modelSettingsOf(process.env), (input, init) =>
  fetch(input, { ...init, signal }),
);

async function check(): Promise<ModelReport> {
  if (model === undefined) return { ok: false, error: "No language model is named." };
  if (!model.ok) return model;
  const turn = await model.value.turn({
    system: "This checks a connection. Answer with the one word: ready.",
    messages: [{ role: "user", text: "Are you there?" }],
    tools: [
      {
        name: "ready",
        description: "Says that the model is ready.",
        inputSchema: { type: "object", properties: {} },
      },
    ],
  });
  if (turn.ok) {
    return turn.text === undefined && turn.calls.length === 0
      ? { ok: false, error: "The model gave no answer." }
      : { ok: true };
  }
  return {
    ok: false,
    error: signal.aborted ? "The model did not answer in a minute." : turn.error,
  };
}

const report = await check();
console.log(JSON.stringify(report));
process.exit(report.ok ? 0 : 1);
