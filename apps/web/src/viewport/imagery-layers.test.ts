import { buildMeshBatch, type MeshBatch, type Vec3 } from "@epsq/geometry";
import * as THREE from "three";
import { expect, it } from "vitest";
import { createContactShading } from "./contact-shading.ts";
import { createImageryLayers } from "./imagery-layers.ts";
import { createLocalFrame } from "./local-frame.ts";
import { createSunPenumbra } from "./sun-penumbra.ts";
import { createTerrainLayers } from "./terrain-layers.ts";
import type { Drape } from "./viewport.ts";

const origin: Vec3 = [6378137, 0, 0];

function surface(east: number) {
  return buildMeshBatch(
    origin,
    [{ id: 1, objectid: "test", className: "test" }],
    [
      {
        feature: 0,
        className: "test",
        polygon: {
          exterior: [
            [origin[0], east, 0],
            [origin[0], east + 5, 0],
            [origin[0], east + 5, 5],
            [origin[0], east, 5],
          ],
        },
      },
    ],
  );
}

function drape(batch: MeshBatch): Drape {
  // CanvasTexture only retains the image here. The test inspects materials without WebGL.
  return {
    batch,
    uvs: new Float32Array((batch.positions.length / 3) * 2),
    image: {} as HTMLCanvasElement,
  };
}

it("fades imagery on the selected terrain and its detail, then restores each configured opacity", () => {
  const renderer = {
    capabilities: { getMaxAnisotropy: () => 1 },
    extensions: { has: () => false },
  } as unknown as THREE.WebGLRenderer;
  const scene = new THREE.Scene();
  const frame = createLocalFrame();
  frame.establish(origin);
  const terrain = createTerrainLayers({
    scene,
    frame,
    contactShading: createContactShading(renderer, scene, new THREE.PerspectiveCamera()),
    sunPenumbra: createSunPenumbra(),
    onDrawn: () => imagery.draw(),
  });
  const imagery = createImageryLayers({ scene, renderer, frame, terrain, invalidate: () => {} });
  const whole = surface(0);
  const detail = surface(10);
  const otherTerrain = surface(20);
  const plane = surface(30);
  const [wholeImage, detailImage, otherImage, planeImage, secondImage] = [
    drape(whole),
    drape(detail),
    drape(otherTerrain),
    drape(plane),
    drape(whole),
  ];
  terrain.show("selected", whole);
  terrain.show("other", otherTerrain);
  terrain.showDetail("selected", { batch: detail, centre: [origin[0], 10, 0], radius: 5 });
  imagery.show([
    { id: "map", opacity: 0.8, drapes: [wholeImage, detailImage, otherImage, planeImage] },
    { id: "second map", opacity: 0.5, drapes: [secondImage] },
  ]);
  const opacity = (image: Drape) =>
    scene.children.flatMap((object) => {
      if (
        object instanceof THREE.Mesh &&
        object.material instanceof THREE.MeshBasicMaterial &&
        object.material.map?.image === image.image
      )
        return [object.material.opacity];
      return [];
    });

  terrain.seeThrough(new Set(["selected"]));
  expect(opacity(wholeImage)).toEqual([expect.closeTo(0.36)]);
  expect(opacity(detailImage)).toEqual([expect.closeTo(0.36)]);
  expect(opacity(secondImage)).toEqual([expect.closeTo(0.225)]);
  expect(opacity(otherImage)).toEqual([0.8]);
  expect(opacity(planeImage)).toEqual([0.8]);

  terrain.seeThrough(new Set());
  expect(opacity(wholeImage)).toEqual([0.8]);
  expect(opacity(detailImage)).toEqual([0.8]);
  expect(opacity(secondImage)).toEqual([0.5]);
  imagery.dispose();
});
