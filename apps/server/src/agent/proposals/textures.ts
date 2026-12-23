/**
 * Textures a model lays on a wall or takes off it (ADR-0025), as the editor's texture tool
 * does: a photo given with the request or already on the wall is straightened onto the wall's
 * plane first; an image already straight is laid as it is.
 */
import { randomUUID } from "node:crypto";
import { err, ok, type Result, textureProblem } from "@epsq/core";
import type { FacadeImage } from "@epsq/db";
import {
  type ImageMap,
  type OpeningWall,
  offPlane,
  onPlane,
  openingWalls,
  type Pixels,
  type Shell3,
  straightenPhoto,
  textureMapOfPoints,
  wallPhotoMap,
} from "@epsq/geometry";
import { encodeImage, readJpeg } from "../../images.ts";
import { themesInDraft, themesStored } from "../draft-textures.ts";
import type { StraightCopy } from "../photos.ts";
import { isRecord, text } from "../tool.ts";
import type { Proposal, ProposalDeps, ProposalKind } from "./kind.ts";
import { matchedPoints, PHOTO_SCHEMA, photoOf, photoOnWall } from "./wall-photo.ts";

/** `textures`: each a wall, a theme, and the image or photo laid there, or its removal. */
export const TEXTURES: ProposalKind = {
  key: "textures",
  schema: {
    type: "array",
    description:
      "Textures laid on a wall of a current building or part, or taken off it. explain with " +
      "walls: true lists each wall's corners, its images and the themes it has a texture in. " +
      "Give a photo that came with the request, with at least four wall corners matched in it " +
      "(five or more are checked against each other), or the id of an image the wall has: EPSq " +
      "straightens a photo taken at an angle onto the wall and lays the straight copy.",
    items: {
      type: "object",
      required: ["objectid", "wall", "theme"],
      properties: {
        objectid: { type: "string", description: "The building or part." },
        wall: { type: "string", description: "The wall's objectid, as explain lists it." },
        theme: {
          type: "string",
          description: "The appearance theme, such as Facade photos: one in use if it fits.",
        },
        photo: PHOTO_SCHEMA,
        image: { type: "string", description: "Instead of photo: the id of an image on the wall." },
        remove: {
          type: "boolean",
          description: "Instead of either: take the theme's texture off the wall.",
        },
      },
    },
  },
  async propose(item, deps) {
    const image = text(item.image);
    const given = [isRecord(item.photo), image !== "", item.remove === true];
    if (given.filter(Boolean).length !== 1) {
      return err("Give one of photo, image or remove: true.");
    }
    const texture = { objectid: text(item.wall), theme: text(item.theme) };
    const problem = textureProblem(texture);
    if (problem !== undefined) return err(problem);
    const wall = await wallOf(text(item.objectid), texture.objectid, deps);
    if (!wall.ok) return wall;
    if (item.remove === true) return removal(texture, deps);
    return image === ""
      ? fromRequest(texture, item.photo, wall.value, deps)
      : fromWall(texture, image, wall.value, deps);
  },
};

type Texture = { readonly objectid: string; readonly theme: string };
/** A wall that can be textured, in the shell it is part of. */
type Wall = OpeningWall & { readonly shell: Shell3 };
type Made = Result<readonly Proposal[], string>;

/** The wall of a current building or part, as explain lists it. */
async function wallOf(
  objectid: string,
  wall: string,
  deps: ProposalDeps,
): Promise<Result<Wall, string>> {
  const current = objectid === "" ? undefined : await deps.current(objectid);
  const shell = current === undefined ? undefined : await deps.shell(current.id);
  if (shell === undefined) return err(`There is no current building or part ${objectid}.`);
  const found = openingWalls(shell).find((w) => w.objectid === wall);
  return found === undefined
    ? err(
        `${objectid} has no wall ${wall} to texture; explain with walls: true lists those it has.`,
      )
    : ok({ ...found, shell });
}

/** The theme's texture taken off the wall, or dropped from the draft that lays it. */
async function removal(texture: Texture, deps: ProposalDeps): Promise<Made> {
  const { objectid, theme } = texture;
  const stored = await deps.store.texturesOf(objectid);
  const themes = themesInDraft(stored, objectid, deps.drafted);
  if (!themes.includes(theme)) {
    return err(
      `${objectid} has no texture in the theme ${theme}` +
        (themes.length === 0 ? "." : `; it has one in ${themes.join(", ")}.`),
    );
  }
  // One only the draft laid is dropped from it: there is nothing to take off the model.
  const name = themesStored(stored, objectid).includes(theme)
    ? "texture-surface"
    : "revert-texture";
  return ok([{ name, params: texture }]);
}

/** A photo given with the request, straightened onto the wall and laid. */
function fromRequest(texture: Texture, given: unknown, wall: Wall, deps: ProposalDeps): Made {
  const photo = photoOf(given, deps.photos);
  if (!photo.ok) return photo;
  if (photo.value === undefined) {
    return err("No photo came with the request: give the image of one the wall already has.");
  }
  const matched = matchedPoints(given);
  if (!matched.ok) return matched;
  const placed = wallPhotoMap(matched.value);
  if (!placed.ok) return err(`photo: ${placed.problem}`);
  const { name, width, height, image } = photo.value;
  if (image.mediaType !== "image/jpeg") return err(notRead(name, "it is not a JPEG"));
  const copy = straightCopy({
    from: photoOnWall(photo.value, given, wall.shell, wall.objectid),
    photo: { name, width, height, bytes: Buffer.from(image.data, "base64") },
    map: placed.map,
    wall,
  });
  return copy.ok ? laid(texture, copy.value) : copy;
}

/** An image the wall already has: laid as it is when straight, or else straightened. */
async function fromWall(
  texture: Texture,
  id: string,
  wall: OpeningWall,
  deps: ProposalDeps,
): Promise<Made> {
  const image = (await deps.facades?.facadeImages(wall.objectid))?.find((i) => i.id === id);
  if (image === undefined) {
    return err(`${wall.objectid} has no image ${id}; explain with walls: true lists those it has.`);
  }
  if (textureMapOfPoints(image) !== undefined) {
    return ok([
      { name: "texture-surface", params: { ...texture, image: id }, source: image.source.id },
    ]);
  }
  if (image.mediaType !== "image/jpeg") return err(notRead(image.name, "it is not a JPEG"));
  const map = await mapOnWall(image, wall, deps);
  if (!map.ok) return map;
  const stored = await deps.facades?.facadeImage(id);
  if (stored === undefined) return err(`${image.name} was just retired from ${wall.objectid}.`);
  const { name, width, height } = image;
  const copy = straightCopy({
    from: image,
    photo: { name, width, height, bytes: stored.bytes },
    map: map.value,
    wall,
  });
  return copy.ok ? laid(texture, copy.value) : copy;
}

/** How an image the wall has lies on it, through the points it was laid by. */
async function mapOnWall(
  image: FacadeImage,
  wall: OpeningWall,
  deps: ProposalDeps,
): Promise<Result<ImageMap, string>> {
  const at = await deps.store.transform(
    image.points.map((p) => p.at),
    "to-database",
  );
  const placed = wallPhotoMap(
    image.points.flatMap((p, i) => {
      const point = at[i];
      return point === undefined ? [] : [{ image: p.image, plane: onPlane(wall.frame, point) }];
    }),
  );
  return placed.ok ? ok(placed.map) : err(`${image.name}: ${placed.problem}`);
}

const laid = (texture: Texture, straight: StraightCopy): Made =>
  ok([{ name: "texture-surface", params: { ...texture, image: straight.id }, straight }]);

/** The photo straightened onto the wall over the wall's extent, or why it cannot be. */
function straightCopy(args: {
  readonly from: StraightCopy["from"];
  readonly photo: {
    readonly name: string;
    readonly width: number;
    readonly height: number;
    readonly bytes: Uint8Array;
  };
  readonly map: ImageMap;
  readonly wall: OpeningWall;
}): Result<StraightCopy, string> {
  const { photo, wall } = args;
  const pixels = readJpeg(photo.bytes);
  if (!pixels.ok) return err(notRead(photo.name, pixels.error));
  if (!sameSize(pixels.value, photo)) {
    return err(notRead(photo.name, `it is not ${photo.width} × ${photo.height} px, as it says`));
  }
  const outline = wall.polygon.exterior.map((p) => onPlane(wall.frame, p));
  const straight = straightenPhoto(pixels.value, args.map, outline);
  if (straight === undefined) {
    return err(
      `${photo.name} cannot be straightened onto ${wall.objectid}: match its points again, ` +
        "further apart.",
    );
  }
  return ok({
    id: randomUUID(),
    from: args.from,
    wall: wall.objectid,
    image: encodeImage(straight.pixels, straight.opaque),
    width: straight.pixels.width,
    height: straight.pixels.height,
    points: straight.corners.map((c) => ({
      image: [c.image[0], c.image[1]],
      at: offPlane(wall.frame, c.plane),
    })),
  });
}

const sameSize = (a: Pick<Pixels, "width" | "height">, b: Pick<Pixels, "width" | "height">) =>
  a.width === b.width && a.height === b.height;

/** Why a photo's pixels are not read here, and who can straighten it: the editor's browser. */
const notRead = (name: string, why: string) =>
  `${name} cannot be straightened here: ${why}. The person can do it with Lay as texture, under ` +
  "Images laid on it in the wall's Inspector.";
