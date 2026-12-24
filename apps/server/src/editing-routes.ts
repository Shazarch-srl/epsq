import {
  CHANGE_SET_STATUSES,
  type ChangeSetStatus,
  SOURCE_KINDS,
  type SourceKind,
} from "@epsq/core";
import type { Context, Hono } from "hono";
import type { Editing } from "./editing.ts";
import { answer, type WriteGuard, writer } from "./http.ts";
import type { Outcome } from "./transaction.ts";

/**
 * Change sets, sources, findings and history. Every write needs an identified person and a
 * database that may be written (`readOnly` says why it may not).
 */
export function routeEditing(app: Hono, editing: Editing, guard: WriteGuard) {
  const { person, readOnly } = guard;
  /** Runs `write` for the identified person with the parsed JSON body. */
  const write =
    <T>(work: (person: string, body: Record<string, unknown>, c: Context) => Promise<Outcome<T>>) =>
    async (c: Context) => {
      const { person, refused } = writer(c, guard);
      if (person === undefined) return refused;
      const body: unknown = await c.req.json().catch(() => ({}));
      const record = typeof body === "object" && body !== null && !Array.isArray(body) ? body : {};
      return answer(c, await work(person, record as Record<string, unknown>, c));
    };
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  const idOf = (c: Context) => c.req.param("id") ?? "";

  app.get("/me", (c) =>
    c.json({
      person: person === undefined ? null : { name: person },
      ...(readOnly === undefined ? {} : { readOnly }),
    }),
  );

  app.get("/sources", async (c) => answer(c, await editing.sources()));
  app.post(
    "/sources",
    write((person, body) => {
      const kind = body.kind as SourceKind;
      if (!SOURCE_KINDS.includes(kind)) {
        return Promise.resolve<Outcome<never>>({
          ok: false,
          status: 400,
          error: `kind must be one of ${SOURCE_KINDS.join(", ")}.`,
        });
      }
      const optionalText = (key: string) =>
        typeof body[key] === "string" && body[key] !== "" ? { [key]: body[key] } : {};
      const accuracy = body.accuracyMeters;
      return editing.createSource(person, {
        kind,
        title: text(body.title),
        ...optionalText("uri"),
        ...optionalText("license"),
        ...optionalText("crs"),
        ...optionalText("capturedAt"),
        ...(typeof accuracy === "number" && accuracy >= 0 ? { accuracyMeters: accuracy } : {}),
      });
    }),
  );

  app.get("/change-sets", async (c) => {
    const status = c.req.query("status") as ChangeSetStatus | undefined;
    if (status !== undefined && !CHANGE_SET_STATUSES.includes(status)) {
      return c.json({ error: `status must be one of ${CHANGE_SET_STATUSES.join(", ")}.` }, 400);
    }
    return answer(c, await editing.changeSets(status));
  });
  app.post(
    "/change-sets",
    write((person, body) => editing.create(person, text(body.intent))),
  );
  app.get("/change-sets/:id", async (c) => answer(c, await editing.changeSet(idOf(c))));
  app.get("/change-sets/:id/comparison", async (c) =>
    answer(c, await editing.comparison(idOf(c), person)),
  );
  app.post(
    "/change-sets/:id/sources",
    write((person, body, c) => editing.addSource(person, idOf(c), text(body.sourceId))),
  );
  app.post(
    "/change-sets/:id/operations",
    write((person, body, c) => editing.append(person, idOf(c), text(body.name), body.params)),
  );
  app.post(
    "/change-sets/:id/validate",
    write((person, _, c) => editing.validate(person, idOf(c))),
  );
  app.post(
    "/change-sets/:id/commit",
    write((person, _, c) => editing.commit(person, idOf(c))),
  );
  app.post(
    "/change-sets/:id/reject",
    write((person, _, c) => editing.reject(person, idOf(c))),
  );
  app.post(
    "/change-sets/:id/waive",
    write((person, body, c) => {
      const findings = Array.isArray(body.findings) ? body.findings.map(text) : [];
      return editing.waive(person, idOf(c), findings, text(body.reason));
    }),
  );

  // W3C PROV-JSON of committed change sets (docs/architecture/data-reliability.md).
  app.get("/prov", async (c) => {
    const changeSetId = c.req.query("changeSet");
    const objectid = c.req.query("objectid");
    if ((changeSetId === undefined) === (objectid === undefined)) {
      return c.json({ error: "Give either `changeSet` (an id) or `objectid`." }, 400);
    }
    return answer(
      c,
      await editing.prov(
        changeSetId === undefined ? { objectid: objectid ?? "" } : { changeSetId },
      ),
    );
  });

  app.get("/history", async (c) => {
    const objectid = c.req.query("objectid");
    if (objectid === undefined || objectid === "") {
      return c.json({ error: "Query parameter `objectid` is required." }, 400);
    }
    return answer(c, await editing.history(objectid));
  });
}
