/**
 * Photos a person gives with a request (ADR-0037): what the model sees, and the photo kept on
 * the wall it shows once the model has matched it there, as a facade image (ADR-0022) whose
 * source the draft cites, so the reviewer can compare the two.
 */
import { createHash } from "node:crypto";
import type { FacadeImage, FacadePoint } from "@epsq/db";
import type { EncodedImage } from "../images.ts";
import { derivedFrom, type MapLayerStore } from "../map-layers.ts";
import type { Image } from "../model-providers.ts";

/** A photo the person gives with a question: its file name, size in pixels and image. */
export interface Photo {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly image: Image;
}

/** A photo matched to the wall it shows. */
export interface WallPhoto {
  readonly photo: Photo;
  readonly wall: string;
  /** Pixels of the photo and the points of the wall they show, in the database CRS. */
  readonly points: readonly FacadePoint[];
}

/** A photo straightened onto its wall, to lay as a texture (ADR-0025). */
export interface StraightCopy {
  /** The id it is stored under, which the draft's operation names. */
  readonly id: string;
  /** The photo it is made from: one given with the request, or one already on the wall. */
  readonly from: WallPhoto | FacadeImage;
  readonly wall: string;
  readonly image: EncodedImage;
  readonly width: number;
  readonly height: number;
  /** Its corners on the wall, in the database CRS. */
  readonly points: readonly FacadePoint[];
}

/** Where facade images are read and stored. */
export type FacadeStore = Pick<MapLayerStore, "facadeImages" | "facadeImage" | "addFacadeImage">;

/** What keeping an image needs: the store, and its points Earth-centred. */
export interface KeepDeps {
  readonly facades: FacadeStore;
  readonly toEcef: (points: readonly FacadePoint["at"][]) => Promise<FacadePoint["at"][]>;
}

/**
 * Keep `laid` on its wall in the person's name; answers the image stored. A photo the wall
 * already has, by its checksum, is not stored twice.
 */
export async function keepPhoto(
  laid: WallPhoto,
  person: string,
  deps: KeepDeps,
): Promise<FacadeImage> {
  const { photo, wall } = laid;
  const bytes = Buffer.from(photo.image.data, "base64");
  const checksum = checksumOf(bytes);
  const standing = (await deps.facades.facadeImages(wall)).find(
    (i) => i.source.checksum === checksum,
  );
  if (standing !== undefined) return standing;
  return deps.facades.addFacadeImage({
    name: baseName(photo.name),
    surface: wall,
    mediaType: photo.image.mediaType,
    image: new Uint8Array(bytes),
    width: photo.width,
    height: photo.height,
    points: await earthCentred(laid.points, deps),
    // As a photo laid by hand is recorded: a survey of what stands.
    source: { kind: "survey", title: photo.name, checksum },
    person,
  });
}

/** Keep a straight copy on its wall, derived from its photo, which is kept first if it is new. */
export async function keepStraight(
  copy: StraightCopy,
  person: string,
  deps: KeepDeps,
): Promise<FacadeImage> {
  const photo = "photo" in copy.from ? await keepPhoto(copy.from, person, deps) : copy.from;
  const { bytes, mediaType, extension } = copy.image;
  const name = `${photo.name}, rectified`;
  return deps.facades.addFacadeImage({
    id: copy.id,
    name,
    surface: copy.wall,
    mediaType,
    image: bytes,
    width: copy.width,
    height: copy.height,
    points: await earthCentred(copy.points, deps),
    source: {
      title: `${name.replace(/[^\w.-]+/g, "-")}.${extension}`,
      checksum: checksumOf(bytes),
      ...derivedFrom(photo),
    },
    person,
  });
}

async function earthCentred(points: readonly FacadePoint[], deps: KeepDeps) {
  const at = await deps.toEcef(points.map((p) => p.at));
  return points.map((p, i) => {
    const placed = at[i];
    if (placed === undefined) throw new Error("a point was not transformed");
    return { image: p.image, at: placed };
  });
}

const checksumOf = (bytes: Uint8Array) =>
  `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

/** A file's name without its extension. */
const baseName = (file: string) => file.replace(/\.[^.]+$/, "") || file;
