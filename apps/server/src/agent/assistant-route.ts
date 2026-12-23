/**
 * The assistant over HTTP: GET /assistant says whether a model answers, POST /assistant runs
 * one instruction of a conversation and streams what happens as NDJSON, one event per line:
 * `{"step": …}` for each tool the model used, then `{"reply": …}` or `{"error": …}`.
 */
import type { Result } from "@epsq/core";
import type { Hono } from "hono";
import { type WriteGuard, writer } from "../http.ts";
import type { ChatProvider } from "../model-providers.ts";
import { converse, EXCHANGES, type Exchange } from "./assistant.ts";
import type { Photo } from "./photos.ts";
import { isRecord, type Tool } from "./tool.ts";

/** One instruction as the editor sends it, read and checked. */
interface Asked {
  readonly instruction: string;
  readonly selection: readonly string[];
  readonly changeSet?: string;
  readonly photos: readonly Photo[];
  readonly history: readonly Exchange[];
}

/** Most photos a question takes, and the most base64 characters one may have (about 6 MB). */
export const PHOTOS = 4;
const PHOTO_CHARACTERS = 8_000_000;
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

/**
 * Mount the assistant. The model is read at each request, as the person may change it while
 * the server runs.
 */
export function routeAssistant(
  app: Hono,
  deps: {
    /** The model now, or why the settings name none that can be asked; undefined without one. */
    readonly model: () => Result<ChatProvider, string> | undefined;
    readonly tools: readonly Tool[];
    readonly guard: WriteGuard;
  },
) {
  const { model, tools, guard } = deps;
  app.get("/assistant", (c) => {
    const now = model();
    if (now === undefined) return c.json({ available: false });
    if (!now.ok) return c.json({ available: false, reason: now.error });
    return c.json({ available: true, provider: now.value.provider, model: now.value.model });
  });
  app.post("/assistant", async (c) => {
    const { refused } = writer(c, guard);
    if (refused !== undefined) return refused;
    const asked = readAsked(await c.req.json().catch(() => undefined));
    if (!asked.ok) return c.json({ error: asked.error }, 400);
    const now = model();
    if (!now?.ok) return c.json({ error: now?.error ?? "No language model is set up." }, 409);
    const provider = now.value;
    const stopped = new AbortController();
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async start(stream) {
        // A tool under way when the editor stopped reading still ends: its step is not sent.
        const send = (event: object) => {
          if (!stopped.signal.aborted) stream.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        };
        try {
          const answer = await converse({
            provider,
            tools,
            ...asked.value,
            onStep: (step) => send({ step }),
            signal: stopped.signal,
          });
          send(answer.ok ? { reply: answer.reply } : { error: answer.error });
        } catch (error) {
          // A fault, not a refusal: logged, and the editor stops waiting rather than for ever.
          console.error(error);
          send({ error: "The server failed while answering; its log says why." });
        }
        if (!stopped.signal.aborted) stream.close();
      },
      // The editor stopped reading: the person stopped waiting, or closed it.
      cancel: () => stopped.abort(),
    });
    return new Response(body, {
      headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" },
    });
  });
}

/** The request's instruction, selection, open draft and earlier exchanges, or what is wrong. */
export function readAsked(body: unknown): Result<Asked, string> {
  const fail = (error: string) => ({ ok: false as const, error });
  if (!isRecord(body)) return fail("Say what you want done.");
  const instruction = typeof body.instruction === "string" ? body.instruction.trim() : "";
  if (instruction === "") return fail("Say what you want done.");
  const selection = body.selection ?? [];
  if (!Array.isArray(selection) || !selection.every((id) => typeof id === "string" && id !== "")) {
    return fail("The selection lists features by objectid.");
  }
  const { changeSet } = body;
  if (changeSet !== undefined && (typeof changeSet !== "string" || changeSet === "")) {
    return fail("changeSet is the id of the change set open in the editor.");
  }
  const history = body.history ?? [];
  if (
    !Array.isArray(history) ||
    history.length > EXCHANGES ||
    !history.every(
      (e) => isRecord(e) && typeof e.question === "string" && typeof e.reply === "string",
    )
  ) {
    return fail(`history lists at most ${EXCHANGES} earlier questions with their replies.`);
  }
  const photos = readPhotos(body.photos ?? []);
  if (!photos.ok) return photos;
  return {
    ok: true,
    value: {
      instruction,
      selection,
      ...(changeSet === undefined ? {} : { changeSet }),
      photos: photos.value,
      history: history.map((e) => ({ question: e.question, reply: e.reply })),
    },
  };
}

/** The photos a question goes with, or what is wrong with them. */
function readPhotos(value: unknown): Result<readonly Photo[], string> {
  const fail = (error: string) => ({ ok: false as const, error });
  if (!Array.isArray(value) || value.length > PHOTOS) {
    return fail(`A question takes at most ${PHOTOS} photos.`);
  }
  const photos: Photo[] = [];
  for (const p of value) {
    const mediaType = isRecord(p) ? PHOTO_TYPES.find((t) => t === p.type) : undefined;
    if (
      !isRecord(p) ||
      mediaType === undefined ||
      typeof p.name !== "string" ||
      typeof p.data !== "string" ||
      !Number.isSafeInteger(p.width) ||
      !Number.isSafeInteger(p.height)
    ) {
      return fail("Each photo is a JPEG, PNG or WebP image with its name and size.");
    }
    if (p.data.length > PHOTO_CHARACTERS) return fail(`${p.name} is too large: send it smaller.`);
    photos.push({
      name: p.name,
      width: Number(p.width),
      height: Number(p.height),
      image: { mediaType, data: p.data },
    });
  }
  return { ok: true, value: photos };
}
