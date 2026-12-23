/**
 * A photo of a wall as the kinds of `propose` take it (ADR-0037): which of those given with the
 * request it is, and the wall's points matched in it.
 */
import { err, ok, type Result } from "@epsq/core";
import { type MatchedPoint, offPlane, openingWalls, type Shell3 } from "@epsq/geometry";
import type { Photo, WallPhoto } from "../photos.ts";
import { isRecord, list, wholeNumber } from "../tool.ts";
import { POINT_SCHEMA, points } from "./kind.ts";

/** JSON schema of a photo and the wall's points matched in it. */
export const PHOTO_SCHEMA = {
  type: "object",
  required: ["points"],
  properties: {
    number: {
      type: "integer",
      minimum: 1,
      description:
        "Which photo given with the request, by its number: EPSq keeps it on the wall, " +
        "as a source of the draft. Leave it out when the request came with none.",
    },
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
};

/** The wall points matched in the photo, as the call gives them. */
export function matchedPoints(photo: unknown): Result<MatchedPoint[], string> {
  const matched = list(isRecord(photo) ? photo.points : undefined).map((p) => {
    const pair = isRecord(p) ? points([p.wall, p.image]) : undefined;
    return pair === undefined ? undefined : ({ plane: pair[0], image: pair[1] } as MatchedPoint);
  });
  return matched.every((m) => m !== undefined)
    ? ok(matched)
    : err("photo.points each match a wall corner [x, y] to an image point [column, row].");
}

/**
 * Which of the photos given with the request the call read, to keep it; undefined when it read
 * none, or none came with the request, as through MCP.
 */
export function photoOf(
  photo: unknown,
  given: readonly Photo[],
): Result<Photo | undefined, string> {
  if (!isRecord(photo)) return ok(undefined);
  if (given.length === 0) {
    return photo.number === undefined
      ? ok(undefined)
      : err("No photo came with the request: leave photo.number out.");
  }
  const number = wholeNumber(photo.number, 1, given.length);
  return number === undefined
    ? err(
        `photo.number says which photo this is: ${given.map((p, i) => `${i + 1} for ${p.name}`).join(", ")}.`,
      )
    : ok(given[number - 1]);
}

/**
 * The photo on a wall of `shell`, by the points the call matched. The wall and the points are
 * checked before: that they are wrong here is a programmer error.
 */
export function photoOnWall(
  photo: Photo,
  matched: unknown,
  shell: Shell3,
  wall: string,
): WallPhoto {
  const frame = openingWalls(shell).find((w) => w.objectid === wall)?.frame;
  const points = matchedPoints(matched);
  if (frame === undefined || !points.ok) throw new Error(`${wall} takes no photo`);
  return {
    photo,
    wall,
    points: points.value.map(({ image, plane }) => ({
      image: [image[0], image[1]],
      at: offPlane(frame, plane),
    })),
  };
}
