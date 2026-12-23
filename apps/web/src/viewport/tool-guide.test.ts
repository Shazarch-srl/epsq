import { BUILDING_CLASS, BUILDING_PARTS, type Vec3 } from "@epsq/geometry";
import { describe, expect, it } from "vitest";
import { MAKERS, type Maker } from "../makers.ts";
import type { ToolHistory } from "../tool-history.ts";
import { attention, idleClick } from "./guide-parts.ts";
import { openingsGuide } from "./openings-guide.ts";
import { builderGuide, classGuide, type DrawingContext, splitGuide } from "./tool-guide.ts";

const none = () => undefined;
const later = async () => undefined;
const building = MAKERS.find((m) => m.className === BUILDING_CLASS) as Maker;
const at: Vec3 = [0, 0, 0];
const drawing: DrawingContext = {
  typed: "",
  guides: 0,
  guideMissed: false,
  plane: undefined,
  coverage: undefined,
};

const history: ToolHistory = {
  canUndo: false,
  canRedo: false,
  undo: none,
  redo: none,
  settle: none,
  abandon: none,
};

type BuilderState = Parameters<typeof builderGuide>[0];
const builder = (patch: Partial<BuilderState>): BuilderState => ({
  stage: "drawing",
  maker: building,
  replacing: false,
  corners: [],
  problems: [],
  contactSides: [],
  sharedSide: undefined,
  rectangle: false,
  placed: 0,
  assembly: undefined,
  assemblySource: undefined,
  built: undefined,
  assembled: undefined,
  history,
  cancel: none,
  add: async () => true,
  ...patch,
});
const partOf = { root: "b1", target: { id: 1, objectid: "b1", className: BUILDING_CLASS } };
const extension = { ...partOf, parts: [], virtual: false };
const takesPart = (movesTerrainIntersectionCurve: boolean): BuilderState["assemblySource"] => ({
  status: "ok",
  data: {
    ok: true,
    snapshot: { objectid: "b1", relation: BUILDING_PARTS, version: 1, members: [], main: true },
    movesTerrainIntersectionCurve,
  },
});

describe("builderGuide", () => {
  it("asks for the first corner in the 3D view, where clicks draw", () => {
    const guide = builderGuide(builder({}), drawing);
    expect(guide).toMatchObject({
      name: "New building",
      where: "view",
      next: "Click the first corner",
      clicks: "draw",
    });
    expect(attention(guide)).toBeUndefined();
  });

  it("puts a typed length forward, with Enter to place the corner", () => {
    const guide = builderGuide(builder({ corners: [{ ecef: at, crs: at }] }), {
      ...drawing,
      typed: "5",
    });
    expect(guide.next).toBe("Next edge 5 m");
    expect(guide.keys[0]).toEqual({ keys: "Enter", does: "put the corner" });
  });

  it("asks for Y once X is typed for the first corner", () => {
    expect(builderGuide(builder({}), { ...drawing, typed: "390120.5" }).next).toBe(
      "Corner at X 390120.5, then Y",
    );
  });

  it("says over the view why a corner could not be moved", () => {
    const problems = ["Corner 2 stays where it was: Edges 1 and 3 cross."];
    const guide = builderGuide(builder({ stage: "shaping", problems }), drawing);
    expect(guide.problems).toEqual(problems);
    expect(attention(guide)).toBe("problem");
  });

  it("sends the heights to the inspector and lets Enter add a valid feature", () => {
    const guide = builderGuide(builder({ stage: "shaping", built: { ok: true } }), drawing);
    expect(guide).toMatchObject({ where: "inspector", clicks: "hold" });
    expect(guide.add).toBeDefined();
    expect(attention(guide)).toBe("inspector");
  });

  it("marks a problem and keeps Enter from adding a feature that is not valid", () => {
    const built = { ok: false, problems: ["The ridge is lower than the eaves."] } as const;
    const guide = builderGuide(builder({ stage: "shaping", built }), drawing);
    expect(guide.add).toBeUndefined();
    expect(guide.fieldProblems).toBe(1);
    expect(attention(guide)).toBe("problem");
  });
});

describe("adding a part", () => {
  it("waits, holding clicks, while it checks the building", () => {
    const guide = builderGuide(
      builder({ stage: "checking", assembly: extension, assemblySource: { status: "loading" } }),
      drawing,
    );
    expect(guide).toMatchObject({ kind: "part", where: "waiting", clicks: "hold" });
  });

  it("offers the way back to the selection when the building cannot take a part", () => {
    const guide = builderGuide(
      builder({
        stage: "checking",
        assembly: extension,
        assemblySource: { status: "ok", data: { ok: false, problem: "It has no LoD 2 solid." } },
      }),
      drawing,
    );
    expect(guide.end.name).toBe("Back to selection");
    expect(attention(guide)).toBe("problem");
  });

  it("says over the view that the terrain intersection curve moves, without asking", () => {
    const guide = builderGuide(
      builder({ assembly: extension, assemblySource: takesPart(true) }),
      drawing,
    );
    expect(guide.where).toBe("view");
    expect(guide.notes).toContain(
      "Its LoD 2 envelope and terrain intersection curve move to the first part",
    );
  });

  it("leaves the note out once the first corner is down", () => {
    const guide = builderGuide(
      builder({
        assembly: extension,
        assemblySource: takesPart(false),
        corners: [{ ecef: at, crs: at }],
      }),
      drawing,
    );
    expect(guide.notes).toEqual([]);
  });
});

describe("splitGuide", () => {
  const splitter = {
    part: { status: "ok" } as const,
    history,
    cut: [],
    drawing: true,
    pieces: undefined,
    built: undefined,
    cancel: none,
    add: later,
  };

  it("draws the cut in the 3D view", () => {
    expect(splitGuide(splitter, drawing)).toMatchObject({ where: "view", clicks: "draw" });
  });

  it("takes a typed length or coordinates for the cut, as an outline does", () => {
    const typed = { ...drawing, typed: "390120.5 5819240" };
    expect(splitGuide(splitter, typed).next).toBe("Corner at X 390120.5, Y 5819240");
  });

  it("holds clicks once the pieces are set in the inspector", () => {
    const guide = splitGuide(
      { ...splitter, drawing: false, pieces: { ok: true } as const },
      drawing,
    );
    expect(guide).toMatchObject({ where: "inspector", clicks: "hold" });
  });
});

describe("openingsGuide", () => {
  const placed: string[] = [];
  const opener = {
    target: { id: 1, objectid: "b1", className: BUILDING_CLASS },
    read: { status: "ok" } as const,
    openings: { ok: true, byWall: new Map() } as const,
    draft: undefined,
    placing: false,
    sized: false,
    corners: 0,
    built: undefined,
    place: (kind: string) => {
      placed.push(kind);
    },
    discard: none,
    cancel: none,
    add: later,
  };

  it("offers a window and a door from the 3D view, where clicks do not select", () => {
    const guide = openingsGuide(opener);
    expect(guide.clicks).toBe("hold");
    expect(guide.actions.map((a) => a.name)).toEqual(["Add a window", "Add a door"]);
    guide.actions[1]?.run();
    expect(placed).toEqual(["door"]);
  });

  it("takes clicks on the walls while placing, and Esc leaves only the opening", () => {
    const draft = { kind: "window" } as const;
    const guide = openingsGuide({ ...opener, draft, placing: true });
    expect(guide.clicks).toBe("point");
    expect(guide.end.name).toBe("Leave the window");
    expect(guide.next).toBe("Click one corner of the window on a wall");
  });
});

describe("classGuide", () => {
  const classer = { read: { status: "ok" } as const, built: undefined, cancel: none, add: later };

  it("waits, holding clicks, while it reads the surfaces", () => {
    const guide = classGuide({ ...classer, read: { status: "loading" } });
    expect(guide).toMatchObject({ where: "waiting", clicks: "hold", step: "Reading" });
  });

  it("asks for the new class in the inspector, and lets Enter add only once it is valid", () => {
    expect(classGuide(classer)).toMatchObject({ where: "inspector", add: undefined });
    const refused = classGuide({ ...classer, built: { ok: false, problems: ["no"] } });
    expect(refused).toMatchObject({ fieldProblems: 1, add: undefined });
    expect(classGuide({ ...classer, built: { ok: true } }).add).toBeDefined();
  });
});

describe("idleClick", () => {
  it("says what the tool waits for, where, and how to leave it", () => {
    const guide = builderGuide(builder({ stage: "shaping", built: { ok: true } }), drawing);
    expect(idleClick(guide)).toBe(
      "In the inspector: Set the heights and roof. Esc to cancel the new building.",
    );
  });
});
