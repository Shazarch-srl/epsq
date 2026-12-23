/**
 * Handles over the 3D view: what the tool under way lets a person take hold of and move, up
 * and down or over the plane it stands on. They are buttons over the canvas, so the arrow keys
 * move them too, and Enter opens the field that sets the same value.
 */
import type { Vec3 } from "@epsq/geometry";
import * as THREE from "three";
import type { DrawPointer } from "./drawing-tool.ts";
import type { LocalFrame } from "./local-frame.ts";
import { screenPoint } from "./screen-segment.ts";
import type { Viewport, ViewportCallbacks } from "./viewport.ts";
import type { Palette } from "./viewport-palette.ts";

/** A handle to show, Earth-centred. */
export interface Handle {
  readonly id: string;
  readonly at: Vec3;
  /** How it moves: up and down, or over the level it stands at. */
  readonly moves: "up" | "level";
  /** What it says beside it, and to a screen reader. */
  readonly text: string;
  readonly description: string;
  /** The corners put down before it, for right angles with Shift, and those it snaps past. */
  readonly before: readonly Vec3[];
  readonly own: readonly Vec3[];
}

/** What the person does with a handle. */
export type HandleChange =
  | { readonly kind: "drag" | "drop"; readonly to: Vec3 }
  /** Arrow keys: steps to the right (or east) and up (or north). */
  | { readonly kind: "nudge"; readonly by: readonly [number, number] }
  /** A click, or Enter: open its field. */
  | { readonly kind: "open" }
  /** The drag was given up. */
  | { readonly kind: "cancel" };

/** A press that moves further than this (pixels) drags the handle. */
const DRAG_PIXELS = 3;
/** Handles closer than their size (pixels) cannot be told apart. */
const HANDLE_PIXELS = 14;
/** The room a handle's text takes beside it (pixels). */
const TEXT = { x: 130, y: 20 };
/** Looking this close to straight down (sine), a height cannot be read off the pointer. */
const LEAST_TILT = 0.05;

/** How far up the vertical line through `at` a line of sight passes nearest, in metres. */
export function heightAlong(ray: THREE.Ray, at: THREE.Vector3, up: THREE.Vector3) {
  const between = at.clone().sub(ray.origin);
  const slope = up.dot(ray.direction);
  const spread = 1 - slope * slope;
  if (spread < LEAST_TILT * LEAST_TILT) return undefined;
  return (slope * ray.direction.dot(between) - up.dot(between)) / spread;
}

interface Drag {
  readonly id: string;
  readonly pointerId: number;
  readonly from: { readonly x: number; readonly y: number };
  readonly start: THREE.Vector3;
  /** How far up the handle's line it was taken hold of. */
  readonly grabbed: number;
  moved: boolean;
  to: THREE.Vector3;
}

export interface Handles extends Pick<Viewport, "showHandles"> {
  setPalette(palette: Palette): void;
  /** Place the handles on the canvas, after a render. */
  afterRender(): void;
  dispose(): void;
}

/** Handles over `canvas`, and the outline of the shape they move. */
export function createHandles(options: {
  readonly canvas: HTMLCanvasElement;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly frame: LocalFrame;
  /** The corner the pointer gives on the level of `at`, snapped as in drawing. */
  readonly cornerAt: (
    pointer: DrawPointer,
    at: THREE.Vector3,
    past: { readonly before: readonly THREE.Vector3[]; readonly own: readonly THREE.Vector3[] },
  ) => THREE.Vector3 | undefined;
  /** What the pointer is on, Earth-centred: with Shift, a height is taken from it. */
  readonly pointAt: (clientX: number, clientY: number) => Vec3 | undefined;
  readonly onHandle: ViewportCallbacks["onHandle"];
  readonly invalidate: () => void;
}): Handles {
  const { canvas, scene, camera, frame, invalidate } = options;
  const container = document.createElement("div");
  container.className = "view-handles";
  canvas.after(container);
  // The wheel zooms over a handle as it does beside it.
  container.addEventListener("wheel", (event) => {
    event.preventDefault();
    canvas.dispatchEvent(new WheelEvent("wheel", event));
  });
  const material = new THREE.LineBasicMaterial({ depthTest: false, transparent: true });
  const outline = new THREE.LineSegments(new THREE.BufferGeometry(), material);
  outline.renderOrder = 10;
  outline.frustumCulled = false;
  scene.add(outline);
  const shown = new Map<string, { button: HTMLButtonElement; handle: Handle }>();
  let drag: Drag | undefined;
  const raycaster = new THREE.Raycaster();

  const rayAt = (x: number, y: number) => {
    const rect = canvas.getBoundingClientRect();
    raycaster.setFromCamera(
      new THREE.Vector2(
        ((x - rect.left) / rect.width) * 2 - 1,
        1 - ((y - rect.top) / rect.height) * 2,
      ),
      camera,
    );
    return raycaster.ray;
  };
  const tell = (id: string, change: HandleChange) => options.onHandle?.(id, change);

  /** Where the pointer takes the handle it drags; undefined where it cannot be read. */
  const placeOf = (event: PointerEvent, held: Drag, handle: Handle) => {
    if (handle.moves === "level") {
      const pointer = { x: event.clientX, y: event.clientY, shift: event.shiftKey };
      const past = { before: handle.before.map(frame.local), own: handle.own.map(frame.local) };
      return options.cornerAt(pointer, held.start, past);
    }
    const on = event.shiftKey ? options.pointAt(event.clientX, event.clientY) : undefined;
    const height =
      on === undefined
        ? heightAlong(rayAt(event.clientX, event.clientY), held.start, frame.up)
        : frame.local(on).sub(held.start).dot(frame.up) + held.grabbed;
    return height === undefined
      ? undefined
      : held.start.clone().addScaledVector(frame.up, height - held.grabbed);
  };
  const stop = () => {
    const held = drag;
    drag = undefined;
    window.removeEventListener("keydown", onKey, { capture: true });
    const button = held === undefined ? undefined : shown.get(held.id)?.button;
    if (button !== undefined) delete button.dataset.dragging;
    invalidate();
    return held;
  };
  const giveUp = () => {
    const held = stop();
    if (held?.moved === true) tell(held.id, { kind: "cancel" });
  };
  // Esc gives up the drag alone: the tool under way goes on.
  function onKey(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    giveUp();
  }

  const listen = (button: HTMLButtonElement, id: string) => {
    const handleNow = () => shown.get(id)?.handle;
    button.addEventListener("pointerdown", (event) => {
      const handle = handleNow();
      if (event.button !== 0 || handle === undefined) return;
      const start = frame.local(handle.at);
      button.setPointerCapture(event.pointerId);
      drag = {
        id,
        pointerId: event.pointerId,
        from: { x: event.clientX, y: event.clientY },
        start,
        grabbed: heightAlong(rayAt(event.clientX, event.clientY), start, frame.up) ?? 0,
        moved: false,
        to: start,
      };
      window.addEventListener("keydown", onKey, { capture: true });
    });
    button.addEventListener("pointermove", (event) => {
      const held = drag;
      const handle = handleNow();
      if (held?.pointerId !== event.pointerId || held.id !== id || handle === undefined) return;
      const reach = Math.hypot(event.clientX - held.from.x, event.clientY - held.from.y);
      if (!held.moved && reach <= DRAG_PIXELS) return;
      const to = placeOf(event, held, handle);
      const world = to === undefined ? undefined : frame.earth(to);
      if (to === undefined || world === undefined) return;
      held.moved = true;
      held.to = to;
      button.dataset.dragging = "";
      tell(id, { kind: "drag", to: world });
      invalidate();
    });
    button.addEventListener("pointerup", (event) => {
      if (drag?.pointerId !== event.pointerId) return;
      const held = stop();
      const world = held === undefined ? undefined : frame.earth(held.to);
      if (held?.moved === true && world !== undefined) tell(id, { kind: "drop", to: world });
      else tell(id, { kind: "open" });
    });
    button.addEventListener("pointercancel", giveUp);
    button.addEventListener("keydown", (event) => {
      const step = {
        ArrowUp: [0, 1],
        ArrowDown: [0, -1],
        ArrowRight: [1, 0],
        ArrowLeft: [-1, 0],
      }[event.key] as readonly [number, number] | undefined;
      if (step !== undefined) tell(id, { kind: "nudge", by: step });
      else if (event.key === "Enter" || event.key === " ") tell(id, { kind: "open" });
      else return;
      event.preventDefault();
      event.stopPropagation();
    });
  };

  return {
    showHandles(handles, lines) {
      const wanted = new Set(handles.map((h) => h.id));
      for (const [id, { button }] of shown) {
        if (wanted.has(id)) continue;
        if (drag?.id === id) stop();
        button.remove();
        shown.delete(id);
      }
      for (const handle of handles) {
        let entry = shown.get(handle.id);
        if (entry === undefined) {
          const button = document.createElement("button");
          button.type = "button";
          listen(button, handle.id);
          container.append(button);
          entry = { button, handle };
          shown.set(handle.id, entry);
        }
        entry.handle = handle;
        entry.button.className = `view-handle moves-${handle.moves}`;
        entry.button.dataset.text = handle.text;
        entry.button.setAttribute("aria-label", handle.description);
      }
      outline.geometry.dispose();
      outline.geometry = new THREE.BufferGeometry().setFromPoints(
        lines.flatMap((line) =>
          line.slice(1).flatMap((to, i) => [frame.local(line[i] as Vec3), frame.local(to)]),
        ),
      );
      invalidate();
    },
    setPalette(palette) {
      material.color.copy(palette.draft);
    },
    afterRender() {
      const size = new THREE.Vector2(canvas.clientWidth, canvas.clientHeight);
      // From afar the handles would pile up: the first of those that touch stands for them.
      const taken: THREE.Vector2[] = [];
      const placed: HTMLButtonElement[] = [];
      for (const [id, { button, handle }] of shown) {
        // A corner follows the pointer; a height, the value its drag has set.
        const at = drag?.id === id && handle.moves === "level" ? drag.to : frame.local(handle.at);
        const screen = screenPoint(at, { camera, size });
        const held = drag?.id === id || document.activeElement === button;
        const covered =
          screen !== undefined && taken.some((p) => p.distanceTo(screen) < HANDLE_PIXELS);
        button.hidden = screen === undefined || (covered && !held);
        if (screen === undefined || button.hidden) continue;
        taken.push(screen);
        placed.push(button);
        button.style.translate = `${screen.x}px ${screen.y}px`;
      }
      // Of two whose texts would run into each other, the left one's goes on its left.
      placed.forEach((button, i) => {
        const at = taken[i];
        const beside = taken.some(
          (p) =>
            at !== undefined && p.x > at.x && p.x - at.x < TEXT.x && Math.abs(p.y - at.y) < TEXT.y,
        );
        button.toggleAttribute("data-text-left", beside);
      });
    },
    dispose() {
      stop();
      container.remove();
      outline.geometry.dispose();
      material.dispose();
    },
  };
}
