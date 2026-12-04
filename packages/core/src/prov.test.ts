import { describe, expect, it } from "vitest";
import { type ProvChangeSet, toProvJson } from "./prov.ts";

const ada = { id: "p1", kind: "person" as const, name: "Ada" };
const model = {
  id: "m1",
  kind: "llm" as const,
  name: "test m",
  model: { provider: "test", id: "m" },
};

const changeSet: ProvChangeSet = {
  id: "cs1",
  intent: "Set roof types",
  createdAt: "2026-12-04T10:00:00.000Z",
  committedAt: "2026-12-04T11:00:00.000Z",
  author: model,
  committer: ada,
  contributors: [{ agent: model, onBehalfOf: ada }],
  sources: [{ id: "s1", kind: "survey", title: "Survey 2026", checksum: "sha256:ab" }],
  changes: [
    { objectid: "B1", previous: 10, next: 20 },
    { objectid: "B2", next: 21 },
  ],
};

describe("toProvJson", () => {
  const doc = toProvJson([changeSet]);
  const values = (relation: keyof typeof doc) => Object.values(doc[relation]);

  it("makes the change set an activity associated with its author and committer", () => {
    expect(doc.activity["gromatica:change-set/cs1"]).toMatchObject({
      "prov:label": "Set roof types",
      "prov:startTime": "2026-12-04T10:00:00.000Z",
      "prov:endTime": "2026-12-04T11:00:00.000Z",
    });
    expect(values("wasAssociatedWith").map((r) => r["prov:role"])).toEqual([
      "gromatica:author",
      "gromatica:committer",
    ]);
    expect(doc.agent["gromatica:agent/m1"]).toMatchObject({
      "prov:type": "prov:SoftwareAgent",
      "gromatica:modelId": "m",
    });
    expect(doc.agent["gromatica:agent/p1"]?.["prov:type"]).toBe("prov:Person");
  });

  it("records the model acting for the person who asked", () => {
    expect(values("actedOnBehalfOf")).toEqual([
      {
        "prov:delegate": "gromatica:agent/m1",
        "prov:responsible": "gromatica:agent/p1",
        "prov:activity": "gromatica:change-set/cs1",
      },
    ]);
  });

  it("generates new versions, invalidates replaced ones, and links revisions", () => {
    expect(values("wasGeneratedBy").map((r) => r["prov:entity"])).toEqual([
      "citydb:20",
      "citydb:21",
    ]);
    expect(values("wasInvalidatedBy").map((r) => r["prov:entity"])).toEqual(["citydb:10"]);
    expect(values("wasDerivedFrom")).toEqual([
      expect.objectContaining({
        "prov:generatedEntity": "citydb:20",
        "prov:usedEntity": "citydb:10",
        "prov:type": "prov:Revision",
      }),
    ]);
    expect(values("used")).toEqual([
      { "prov:activity": "gromatica:change-set/cs1", "prov:entity": "gromatica:source/s1" },
    ]);
    expect(doc.entity["gromatica:source/s1"]).toMatchObject({ "gromatica:checksum": "sha256:ab" });
  });
});
