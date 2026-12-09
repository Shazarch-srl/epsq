import { describe, expect, it } from "vitest";
import { type DomainOperation, parseOperation } from "./operations.ts";
import { collectTextures } from "./texture.ts";
import { compensation } from "./undo.ts";

const PHOTO = "3f2c8a4e-1b6d-4c1a-9e7f-0a1b2c3d4e5f";
const OTHER = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const op = (operation: DomainOperation) => ({
  name: operation.name,
  params: operation.params as unknown as Readonly<Record<string, unknown>>,
});
const lay = (objectid: string, image?: string, theme = "Facade photos"): DomainOperation => ({
  name: "texture-surface",
  params: { objectid, theme, ...(image === undefined ? {} : { image }) },
});

describe("texture-surface", () => {
  it("parses a rectified image laid on a surface in a theme", () => {
    const parsed = parseOperation("texture-surface", {
      objectid: "wall",
      theme: "Facade photos",
      image: PHOTO,
    });
    expect(parsed).toEqual({ ok: true, value: lay("wall", PHOTO) });
  });

  it("parses a texture taken off, without an image", () => {
    expect(parseOperation("texture-surface", { objectid: "wall", theme: "Facade photos" })).toEqual(
      { ok: true, value: lay("wall") },
    );
  });

  it("refuses a theme without a name", () => {
    const parsed = parseOperation("texture-surface", {
      objectid: "wall",
      theme: " ",
      image: PHOTO,
    });
    expect(parsed.ok).toBe(false);
  });

  it("refuses an image that is not a facade image's id", () => {
    const parsed = parseOperation("texture-surface", {
      objectid: "wall",
      theme: "Facade photos",
      image: "photo.jpg",
    });
    expect(parsed.ok).toBe(false);
  });
});

describe("collectTextures", () => {
  it("keeps the last texture of each surface in each theme", () => {
    const journal = [
      lay("wall", PHOTO),
      lay("wall", OTHER),
      lay("wall", PHOTO, "Survey 2026"),
      lay("gable", PHOTO),
    ].map(op);
    expect(collectTextures(journal)).toEqual([
      { objectid: "wall", theme: "Facade photos", image: OTHER },
      { objectid: "wall", theme: "Survey 2026", image: PHOTO },
      { objectid: "gable", theme: "Facade photos", image: PHOTO },
    ]);
  });

  it("drops a surface's pending texture on a revert", () => {
    const revert: DomainOperation = {
      name: "revert-texture",
      params: { objectid: "wall", theme: "Facade photos" },
    };
    expect(collectTextures([lay("wall", PHOTO), revert].map(op))).toEqual([]);
  });
});

describe("undoing a texture", () => {
  it("drops a first texture", () => {
    const after = [lay("wall", PHOTO), ...compensation([], lay("wall", PHOTO))];
    expect(collectTextures(after.map(op))).toEqual([]);
  });

  it("brings back the texture laid before", () => {
    const before = [lay("wall", PHOTO)];
    const after = [
      ...before,
      lay("wall", OTHER),
      ...compensation(before.map(op), lay("wall", OTHER)),
    ];
    expect(collectTextures(after.map(op))).toEqual([
      { objectid: "wall", theme: "Facade photos", image: PHOTO },
    ]);
  });
});
