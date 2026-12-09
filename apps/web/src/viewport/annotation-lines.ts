/**
 * Lines the view draws over everything to point at something: the area being loaded, a
 * defect in the stored data, where something not stored yet would go.
 */
import type { Vec3 } from "@epsq/geometry";
import * as THREE from "three";
import type { LocalFrame } from "./local-frame.ts";
import type { Palette } from "./viewport-palette.ts";

/** Size of a defect's corners, in pixels: a defective polygon can be a few pixels across. */
const DEFECT_CORNER_PIXELS = 4.5;

type Lines = readonly (readonly Vec3[])[];

export interface AnnotationLines {
  /** Outline the area being loaded on the ground at `ground`'s height; undefined clears it. */
  showLoading(
    area: { readonly centre: Vec3; readonly radius: number } | undefined,
    ground: THREE.Vector3,
  ): void;
  /** Outline a defect, Earth-centred lines, and frame it; empty clears it. */
  showDefect(lines: Lines): void;
  /** Outline where something would go, Earth-centred lines, and frame it; empty clears it. */
  showPlacement(lines: Lines): void;
  setPalette(palette: Palette): void;
  dispose(): void;
}

/** Annotations drawn into `scene`; `frameBox` points the camera at what they show. */
export function createAnnotationLines(options: {
  readonly scene: THREE.Scene;
  readonly frame: LocalFrame;
  readonly frameBox: (box: THREE.Box3) => void;
  readonly invalidate: () => void;
}): AnnotationLines {
  const { scene, frame, frameBox, invalidate } = options;
  // The outline of an area on its way, on the ground: where features are about to appear.
  const loadingMaterial = new THREE.LineDashedMaterial({
    dashSize: 12,
    gapSize: 8,
    depthTest: false,
    transparent: true,
    opacity: 0.6,
  });
  const loadingLine = new THREE.LineLoop(new THREE.BufferGeometry(), loadingMaterial);
  // A defect in the stored data, seen through whatever is in front of it.
  const defectMaterial = new THREE.LineBasicMaterial({ depthTest: false, transparent: true });
  const defectCornerMaterial = new THREE.PointsMaterial({
    size: DEFECT_CORNER_PIXELS,
    sizeAttenuation: false,
    depthTest: false,
    transparent: true,
  });
  const defectLines = new THREE.LineSegments(new THREE.BufferGeometry(), defectMaterial);
  const placementMaterial = new THREE.LineBasicMaterial({ depthTest: false, transparent: true });
  const placementLines = new THREE.LineSegments(new THREE.BufferGeometry(), placementMaterial);
  const defectCorners = new THREE.Points(new THREE.BufferGeometry(), defectCornerMaterial);
  for (const object of [loadingLine, placementLines, defectLines, defectCorners]) {
    object.renderOrder = 10;
    object.frustumCulled = false;
    scene.add(object);
  }
  /** Each line's segments, local. */
  const segmentsOf = (lines: Lines) =>
    lines.flatMap((line) =>
      line.slice(1).flatMap((to, i) => [frame.local(line[i] as Vec3), frame.local(to)]),
    );

  return {
    showLoading(area, ground) {
      loadingLine.geometry.dispose();
      loadingLine.geometry = new THREE.BufferGeometry();
      if (area !== undefined && frame.origin !== undefined) {
        const centre = frame.local(area.centre);
        // On the ground, the height the shown features stand on.
        centre.addScaledVector(frame.up, ground.dot(frame.up) - centre.dot(frame.up));
        const r = area.radius;
        const corners = [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].map(([e = 0, n = 0]) =>
          centre
            .clone()
            .addScaledVector(frame.east, e * r)
            .addScaledVector(frame.north, n * r),
        );
        loadingLine.geometry.setFromPoints(corners);
        loadingLine.computeLineDistances();
      }
      invalidate();
    },
    showDefect(lines) {
      for (const object of [defectLines, defectCorners]) {
        object.geometry.dispose();
        object.geometry = new THREE.BufferGeometry();
      }
      if (frame.origin !== undefined && lines.length > 0) {
        const segments = segmentsOf(lines);
        defectLines.geometry.setFromPoints(segments);
        defectCorners.geometry.setFromPoints(lines.flat().map(frame.local));
        frameBox(new THREE.Box3().setFromPoints(segments));
      }
      invalidate();
    },
    showPlacement(lines) {
      placementLines.geometry.dispose();
      placementLines.geometry = new THREE.BufferGeometry();
      if (frame.origin !== undefined && lines.length > 0) {
        const segments = segmentsOf(lines);
        placementLines.geometry.setFromPoints(segments);
        frameBox(new THREE.Box3().setFromPoints(segments));
      }
      invalidate();
    },
    setPalette(palette) {
      defectMaterial.color.copy(palette.error);
      placementMaterial.color.copy(palette.draft);
      defectCornerMaterial.color.copy(palette.error);
      loadingMaterial.color.copy(palette.selection);
    },
    dispose() {
      loadingLine.geometry.dispose();
      loadingMaterial.dispose();
    },
  };
}
