/**
 * Doors and windows a model adds to a wall, moves, resizes or removes (ADR-0024), as the
 * editor's opening tool does: in metres on the wall, or read from a photo of it through points
 * of the wall matched in the photo, which rectify it (ADR-0037). The kernel cuts them into the
 * LoD 3 shell, so it stays closed and valid (ADR-0006).
 */
import { err, OPENINGS, ok, type Result } from "@epsq/core";
import {
  leavesAsCommitted,
  type MatchedPoint,
  OPENING_CLASS,
  type Opening,
  type OpeningKind,
  openingsFromPhoto,
  type PhotoOpening,
  type PlacedOpening,
  readOpenings,
  shapeOpenings,
  withOpenings,
  withoutOpenings,
} from "@epsq/geometry";
import { shellInDraft } from "../draft-shell.ts";
import { isRecord, list, problemText, text } from "../tool.ts";
import { POINT_SCHEMA, type ProposalKind, points } from "./kind.ts";

const KINDS = Object.keys(OPENING_CLASS) as OpeningKind[];
const SIZE = ["offset", "sill", "width", "height"] as const;
const METRES = { type: "number", minimum: 0 };

/** JSON schema of where an opening goes: in metres on the wall, or its corners in the photo. */
const PLACE = {
  offset: { ...METRES, description: "From the wall's left end to its left side." },
  sill: { ...METRES, description: "From the wall's base to its bottom; 0 stands on it." },
  width: METRES,
  height: METRES,
  inPhoto: {
    type: "array",
    minItems: 4,
    maxItems: 4,
    items: POINT_SCHEMA,
    description: "Instead of metres: its four corners in the photo, in pixels.",
  },
};

/** `openings`: each a wall of a current building or part, and what happens to its openings. */
export const WALL_OPENINGS: ProposalKind = {
  key: "openings",
  schema: {
    type: "array",
    description:
      "Doors and windows added to a wall of a current building or part, moved, resized or " +
      "removed; read its walls and their openings with explain and walls: true first, with " +
      "changeSet for those of the draft you add to. Give each in metres on the wall, or from " +
      "a photo of the wall by its four corners in the photo, with photo.points matching at least four " +
      "wall corners (five or more are checked against each other) to where the photo shows " +
      "them: EPSq rectifies the photo, so it may be taken at an angle. Openings the wall or " +
      "the draft already has stay unless change or remove names them.",
    items: {
      type: "object",
      required: ["objectid", "wall"],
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
            properties: { kind: { enum: KINDS }, ...PLACE },
          },
        },
        change: {
          type: "array",
          description:
            "Openings the wall has, moved or resized: only the measures that change, or " +
            "inPhoto. Each keeps its objectid, its kind and its wall; for another kind or " +
            "wall, remove it and add one.",
          items: {
            type: "object",
            required: ["objectid"],
            properties: { objectid: { type: "string" }, ...PLACE },
          },
        },
        remove: {
          type: "array",
          description: "Openings the wall has, by objectid, to remove.",
          items: { type: "string" },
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
    const drafted = shellInDraft(stored, objectid, deps.drafted);
    if (!drafted.ok) return drafted;
    const shell = drafted.value;
    const standing = readOpenings(shell);
    if (!standing.ok) return err(`${objectid}: ${problemText(standing.problems)}`);

    const asked = askedOf(item, wall, standing.openings.get(wall) ?? []);
    if (!asked.ok) return asked;
    const placed = placedOpenings(asked.value.placed, item.photo);
    if (!placed.ok) return placed;
    const set = placed.value.map((o, i) => ({
      objectid: asked.value.placed[i]?.standing?.objectid ?? `epsq-${deps.newId()}`,
      ...o,
    }));
    const { removed } = asked.value;
    const openings = withOpenings(withoutOpenings(standing.openings, removed), wall, set);
    if (leavesAsCommitted(stored, openings)) {
      return ok([{ name: "revert-reshape", params: { objectid } }]);
    }
    const shaped = shapeOpenings({
      objectid,
      className: current.className,
      shell,
      openings,
      newId: () => `epsq-${deps.newId()}`,
    });
    if (!shaped.ok) return err(`${objectid}: ${problemText(shaped.problems)}`);
    const inputs = {
      wall,
      ...(set.length === 0 ? {} : { openings: set }),
      ...(removed.length === 0 ? {} : { removed }),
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

/** An opening asked for: its place in the call, what was given, and the one it changes. */
interface Asked {
  readonly at: string;
  readonly given: Readonly<Record<string, unknown>>;
  readonly standing?: Opening;
}

/** What the item asks of the wall, whose openings now are `standing`, or what to fix in it. */
function askedOf(
  item: Readonly<Record<string, unknown>>,
  wall: string,
  standing: readonly Opening[],
): Result<{ readonly placed: readonly Asked[]; readonly removed: readonly string[] }, string> {
  const given = (key: string) =>
    list(item[key]).map((a, i) => ({ at: `${key}[${i}]`, given: isRecord(a) ? a : {} }));
  const changed = given("change").map((a) => ({
    ...a,
    standing: standing.find((o) => o.objectid === text(a.given.objectid)),
  }));
  const removed = list(item.remove).map(text);
  const added = given("add");
  if (added.length + changed.length + removed.length === 0) {
    return err("Give at least one door or window to add, change or remove.");
  }
  const named = [...changed.map((a) => text(a.given.objectid)), ...removed];
  const unknown = named.find((id) => !standing.some((o) => o.objectid === id));
  if (unknown !== undefined) {
    return err(
      `Wall ${wall} has no opening ${unknown}; explain with walls: true lists those it has, ` +
        "with changeSet those of a draft.",
    );
  }
  const twice = named.find((id, i) => named.indexOf(id) !== i);
  if (twice !== undefined) return err(`change and remove name opening ${twice} more than once.`);
  // Each names a standing opening, as just checked.
  return ok({ placed: [...(changed as Asked[]), ...added], removed });
}

/**
 * The openings asked for, in order, in metres: given so, or read from the photo. One that
 * changes a standing opening keeps its kind and the measures not given.
 */
function placedOpenings(
  asked: readonly Asked[],
  photo: unknown,
): Result<readonly PlacedOpening[], string> {
  const read: (PlacedOpening | PhotoOpening)[] = [];
  for (const { at, given, standing } of asked) {
    const kind = standing?.kind ?? KINDS.find((k) => k === given.kind);
    if (kind === undefined) return err(`${at}: kind is ${KINDS.join(" or ")}.`);
    if (given.inPhoto !== undefined) {
      const corners = points(given.inPhoto);
      if (corners === undefined) return err(`${at}: inPhoto lists corners as [x, y].`);
      read.push({ kind, corners });
      continue;
    }
    if (standing !== undefined && SIZE.every((k) => given[k] === undefined)) {
      return err(`${at}: give the offset, sill, width or height that changes, or inPhoto.`);
    }
    const size = SIZE.map((k) => given[k] ?? standing?.[k]);
    if (!size.every((n) => typeof n === "number")) {
      return err(`${at}: give offset, sill, width and height in metres, or inPhoto.`);
    }
    // Four numbers, one for each of SIZE, as just checked.
    const [offset, sill, width, height] = size as [number, number, number, number];
    read.push({ kind, offset, sill, width, height });
  }
  const seen = read.filter((o): o is PhotoOpening => "corners" in o);
  if (seen.length === 0) return ok(read as PlacedOpening[]);
  const rectified = fromPhoto(photo, seen);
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
