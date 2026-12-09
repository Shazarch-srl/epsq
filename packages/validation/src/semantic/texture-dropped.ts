import type { NewFeature, StoredTexture, TextureSurfaceParams } from "@epsq/core";
import { overlapsImage, texturePolygon } from "@epsq/geometry";
import type { Finding, Rule } from "../rule.ts";

export interface TextureSubject {
  /** The new trees the change set writes over stored features, each with its top-level feature. */
  readonly trees: readonly { readonly tree: NewFeature; readonly top: string }[];
  /** The textures of those features' current versions. */
  readonly stored: readonly StoredTexture[];
  /** Textures the change set lays or takes off itself: their loss is what the person asks. */
  readonly laid: readonly TextureSurfaceParams[];
}

/**
 * A surface whose textured geometry the change set replaces keeps its texture only where the
 * commit can give the new rings coordinates (ADR-0025, decision 6): when a texture of the same
 * theme on the same top-level feature is affine in its plane, and one of the new polygons lies
 * in that plane, faces its front and reaches into the image. Otherwise the texture is dropped,
 * and the person hears it before committing: they can lay the image again or accept the loss.
 * A geometry the change set leaves alone is copied with its texture; one that ends, ends with
 * it. CityGML lets a surface go untextured (OGC 20-010, Appearance), so this is a warning.
 */
export const textureDropped: Rule<TextureSubject, Record<string, never>> = {
  id: "semantic.texture-dropped",
  version: 1,
  category: "semantic",
  severity: "warning",
  title: "A texture is dropped by the new shape",
  defaults: {},
  check(subject) {
    const laid = new Set(subject.laid.map((t) => keyOf(t.objectid, t.theme)));
    const nodes = new Map(
      subject.trees.flatMap(({ tree, top }) => nodesOf(tree).map((n) => [n.objectid, { n, top }])),
    );
    const findings = new Map<string, Finding>();
    for (const texture of subject.stored) {
      const key = keyOf(texture.surface, texture.theme);
      const found = nodes.get(texture.surface);
      if (found === undefined || laid.has(key) || findings.has(key)) continue;
      const replaced = found.n.geometries.filter((g) => g.property === texture.property);
      if (replaced.length === 0) continue;
      // The commit fits the textures of the top-level feature the surface ends up in.
      const maps = subject.stored.flatMap((s) =>
        s.top === found.top && s.theme === texture.theme && s.map !== undefined ? [s.map] : [],
      );
      const kept = replaced.some(({ geometry }) =>
        geometry.polygons.some((polygon) =>
          maps.some((map) => {
            const coordinates = texturePolygon(map, [
              polygon.exterior,
              ...(polygon.interiors ?? []),
            ]);
            return coordinates !== undefined && overlapsImage(coordinates);
          }),
        ),
      );
      if (kept) continue;
      const theme = texture.theme ?? "no theme";
      const why =
        texture.map === undefined
          ? "its texture coordinates do not follow the surface's plane, so a new shape cannot be given them"
          : maps.length === 0
            ? `${found.top} has no texture in “${theme}” to give its new shape`
            : "its new shape leaves the image's plane, faces away from it or lies beside it";
      findings.set(key, {
        ruleId: this.id,
        ruleVersion: this.version,
        severity: this.severity,
        objectid: texture.surface,
        message: `The texture in “${theme}” on ${texture.surface} is dropped at commit: ${why}. Lay its facade image on it again, or accept the loss with a reason.`,
        details: { theme: texture.theme },
      });
    }
    return [...findings.values()];
  },
};

const keyOf = (objectid: string, theme: string | null) => JSON.stringify([objectid, theme]);

const nodesOf = (tree: NewFeature): NewFeature[] => [
  tree,
  ...tree.children.flatMap((c) => nodesOf(c.feature)),
];
