/**
 * The 3D view's backdrop (docs/ux/guidelines.md, "The 3D view"): a soft sky and sun with its
 * shadows, and a ground with a grid under the model that fades into the horizon.
 */
import * as THREE from "three";
import { CONTACT_LAYER, type createContactShading } from "./contact-shading.ts";
import type { LocalFrame } from "./local-frame.ts";
import type { createSunPenumbra } from "./sun-penumbra.ts";
import type { ViewAppearance } from "./viewport.ts";
import type { Palette } from "./viewport-palette.ts";

const GROUND_SIZE = 100_000;
const GRID_SIZE = 4000;
const GRID_STEP = 50;
const SHADOW_MAP_SIZE = 2048;
const SUN_DISTANCE = 2000;

export interface SceneBackdrop {
  /** The ground, laid under the model; hidden until there is one. */
  readonly ground: THREE.Group;
  readonly sun: THREE.DirectionalLight;
  /** Aim the sun and lay the ground in the frame just fixed, and add them to the scene. */
  establish(): void;
  setPalette(palette: Palette): void;
  setAppearance(appearance: ViewAppearance): void;
  /** Fog that starts and ends further away the further the camera is from what it looks at. */
  fadeFrom(distance: number): void;
  /** Keep shadow detail near the view and reuse the map through small camera movements. */
  fitShadows(camera: THREE.PerspectiveCamera, target: THREE.Vector3): void;
  /** Lay the ground under the lowest point of `positions` drawn at `offset`, centred on `center`. */
  placeGround(positions: Float32Array, offset: THREE.Vector3, center: THREE.Vector3): void;
  dispose(): void;
}

/** A backdrop for `scene`, in the colours and appearance given. */
export function createSceneBackdrop(options: {
  readonly scene: THREE.Scene;
  readonly renderer: THREE.WebGLRenderer;
  readonly frame: LocalFrame;
  readonly contactShading: ReturnType<typeof createContactShading>;
  readonly sunPenumbra: ReturnType<typeof createSunPenumbra>;
  readonly palette: Palette;
  readonly appearance: ViewAppearance;
}): SceneBackdrop {
  const { scene, renderer, frame, contactShading, sunPenumbra } = options;
  let { palette, appearance } = options;
  // The ground is a backdrop: drawn first, never hiding a building that sits below it.
  const groundMaterial = new THREE.MeshBasicMaterial({ depthWrite: false });
  const groundShadows = new THREE.ShadowMaterial({ opacity: 0.44, depthWrite: false });
  contactShading.receive(groundMaterial);
  sunPenumbra.receive(groundShadows);
  const sky = new THREE.HemisphereLight(0xffffff, 0xffffff, 1.6);
  const sun = new THREE.DirectionalLight(0xffffff, 1.7);
  sun.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
  sun.shadow.camera.far = 2 * SUN_DISTANCE;
  sun.shadow.intensity = 0.82;
  const sunOffset = new THREE.Vector3();
  let shadowReach = 0;
  scene.fog = new THREE.Fog(0xffffff, 1, 2);

  const ground = new THREE.Group();
  const groundPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE).rotateX(-Math.PI / 2),
    groundMaterial,
  );
  groundPlane.renderOrder = -2;
  groundPlane.layers.enable(CONTACT_LAYER);
  const shadowPlane = new THREE.Mesh(groundPlane.geometry, groundShadows);
  shadowPlane.receiveShadow = true;
  shadowPlane.renderOrder = -2;
  shadowPlane.position.y = -0.02;
  const grid = makeGrid();
  grid.renderOrder = -1;
  ground.add(groundPlane, shadowPlane, grid);
  ground.visible = false;

  const aimSun = () => {
    // Raking daylight in Shaded makes changes of height and setbacks easier to see.
    sunOffset
      .copy(frame.up)
      .multiplyScalar(appearance.rendering === "shaded" ? 0.52 : 0.8)
      .addScaledVector(frame.north, -0.5)
      .addScaledVector(frame.east, -0.35)
      .setLength(SUN_DISTANCE);
    sun.position.copy(sun.target.position).add(sunOffset);
  };

  const backdrop: SceneBackdrop = {
    ground,
    sun,
    establish() {
      aimSun();
      sky.position.copy(frame.up);
      // The grid and plane lie in their own XZ plane: x east, y up, z south.
      ground.quaternion.setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(frame.east, frame.up, frame.north.clone().negate()),
      );
      scene.add(sun, sun.target, sky, ground);
    },
    setPalette(next) {
      palette = next;
      scene.background = palette.background;
      scene.fog?.color.copy(palette.background);
      groundMaterial.color.copy(palette.ground);
      grid.material.color.copy(palette.grid);
      sky.color.copy(palette.background).lerp(new THREE.Color(0xffffff), 0.6);
      sky.groundColor.copy(palette.groundLight);
      if (appearance.rendering === "shaded") sun.color.copy(palette.sunlight);
    },
    setAppearance(next) {
      appearance = next;
      const shaded = appearance.rendering === "shaded";
      if (sun.castShadow !== shaded) {
        sun.castShadow = shaded;
        renderer.shadowMap.needsUpdate = shaded;
        if (frame.origin !== undefined) aimSun();
        if (!shaded) {
          sun.shadow.dispose();
          sun.shadow.map = null;
          contactShading.dispose();
        }
      }
      if (shaded) sun.color.copy(palette.sunlight);
      else sun.color.setScalar(1);
      sun.intensity = shaded ? 2.25 : 1.7;
      sky.intensity = shaded ? 1.55 : 1.6;
      shadowPlane.visible = shaded;
      grid.visible = appearance.grid;
    },
    fadeFrom(distance) {
      if (scene.fog instanceof THREE.Fog) {
        scene.fog.near = distance * 2.5;
        scene.fog.far = distance * 10 + 1500;
      }
    },
    fitShadows(camera, target) {
      if (!sun.castShadow) return;
      const distance = camera.position.distanceTo(target);
      const reach = THREE.MathUtils.clamp(distance * Math.max(1, camera.aspect), 24, 1600);
      if (
        reach >= shadowReach * 0.8 &&
        reach <= shadowReach * 1.25 &&
        sun.target.position.distanceTo(target) <= shadowReach * 0.25
      ) {
        return;
      }
      shadowReach = reach;
      sun.target.position.copy(target);
      sun.position.copy(target).add(sunOffset);
      const shadowCamera = sun.shadow.camera;
      shadowCamera.left = shadowCamera.bottom = -reach;
      shadowCamera.right = shadowCamera.top = reach;
      shadowCamera.updateProjectionMatrix();
      sunPenumbra.fit(sun.shadow);
      renderer.shadowMap.needsUpdate = true;
    },
    placeGround(positions, offset, center) {
      let lowest = Number.POSITIVE_INFINITY;
      const point = new THREE.Vector3();
      for (let i = 0; i < positions.length; i += 3) {
        point.set(positions[i] ?? 0, positions[i + 1] ?? 0, positions[i + 2] ?? 0);
        lowest = Math.min(lowest, point.dot(frame.up));
      }
      const height = lowest + offset.dot(frame.up);
      ground.position.copy(center).addScaledVector(frame.up, height - center.dot(frame.up));
      ground.visible = Number.isFinite(lowest);
    },
    dispose() {
      groundPlane.geometry.dispose();
      grid.geometry.dispose();
      grid.material.dispose();
      sun.dispose();
      groundMaterial.dispose();
      groundShadows.dispose();
    },
  };
  return backdrop;
}

/** Subdivide long grid lines so they clip cleanly when the camera is inside the grid. */
function makeGrid() {
  const half = GRID_SIZE / 2;
  const span = 200;
  const vertices: number[] = [];
  for (let line = -half; line <= half; line += GRID_STEP) {
    for (let start = -half; start < half; start += span) {
      const end = Math.min(start + span, half);
      vertices.push(start, 0, line, end, 0, line, line, 0, start, line, 0, end);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  const material = new THREE.LineBasicMaterial({ depthWrite: false, transparent: true });
  return new THREE.LineSegments(geometry, material);
}
