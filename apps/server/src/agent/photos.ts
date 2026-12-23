/**
 * Photos a person gives with a request (ADR-0037): what the model sees, and the photo kept on
 * the wall it shows once the model has matched it there, as a facade image (ADR-0022) whose
 * source the draft cites, so the reviewer can compare the two.
 */
import { createHash } from "node:crypto";
import type { FacadeImage, FacadePoint } from "@epsq/db";
import type { MapLayerStore } from "../map-layers.ts";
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

/** Where facade images are read and stored. */
export type FacadeStore = Pick<MapLayerStore, "facadeImages" | "addFacadeImage">;

/**
 * Keep `laid` on its wall in the person's name; answers the image stored. A photo the wall
 * already has, by its checksum, is not stored twice.
 */
export async function keepPhoto(
  laid: WallPhoto,
  person: string,
  deps: {
    readonly facades: FacadeStore;
    readonly toEcef: (points: readonly FacadePoint["at"][]) => Promise<FacadePoint["at"][]>;
  },
): Promise<FacadeImage> {
  const { photo, wall } = laid;
  const bytes = Buffer.from(photo.image.data, "base64");
  const checksum = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
  const standing = (await deps.facades.facadeImages(wall)).find(
    (i) => i.source.checksum === checksum,
  );
  if (standing !== undefined) return standing;
  const at = await deps.toEcef(laid.points.map((p) => p.at));
  return deps.facades.addFacadeImage({
    name: photo.name.replace(/\.[^.]+$/, "") || photo.name,
    surface: wall,
    mediaType: photo.image.mediaType,
    image: new Uint8Array(bytes),
    width: photo.width,
    height: photo.height,
    points: laid.points.map((p, i) => {
      const placed = at[i];
      if (placed === undefined) throw new Error("a point was not transformed");
      return { image: p.image, at: placed };
    }),
    // As a photo laid by hand is recorded: a survey of what stands.
    source: { kind: "survey", title: photo.name, checksum },
    person,
  });
}
