/**
 * Shapes that are not in the database yet, drawn in the 3D view: features created or
 * reshaped in the open change set, and the one being shaped.
 */
import {
  buildingPartCreations,
  type ChangeSet,
  collectBuildingParts,
  collectCreations,
  collectMerges,
  collectReshapes,
  collectSplits,
  type NewFeature,
} from "@epsq/core";
import {
  BUILDING_BOUNDARY_PROPERTY,
  buildMeshBatch,
  containedFeatures,
  FILLING_PROPERTY,
  type MeshBatch,
  type Polygon,
  type Vec3,
} from "@epsq/geometry";
import { useEffect, useMemo, useState } from "react";
import { useBeginActivity } from "./activity.tsx";
import { transform } from "./crs-transform.ts";
import { type Editing, useEditing } from "./editing.tsx";

/** Draft features the Inspector can identify by object ID without reading the model. */
export function useDraftFeatures({ open, canEdit }: Pick<Editing, "open" | "canEdit">) {
  return useMemo(() => {
    const editable = canEdit ? (open?.changeSet.operations ?? []) : [];
    const created = collectCreations(editable);
    const addedParts = [...collectBuildingParts(editable).values()].flatMap((extension) => {
      const newIds = new Set(buildingPartCreations(extension).map((p) => p.objectid));
      return extension.feature.children.flatMap(({ feature }) =>
        newIds.has(feature.objectid) ? [feature] : [],
      );
    });
    const parts = new Map(
      [...[...created.values()].flatMap(containedFeatures), ...addedParts].map((part) => [
        part.objectid,
        part,
      ]),
    );
    const splitPieces = draftSplitPieces(open?.changeSet);
    return { created, parts, splitPieces };
  }, [open, canEdit]);
}

/** Split results with new object IDs. The piece retaining its ID still has a model version. */
export function draftSplitPieces(changeSet: Pick<ChangeSet, "status" | "operations"> | undefined) {
  if (changeSet?.status !== "draft" && changeSet?.status !== "validated") {
    return new Map<string, NewFeature>();
  }
  return new Map(
    [...collectSplits(changeSet.operations).values()].flatMap(({ pieces }) =>
      pieces.map((piece) => [piece.objectid, piece] as const),
    ),
  );
}

/**
 * Meshes of shapes that are not in the database yet: features created or reshaped in the open
 * change set and the one being shaped. Their corners go to Earth-centred coordinates on the
 * server, a moment after the last change.
 */
export function useDrafts(previews: readonly NewFeature[]) {
  const begin = useBeginActivity();
  const { open } = useEditing();
  const live = open?.changeSet.status === "draft" || open?.changeSet.status === "validated";
  const trees = useMemo(() => {
    // A feature being reshaped or split is drawn as its preview only.
    const shown = new Set(previews.map((p) => p.objectid));
    const operations = live ? open.changeSet.operations : [];
    const splits = [...collectSplits(operations).values()].filter(
      (s) => !shown.has(s.feature.objectid),
    );
    const created = [
      ...collectCreations(operations).values(),
      ...collectReshapes(operations).values(),
      ...splits.flatMap((s) => [s.feature, ...s.pieces]),
      ...[...collectMerges(operations).values()].map((m) => m.feature),
    ].filter((c) => !shown.has(c.objectid));
    return [...created, ...previews];
  }, [live, open, previews]);
  const [batch, setBatch] = useState<MeshBatch>();
  const [failed, setFailed] = useState<typeof trees>();
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    setFailed(undefined);
    setAttempt((n) => n + 1);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: a retry prepares the same trees.
  useEffect(() => {
    if (trees.length === 0) {
      setBatch(undefined);
      return;
    }
    const controller = new AbortController();
    const end = begin(previews.length > 0 ? "Preparing the preview" : "Loading draft geometry");
    const timer = setTimeout(async () => {
      try {
        const features: MeshBatch["features"][number][] = [];
        const register = (tree: NewFeature, parent?: number) => {
          const index = features.length;
          features.push({
            id: -(index + 1),
            objectid: tree.objectid,
            className: tree.className,
            ...(parent === undefined ? {} : { parent }),
          });
          return index;
        };
        const surfaces = trees.flatMap((tree) => {
          const root = register(tree);
          const parts = containedFeatures(tree);
          if (parts.length === 0) return drawnSurfaces(tree).map((s) => ({ ...s, feature: root }));
          // Its parts are drawn as features of their own, to be picked; its surfaces stay its own.
          const bounding = tree.children
            .filter((c) => c.property === BUILDING_BOUNDARY_PROPERTY)
            .flatMap((c) => drawnSurfaces(c.feature).map((s) => ({ ...s, feature: root })));
          return [
            ...bounding,
            ...parts.flatMap((part) => {
              const feature = register(part, root);
              return drawnSurfaces(part).map((s) => ({ ...s, feature }));
            }),
          ];
        });
        const points = surfaces.flatMap(({ polygon }) =>
          [polygon.exterior, ...(polygon.interiors ?? [])].flat(),
        );
        const ecef = points.length === 0 ? [] : await transform(points, "ecef", controller.signal);
        if (controller.signal.aborted) return;
        if (ecef === undefined || ecef.length !== points.length) {
          setFailed(trees);
          return;
        }
        let next = 0;
        const placed = surfaces.map((s) => ({
          ...s,
          polygon: {
            exterior: s.polygon.exterior.map(() => ecef[next++] as Vec3),
            interiors:
              s.polygon.interiors?.map((ring) => ring.map(() => ecef[next++] as Vec3)) ?? [],
          },
        }));
        setBatch(buildMeshBatch(ecef[0] ?? [0, 0, 0], features, placed));
        setFailed(undefined);
      } catch {
        if (!controller.signal.aborted) setFailed(trees);
      } finally {
        end();
      }
    }, 120);
    return () => {
      controller.abort();
      clearTimeout(timer);
      end();
    };
  }, [trees, begin, previews.length, attempt]);

  const drawn = useMemo(() => {
    const objectids = new Set<string>();
    for (const featureIndex of new Set(batch?.featureIndex)) {
      let feature = batch?.features[featureIndex];
      while (feature !== undefined && !objectids.has(feature.objectid)) {
        objectids.add(feature.objectid);
        feature = feature.parent === undefined ? undefined : batch?.features[feature.parent];
      }
    }
    return objectids;
  }, [batch]);
  const visible = useMemo(() => {
    const shown = new Set<string>();
    if (batch === undefined || trees.length === 0) return { batch: undefined, shown };
    const wanted = new Set(
      trees.flatMap((tree) => [
        tree.objectid,
        ...containedFeatures(tree).map((part) => part.objectid),
      ]),
    );
    const visibleFeatures = batch.features.map((feature) => wanted.has(feature.objectid));
    for (const objectid of drawn) {
      if (wanted.has(objectid)) shown.add(objectid);
    }
    // Keep the previous meshes during a refresh, except drafts that were just cancelled or removed.
    const visibleBatch = visibleFeatures.every(Boolean)
      ? batch
      : {
          ...batch,
          indices: batch.indices.filter((i) => visibleFeatures[batch.featureIndex[i] as number]),
        };
    return { batch: visibleBatch, shown };
  }, [batch, drawn, trees]);
  return { ...visible, failed: failed === trees, retry };
}

/** The middle of a created feature's extent on the map, in the database CRS. */
export function planCenter(tree: NewFeature): readonly [number, number] | undefined {
  const points = drawnSurfaces(tree).flatMap((s) => s.polygon.exterior);
  if (points.length === 0) return undefined;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}

/** The polygons to draw for a tree: its parts' surfaces, or its own geometry when it has none. */
function drawnSurfaces(tree: NewFeature): { className: string; polygon: Polygon }[] {
  // A wall's openings fill holes in it: both are drawn (ADR-0024).
  const fillings = tree.children.filter((c) => c.property === FILLING_PROPERTY);
  // Drawn at the highest level of detail it has, as stored features are (ADR-0024).
  const top = Math.max(...tree.geometries.map((g) => Number(g.lod)));
  const own = tree.geometries
    .filter((g) => Number(g.lod) === top)
    .flatMap((g) => g.geometry.polygons.map((p) => ({ className: tree.className, polygon: p })));
  const parts = tree.children
    .filter((c) => c.property !== FILLING_PROPERTY)
    .flatMap((c) => drawnSurfaces(c.feature));
  // A solid repeats its boundary surfaces: they are drawn instead.
  return [
    ...(parts.length > 0 ? parts : own),
    ...fillings.flatMap((c) => drawnSurfaces(c.feature)),
  ];
}
