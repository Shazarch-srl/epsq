/**
 * The 3D view's camera: orbit controls, flights between views, framing what is asked for, and
 * a wall looked at straight on with what stands before it cut away, as in an elevation drawing.
 */
import type { Vec3 } from "@epsq/geometry";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { FeatureRange } from "./feature-ranges.ts";
import type { LocalFrame } from "./local-frame.ts";

/** The least distance (m) the camera frames anything from. */
export const MIN_FRAME_DISTANCE = 60;
const MAX_DISTANCE = 4000;
/** The camera counts as stopped after this long without changes. */
const SETTLE_MS = 300;
const FLY_MS = 550;
/** Pitch of the camera when it frames something: high enough to see roofs and walls. */
const FRAME_PITCH = Math.atan2(0.6, 0.8);
/** The camera's near plane (m), but when it looks at a wall straight on. */
const NEAR = 1;
/** Looking within this of straight at a faced wall (cos 20°) cuts away what stands before it. */
const FACING_COS = Math.cos((20 * Math.PI) / 180);
/** How far (m) in front of a faced wall the cut runs, to keep what sticks out of it. */
const FACING_MARGIN = 1.5;

interface Flight {
  readonly start: number;
  readonly fromTarget: THREE.Vector3;
  readonly fromOffset: THREE.Vector3;
  readonly toTarget: THREE.Vector3;
  readonly toOffset: THREE.Vector3;
}

export interface CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  /** The controls, once the frame is set. */
  readonly controls: OrbitControls | undefined;
  /** Make the controls, in the frame just fixed. */
  establish(): void;
  /** Move the camera on through a flight or its damping, before a render. */
  step(now: number): void;
  /** Cut away what stands before a faced wall while the view stays on it. */
  clipToWall(): void;
  /** Look at `center` from `distance` metres, keeping the heading the person chose. */
  frameAt(center: THREE.Vector3, distance: number, animate: boolean): void;
  /**
   * Fit the box on both axes, including when the side panels leave a narrow scene; from
   * `facing`, a direction away from it, or else from the heading the person chose. Whether
   * there was a box and controls to fit it with.
   */
  frameBox(box: THREE.Box3, facing?: THREE.Vector3): boolean;
  /** Fly to the vertices `range` of `positions`, drawn at `offset`. */
  frameRange(positions: Float32Array, range: FeatureRange, offset: THREE.Vector3): void;
  /** Fit all of several ranges of `positions`, drawn at `offset`; false without any vertex. */
  frameRanges(
    positions: Float32Array,
    ranges: readonly FeatureRange[],
    offset: THREE.Vector3,
  ): boolean;
  /** Face a wall, Earth-centred, as `Viewport.faceWall` says; whether the camera moved. */
  faceWall(
    wall: { readonly corners: readonly Vec3[]; readonly outwards: Vec3 } | undefined,
  ): boolean;
  faceNorth(): void;
  topView(): void;
  dispose(): void;
}

/** A camera over `canvas`; its controls wait for the frame. */
export function createCameraRig(options: {
  readonly canvas: HTMLCanvasElement;
  readonly frame: LocalFrame;
  /** Picks and draws along the camera's line of sight: it keeps the camera's near plane. */
  readonly raycaster: THREE.Raycaster;
  readonly invalidate: () => void;
  /** The camera moved; `distance` from what it looks at. */
  readonly onMove: (distance: number) => void;
  /** The camera turned: radians clockwise from north. */
  readonly onHeading: (heading: number) => void;
  /** The camera stopped: the Earth-centred point it looks at and its distance from it. */
  readonly onMoveEnd: (target: Vec3, reach: number) => void;
}): CameraRig {
  const { canvas, frame, raycaster, invalidate } = options;
  const camera = new THREE.PerspectiveCamera(40, 1, NEAR, 60_000);
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let controls: OrbitControls | undefined;
  let flight: Flight | undefined;
  let heading = Number.NaN;
  let settle: ReturnType<typeof setTimeout> | undefined;
  let facing: { corners: THREE.Vector3[]; outwards: THREE.Vector3 } | undefined;
  const look = new THREE.Vector3();

  /** Fog and heading follow the camera. */
  const onCameraChange = () => {
    if (controls === undefined) return;
    options.onMove(camera.position.distanceTo(controls.target));
    const look = controls.target.clone().sub(camera.position);
    const next = Math.atan2(look.dot(frame.east), look.dot(frame.north));
    if (!(Math.abs(next - heading) < 0.005)) {
      heading = next;
      options.onHeading(heading);
    }
  };

  /** Move the camera so it looks at `target` from `offset`; animated unless motion is reduced. */
  const flyTo = (target: THREE.Vector3, offset: THREE.Vector3) => {
    if (controls === undefined) return;
    if (reducedMotion.matches) {
      controls.target.copy(target);
      camera.position.copy(target).add(offset);
      controls.update();
      return;
    }
    flight = {
      start: performance.now(),
      fromTarget: controls.target.clone(),
      fromOffset: camera.position.clone().sub(controls.target),
      toTarget: target,
      toOffset: offset,
    };
    invalidate();
  };

  /** Horizontal direction from the target back to the camera; oblique at the first frame. */
  const backwards = () => {
    const offset =
      controls === undefined ? undefined : camera.position.clone().sub(controls.target);
    const flat = offset?.addScaledVector(frame.up, -offset.dot(frame.up));
    return flat !== undefined && flat.lengthSq() > 1e-6
      ? flat.normalize()
      : frame.north.clone().negate().addScaledVector(frame.east, 0.6).normalize();
  };

  const frameAt = (center: THREE.Vector3, distance: number, animate: boolean) => {
    const offset = backwards()
      .multiplyScalar(Math.cos(FRAME_PITCH) * distance)
      .addScaledVector(frame.up, Math.sin(FRAME_PITCH) * distance);
    if (animate) {
      flyTo(center, offset);
    } else if (controls !== undefined) {
      controls.target.copy(center);
      camera.position.copy(center).add(offset);
      controls.update();
    }
  };

  const frameBox = (box: THREE.Box3, facing?: THREE.Vector3): boolean => {
    if (controls === undefined || box.isEmpty()) return false;
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const halfVertical = THREE.MathUtils.degToRad(camera.fov) / 2;
    const halfFov = Math.atan(Math.tan(halfVertical) * Math.min(camera.aspect, 1));
    const distance = Math.max((1.1 * sphere.radius) / Math.sin(halfFov), MIN_FRAME_DISTANCE);
    controls.maxDistance = Math.max(MAX_DISTANCE, distance);
    if (distance + sphere.radius > camera.far) {
      camera.far = distance + 2 * sphere.radius;
      camera.updateProjectionMatrix();
    }
    if (facing === undefined) frameAt(sphere.center, distance, true);
    else flyTo(sphere.center, facing.clone().normalize().multiplyScalar(distance));
    return true;
  };

  return {
    camera,
    get controls() {
      return controls;
    },
    establish() {
      // OrbitControls reads `up` once, at construction; areas a few km apart differ by < 0.1°.
      camera.up.copy(frame.up);
      const made = new OrbitControls(camera, canvas);
      controls = made;
      made.screenSpacePanning = false;
      made.maxPolarAngle = Math.PI / 2 - 0.05;
      made.minDistance = 5;
      made.maxDistance = MAX_DISTANCE;
      made.zoomToCursor = true;
      made.enableDamping = !reducedMotion.matches;
      made.dampingFactor = 0.12;
      made.listenToKeyEvents(canvas);
      made.addEventListener("start", () => {
        flight = undefined;
      });
      // "end" is not sent for keyboard panning, so a pause in camera changes marks the end.
      made.addEventListener("change", () => {
        onCameraChange();
        invalidate();
        clearTimeout(settle);
        settle = setTimeout(() => {
          const target = frame.earth(made.target);
          if (target === undefined) return;
          options.onMoveEnd(target, camera.position.distanceTo(made.target));
        }, SETTLE_MS);
      });
    },
    step(now) {
      if (flight !== undefined && controls !== undefined) {
        const t = Math.min(1, (now - flight.start) / FLY_MS);
        const k = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
        // Interpolating the offset's length apart from its direction keeps the camera from
        // dipping towards the ground halfway through a flight.
        const length = THREE.MathUtils.lerp(
          flight.fromOffset.length(),
          flight.toOffset.length(),
          k,
        );
        const offset = flight.fromOffset.clone().lerp(flight.toOffset, k).setLength(length);
        controls.target.lerpVectors(flight.fromTarget, flight.toTarget, k);
        camera.position.copy(controls.target).add(offset);
        if (t === 1) flight = undefined;
        controls.update();
        invalidate();
      } else if (controls?.update() === true) {
        // Damping: the camera keeps gliding for a few frames after the pointer stops.
        invalidate();
      }
    },
    clipToWall() {
      camera.getWorldDirection(look);
      const onWall = facing !== undefined && -look.dot(facing.outwards) > FACING_COS;
      const depth = onWall
        ? Math.min(...(facing?.corners ?? []).map((c) => c.clone().sub(camera.position).dot(look)))
        : 0;
      const near = Math.max(NEAR, depth - FACING_MARGIN);
      if (near === camera.near) return;
      camera.near = near;
      camera.updateProjectionMatrix();
      raycaster.near = near;
    },
    frameAt,
    frameBox,
    frameRanges(positions, ranges, offset) {
      const box = new THREE.Box3();
      const point = new THREE.Vector3();
      for (const { start, count } of ranges) {
        for (let i = start; i < start + count; i++) {
          box.expandByPoint(point.fromArray(positions, i * 3));
        }
      }
      return frameBox(box.translate(offset));
    },
    frameRange(positions, range, offset) {
      const box = new THREE.Box3();
      const point = new THREE.Vector3();
      for (let i = range.start * 3; i < (range.start + range.count) * 3; i += 3) {
        box.expandByPoint(
          point.set(positions[i] ?? 0, positions[i + 1] ?? 0, positions[i + 2] ?? 0),
        );
      }
      box.translate(offset);
      const size = box.getSize(new THREE.Vector3()).length();
      frameAt(box.getCenter(new THREE.Vector3()), Math.max(size * 2.5, MIN_FRAME_DISTANCE), true);
    },
    faceWall(wall) {
      facing =
        wall === undefined
          ? undefined
          : {
              corners: wall.corners.map(frame.local),
              outwards: new THREE.Vector3(...wall.outwards),
            };
      invalidate();
      if (facing === undefined) return false;
      return frameBox(new THREE.Box3().setFromPoints(facing.corners), facing.outwards);
    },
    faceNorth() {
      if (controls === undefined) return;
      const offset = camera.position.clone().sub(controls.target);
      const height = offset.dot(frame.up);
      const across = offset.addScaledVector(frame.up, -height).length();
      flyTo(
        controls.target.clone(),
        frame.north.clone().multiplyScalar(-across).addScaledVector(frame.up, height),
      );
    },
    topView() {
      if (controls === undefined) return;
      const distance = camera.position.distanceTo(controls.target);
      // Straight down, north at the top: a hair to the south keeps "up" defined.
      flyTo(
        controls.target.clone(),
        frame.up
          .clone()
          .multiplyScalar(distance)
          .addScaledVector(frame.north, -distance * 1e-3),
      );
    },
    dispose() {
      clearTimeout(settle);
      controls?.dispose();
    },
  };
}
