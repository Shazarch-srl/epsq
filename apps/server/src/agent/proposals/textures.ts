/**
 * Textures a model lays on a wall or takes off it (ADR-0025), as the editor's texture tool
 * does: from a facade image already on the wall and straight. Straightening a photo is the
 * editor's, which reads its pixels.
 */
import { err, ok, textureProblem } from "@epsq/core";
import { textureMapOfPoints } from "@epsq/geometry";
import { themesInDraft, themesStored } from "../draft-textures.ts";
import { text } from "../tool.ts";
import type { ProposalKind } from "./kind.ts";

/** `textures`: each a surface, a theme, and the image laid there or its removal. */
export const TEXTURES: ProposalKind = {
  key: "textures",
  schema: {
    type: "array",
    description:
      "Textures laid on a wall of a current feature, or taken off it. explain with walls: true " +
      "lists each wall's images and the themes it has a texture in. Only an image listed as " +
      "straight can be laid; a photo taken at an angle is straightened in the editor first, " +
      "with Lay as texture in the wall's Inspector.",
    items: {
      type: "object",
      required: ["wall", "theme"],
      properties: {
        wall: { type: "string", description: "The wall's objectid, as explain lists it." },
        theme: {
          type: "string",
          description: "The appearance theme, such as Facade photos: one in use if it fits.",
        },
        image: { type: "string", description: "The id of the straight image to lay." },
        remove: {
          type: "boolean",
          description: "Instead of image: take the theme's texture off the wall.",
        },
      },
    },
  },
  async propose(item, deps) {
    const objectid = text(item.wall);
    const theme = text(item.theme);
    const image = text(item.image);
    if ((image === "") !== (item.remove === true)) {
      return err("Give either the image to lay or remove: true.");
    }
    const params = { objectid, theme, ...(image === "" ? {} : { image }) };
    const problem = textureProblem(params);
    if (problem !== undefined) return err(problem);
    if ((await deps.current(objectid)) === undefined) {
      return err(`There is no current surface ${objectid}.`);
    }

    if (image === "") {
      const stored = await deps.store.texturesOf(objectid);
      const themes = themesInDraft(stored, objectid, deps.drafted);
      if (!themes.includes(theme)) {
        return err(
          `${objectid} has no texture in the theme ${theme}` +
            (themes.length === 0 ? "." : `; it has one in ${themes.join(", ")}.`),
        );
      }
      // One only the draft laid is dropped from it: there is nothing to take off the model.
      return themesStored(stored, objectid).includes(theme)
        ? ok([{ name: "texture-surface", params }])
        : ok([{ name: "revert-texture", params }]);
    }

    const laid = (await deps.facades?.facadeImages(objectid))?.find((i) => i.id === image);
    if (laid === undefined) {
      return err(`${objectid} has no image ${image}; explain with walls: true lists those it has.`);
    }
    if (textureMapOfPoints(laid) === undefined) {
      return err(
        `${laid.name} is a photo still to be straightened onto the wall: the person does it ` +
          `with Lay as texture under Images laid on it, in the Inspector of ${objectid}.`,
      );
    }
    return ok([{ name: "texture-surface", params, source: laid.source.id }]);
  },
};
