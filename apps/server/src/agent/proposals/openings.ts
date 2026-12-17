/**
 * Doors and windows a model adds to a wall (ADR-0024), as the editor's opening tool adds them:
 * in metres on the wall, or read from a photo of it through points of the wall matched in
 * the photo, which rectify it (ADR-0037). The kernel cuts them into the LoD 3 shell, so it
 * stays closed and valid (ADR-0006).
 */
import { err, OPENINGS, ok, pendingReshape, type Result } from "@epsq/core";
import {
  type MatchedPoint,
  OPENING_CLASS,
  type OpeningKind,
  openingsFromPhoto,
  type PhotoOpening,
  type PlacedOpening,
  pendingShell,
  readOpenings,
  shapeOpenings,
} from "@epsq/geometry";
import { isRecord, list, text } from "../tool.ts";
import { POINT_SCHEMA, type ProposalKind, points } from "./kind.ts";

const KINDS = Object.keys(OPENING_CLASS) as OpeningKind[];
const SIZE = ["offset", "sill", "width", "height"] as const;
const METRES = { type: "number", minimum: 0 };

/** `openings`: each a wall of a current building or part, and the doors and windows it gets. */
export const WALL_OPENINGS: ProposalKind = {
  key: "openings",
  schema: {
    type: "array",
    description:
      "Doors and windows added to a wall of a current building or part; read its walls with " +
      "explain and walls: true first. Give each in metres on the wall, or from a photo of " +
      "the wall by its four corners in the photo, with photo.points matching at least four " +
      "wall corners (five or more are checked against each other) to where the photo shows " +
      "them: EPSq rectifies the photo, so it may be taken at an angle. Openings the wall or " +
      "the draft already has stay.",
    items: {
      type: "object",
      required: ["objectid", "wall", "add"],
      properties: {
        objectid: { type: "string", description: "The building or part." },
        wall: { type: "string", description: "The wall's objectid, as explain lists it." },
        photo: {
          type: "object",
          required: ["points"],
          properties: {
            points: {
              type: "array",
              minItems: 4,
              items: {
                type: "object",
                required: ["wall", "image"],
                properties: {
                  wall: {
                    ...POINT_SCHEMA,
                    description: "A wall corner [x, y] as explain lists it.",
                  },
                  image: {
                    ...POINT_SCHEMA,
                    description: "Where the photo shows it: [column, row] in pixels from top left.",
                  },
                },
              },
            },
          },
        },
        add: {
          type: "array",
          items: {
            type: "object",
            required: ["kind"],
            properties: {
              kind: { enum: KINDS },
              offset: { ...METRES, description: "From the wall's left end to its left side." },
              sill: {
                ...METRES,
                description: "From the wall's base to its bottom; 0 stands on it.",
              },
              width: METRES,
              height: METRES,
              inPhoto: {
                type: "array",
                minItems: 4,
                maxItems: 4,
                items: POINT_SCHEMA,
                description: "Instead of metres: its four corners in the photo, in pixels.",
              },
            },
          },
        },
      },
    },
  },
  async propose(item, deps) {
    const objectid = text(item.objectid);
    const wall = text(item.wall);
    const current = objectid === "" ? undefined : await deps.current(objectid);
    const stored = current === undefined ? undefined : await deps.shell(current.id);
    if (current === undefined || stored === undefined) {
      return err(`There is no current building or part ${objectid}.`);
    }
    const pending = pendingReshape(deps.drafted, objectid, OPENINGS.tool);
    if (pending === "other") {
      return err(`${objectid}: the draft already reshapes it another way; undo that step first.`);
    }
    const shell = pending === undefined ? stored : pendingShell(stored, pending);
    const standing = readOpenings(shell);
    if (!standing.ok) return err(`${objectid}: ${messages(standing.problems)}`);

    const placed = placedOpenings(item);
    if (!placed.ok) return placed;
    const added = placed.value.map((o) => ({ objectid: `epsq-${deps.newId()}`, ...o }));
    const byWall = new Map(standing.openings);
    byWall.set(wall, [...(byWall.get(wall) ?? []), ...added]);
    const shaped = shapeOpenings({
      objectid,
      className: current.className,
      shell,
      openings: byWall,
      newId: () => `epsq-${deps.newId()}`,
    });
    if (!shaped.ok) return err(`${objectid}: ${messages(shaped.problems)}`);
    const inputs = {
      wall,
      openings: added,
      ...(isRecord(item.photo) ? { photo: item.photo } : {}),
    };
    return ok([
      {
        name: "reshape-feature",
        params: { feature: shaped.feature, generator: { ...OPENINGS, inputs } },
      },
    ]);
  },
};

/** The openings `item.add` asks for, in metres: given so, or read from the photo. */
function placedOpenings(
  item: Readonly<Record<string, unknown>>,
): Result<readonly PlacedOpening[], string> {
  const asked = list(item.add).map((a) => (isRecord(a) ? a : {}));
  if (asked.length === 0) return err("add lists at least one door or window.");
  const read: (PlacedOpening | PhotoOpening)[] = [];
  for (const [i, a] of asked.entries()) {
    const kind = KINDS.find((k) => k === a.kind);
    if (kind === undefined) return err(`add[${i}]: kind is ${KINDS.join(" or ")}.`);
    if (a.inPhoto !== undefined) {
      const corners = points(a.inPhoto);
      if (corners === undefined) return err(`add[${i}]: inPhoto lists corners as [x, y].`);
      read.push({ kind, corners });
      continue;
    }
    const [offset, sill, width, height] = SIZE.map((k) => a[k]);
    if (
      typeof offset !== "number" ||
      typeof sill !== "number" ||
      typeof width !== "number" ||
      typeof height !== "number"
    ) {
      return err(`add[${i}]: give offset, sill, width and height in metres, or inPhoto.`);
    }
    read.push({ kind, offset, sill, width, height });
  }
  const seen = read.filter((o): o is PhotoOpening => "corners" in o);
  if (seen.length === 0) return ok(read as PlacedOpening[]);
  const rectified = fromPhoto(item.photo, seen);
  if (!rectified.ok) return rectified;
  // The photo's openings come back in the order given, one for each.
  const onWall = [...rectified.value];
  return ok(read.map((o) => ("corners" in o ? (onWall.shift() as PlacedOpening) : o)));
}

/** The openings seen in the photo, on the wall, through its matched points. */
function fromPhoto(photo: unknown, openings: readonly PhotoOpening[]) {
  const matched = list(isRecord(photo) ? photo.points : undefined).map((p) => {
    const pair = isRecord(p) ? points([p.wall, p.image]) : undefined;
    return pair === undefined ? undefined : ({ plane: pair[0], image: pair[1] } as MatchedPoint);
  });
  if (!matched.every((m): m is MatchedPoint => m !== undefined)) {
    return err("photo.points each match a wall corner [x, y] to an image point [column, row].");
  }
  const read = openingsFromPhoto({ points: matched, openings });
  return read.ok ? ok(read.openings) : err(`photo: ${read.problem}`);
}

const messages = (problems: readonly { readonly message: string }[]) =>
  [...new Set(problems.map((p) => p.message))].join(" ");
