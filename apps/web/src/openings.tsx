/**
 * Windows and doors in the walls of a selected building or part (R8, ADR-0024): click two
 * opposite corners on a wall, or, once a size is known, one click where the opening goes;
 * corners and sides line up with the wall's ends and base and with its other openings. Sizes
 * can be typed, and an opening repeated across and up the wall; correct or remove it later.
 * Each change is one `reshape-feature` of the feature's LoD 3 shell; LoD 2 stays as it is.
 */
import { collectTrees, type NewFeature, OPENINGS } from "@epsq/core";
import {
  inView,
  OPENING_CLASS,
  type Opening,
  type OpeningKind,
  openingCorners,
  pendingShell,
  placeAround,
  rayInWall,
  readOpenings,
  rectangleBetween,
  repeatOpening,
  type Shell3,
  shapeOpenings,
  snapInWall,
  type Vec2,
  type Vec3,
  type WallView,
  wallFrame,
  wallUnderRay,
  wallView,
  wallViewPoints,
} from "@epsq/geometry";
import { classLabel } from "@epsq/schema";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePendingActivity } from "./activity.tsx";
import { get } from "./api.ts";
import { useEditing } from "./editing.tsx";
import { Term } from "./help.tsx";
import { Icon } from "./icons.tsx";
import { transform } from "./new-feature.tsx";
import { Metres, ToolActions, ToolHeader, ToolProblems } from "./tool-parts.tsx";
import type { PointerRay } from "./viewport/viewport.ts";

/** A feature as the tool starts from it: the selection or one that contains it. */
export interface OpeningTarget {
  readonly id: number;
  readonly objectid: string;
  readonly className: string;
}

/** The opening being placed or corrected, its sizes and repeats as typed. */
interface OpeningDraft {
  readonly wall: string;
  readonly objectid: string;
  readonly isNew: boolean;
  readonly kind: OpeningKind;
  readonly offset: string;
  readonly sill: string;
  readonly width: string;
  readonly height: string;
  readonly across: string;
  readonly acrossEvery: string;
  readonly up: string;
  readonly upEvery: string;
}

type Read =
  | { readonly status: "loading" }
  | {
      readonly status: "ok";
      readonly shell: Shell3;
      /** Its walls as the 3D view draws them, by objectid. */
      readonly views: ReadonlyMap<string, WallView>;
    }
  | { readonly status: "error"; readonly message: string };

/** What the 3D view shows of the opening being placed: corners, closed when a rectangle. */
export interface OpeningSketch {
  readonly points: readonly Vec3[];
  readonly closed: boolean;
}

export interface Opener {
  /** The building or part whose walls get openings. */
  readonly target: OpeningTarget | undefined;
  readonly read: Read | undefined;
  /** Its openings by wall, with what this change set already did to them. */
  readonly openings:
    | { readonly ok: true; readonly byWall: ReadonlyMap<string, Opening[]> }
    | { readonly ok: false; readonly message: string }
    | undefined;
  readonly draft: OpeningDraft | undefined;
  /** The change set already holds openings of the target: adding replaces that change. */
  readonly replacing: boolean;
  /** The 3D view puts the opening down while this is true. */
  readonly placing: boolean;
  /** Its size is known, so one click places it; else two clicks give its corners. */
  readonly sized: boolean;
  /** Corners put down so far, of two. */
  readonly corners: number;
  readonly built:
    | { readonly ok: true; readonly feature: NewFeature }
    | { readonly ok: false; readonly problems: string[] }
    | undefined;
  /** The new shape to draw in place of the target, while an opening is placed. */
  readonly preview: NewFeature | undefined;
  /** Asks the 3D view to look at the wall; counts up with each request. */
  readonly faceRequests: number;
  /** Start on the selection: a building or part, one of its walls or one of their openings. */
  start(selection: OpeningTarget, containers: readonly OpeningTarget[]): void;
  place(kind: OpeningKind, wall?: string): void;
  /** Forget the size, to draw it with two corners. */
  drawSize(): void;
  edit(objectid: string): void;
  setDraft(patch: Partial<OpeningDraft>): void;
  /** Put the new opening in this wall, or "" to take the one clicked, and look at it. */
  chooseWall(wall: string): void;
  /** Leave the opening under way; the tool stays open. */
  discard(): void;
  /** A click in the 3D view: a corner, or where an opening of known size goes; false when it met no wall of the target. */
  pick(ray: PointerRay): boolean;
  /** What the 3D view shows with the pointer on this line of sight, or off the view. */
  sketchAt(ray: PointerRay | undefined): OpeningSketch;
  /** The wall the opening is in, else the one under the pointer: its corners and outside. */
  wallToFace(ray: PointerRay | undefined): { corners: Vec3[]; outwards: Vec3 } | undefined;
  face(): void;
  remove(objectid: string): Promise<void>;
  cancel(): void;
  add(): Promise<void>;
}

const metres = (value: number) => (Math.round(value * 100) / 100).toString();
const num = (text: string) => (text.trim() === "" ? Number.NaN : Number(text));
const NO_SKETCH: OpeningSketch = { points: [], closed: false };

const framesOf = (shell: Shell3) =>
  new Map(
    shell.surfaces.flatMap((s) => {
      const framed = wallFrame(s);
      return framed.ok ? [[s.objectid, framed.frame] as const] : [];
    }),
  );

/** The walls as the 3D view draws them: three points of each, transformed by PostGIS. */
async function viewsOf(shell: Shell3): Promise<Map<string, WallView> | undefined> {
  const frames = [...framesOf(shell)];
  const points = await transform(
    frames.flatMap(([, frame]) => wallViewPoints(frame)),
    "ecef",
  );
  if (points === undefined) return undefined;
  return new Map(
    frames.map(([wall, frame], i) => [wall, wallView(frame, points.slice(3 * i, 3 * i + 3))]),
  );
}

/** A new opening's fields: empty, or with the size last given to its kind. */
const blank = (kind: OpeningKind, wall: string, size?: { width: string; height: string }) => ({
  wall,
  objectid: `epsq-${crypto.randomUUID()}`,
  isNew: true,
  kind,
  offset: "",
  sill: "",
  width: size?.width ?? "",
  height: size?.height ?? "",
  across: "1",
  acrossEvery: "",
  up: "1",
  upEvery: "",
});

const sizedDraft = (draft: OpeningDraft | undefined) =>
  draft !== undefined && [draft.width, draft.height].every((t) => num(t) > 0);

export function useOpener(): Opener {
  const editing = useEditing();
  const [target, setTarget] = useState<OpeningTarget>();
  const [read, setRead] = useState<Read>();
  const [draft, setDraftState] = useState<OpeningDraft>();
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [placing, setPlacing] = useState(false);
  const [faceRequests, setFaceRequests] = useState(0);
  // Once the walls are read, the tool goes on with what was selected.
  const [focus, setFocus] = useState<{
    readonly edit?: string;
    readonly place?: string | undefined;
  }>();
  // The first corner, in its wall; kept in a ref too, so a quick second click finds it.
  const [corner, setCorner] = useState<Vec2>();
  const cornerRef = useRef(corner);
  cornerRef.current = corner;
  // The size each kind was last added with, so the next one takes one click.
  const sizes = useRef(new Map<OpeningKind, { width: string; height: string }>());
  usePendingActivity("Loading the walls for openings", read?.status === "loading");

  // What this change set already did to the target: a pending openings reshape continues it.
  const operations = editing.open?.changeSet.operations;
  const pending = useMemo(() => {
    if (target === undefined || operations === undefined) return undefined;
    const tree = collectTrees(operations).get(target.objectid);
    if (tree === undefined) return undefined;
    return tree.name === "reshape-feature" && tree.params.generator?.tool === OPENINGS.tool
      ? tree.params.feature
      : ("other" as const);
  }, [target, operations]);

  const shell = useMemo(() => {
    if (read?.status !== "ok") return undefined;
    return pending === undefined || pending === "other"
      ? read.shell
      : pendingShell(read.shell, pending);
  }, [read, pending]);
  // The walls keep their LoD 2 polygons in a pending reshape, so their views stay as read.
  const views = read?.status === "ok" ? read.views : undefined;

  const openings = useMemo((): Opener["openings"] => {
    if (shell === undefined) return undefined;
    if (pending === "other") {
      const message =
        "This change set already reshapes it another way. Commit or remove that change first.";
      return { ok: false, message };
    }
    const result = readOpenings(shell);
    return result.ok
      ? { ok: true, byWall: result.openings }
      : { ok: false, message: result.problems.map((p) => p.message).join(" ") };
  }, [shell, pending]);

  const start = useCallback((selection: OpeningTarget, containers: readonly OpeningTarget[]) => {
    setDraftState(undefined);
    setPlacing(false);
    setCorner(undefined);
    setTarget(selection);
    setRead({ status: "loading" });
    void (async () => {
      // The nearest of the selection and what contains it whose walls take openings.
      for (const candidate of [selection, ...[...containers].reverse()]) {
        const read = await get<Shell3>(`/features/${candidate.id}/shell`);
        if (!read.ok) {
          setRead({ status: "error", message: `Could not read its walls: ${read.message}` });
          return;
        }
        const found = read.data;
        if (framesOf(found).size === 0) continue;
        const views = await viewsOf(found);
        if (views === undefined) {
          setRead({
            status: "error",
            message: "Could not place its walls in the 3D view: the EPSq server did not answer.",
          });
          return;
        }
        setTarget(candidate);
        setRead({ status: "ok", shell: found, views });
        const wall = found.surfaces.find((s) => s.objectid === selection.objectid);
        const host = found.surfaces.find((s) =>
          s.fillings.some((f) => f.objectid === selection.objectid),
        );
        if (host !== undefined) setFocus({ edit: selection.objectid });
        else setFocus({ place: wall?.objectid });
        return;
      }
      setRead({
        status: "error",
        message:
          "It has no wall that takes openings. Select one of its building parts, or a wall: openings go in vertical walls made of one polygon.",
      });
    })();
  }, []);

  const place = useCallback((kind: OpeningKind, wall = "") => {
    setDraftState(blank(kind, wall, sizes.current.get(kind)));
    setCorner(undefined);
    setPlacing(true);
  }, []);

  const edit = useCallback(
    (objectid: string) => {
      if (openings?.ok !== true) return;
      for (const [wall, list] of openings.byWall) {
        const o = list.find((x) => x.objectid === objectid);
        if (o === undefined) continue;
        setDraftState({
          ...blank(o.kind, wall),
          objectid,
          isNew: false,
          offset: metres(o.offset),
          sill: metres(o.sill),
          width: metres(o.width),
          height: metres(o.height),
        });
        setCorner(undefined);
        setPlacing(false);
      }
    },
    [openings],
  );

  useEffect(() => {
    if (focus === undefined || openings === undefined) return;
    setFocus(undefined);
    if (focus.edit !== undefined) edit(focus.edit);
    else if (openings.ok) place("window", focus.place);
  }, [focus, openings, edit, place]);

  const othersIn = useCallback(
    (wall: string, objectid: string) =>
      (openings?.ok === true ? (openings.byWall.get(wall) ?? []) : []).filter(
        (o) => o.objectid !== objectid,
      ),
    [openings],
  );

  /**
   * What a click on this line of sight would put down: a corner, or the rectangle of the
   * opening. In the chosen wall's plane, or else on the wall the line meets.
   */
  const locate = useCallback(
    (ray: PointerRay) => {
      const current = draftRef.current;
      if (current === undefined || views === undefined) return undefined;
      const found =
        current.wall === ""
          ? wallUnderRay(views, ray)
          : (() => {
              const view = views.get(current.wall);
              const hit = view === undefined ? undefined : rayInWall(view, ray);
              return hit === undefined ? undefined : { wall: current.wall, ...hit };
            })();
      const view = found === undefined ? undefined : views.get(found.wall);
      if (found === undefined || view === undefined) return undefined;
      const others = othersIn(found.wall, current.objectid);
      const tolerance = found.distance * ray.snap;
      if (sizedDraft(current)) {
        const size = { width: num(current.width), height: num(current.height) };
        const at = placeAround(found.at, size, view, others, tolerance);
        return { wall: found.wall, view, rectangle: { ...size, ...at } };
      }
      const { at } = snapInWall(found.at, view, others, tolerance);
      const first = cornerRef.current;
      return first === undefined
        ? { wall: found.wall, view, corner: at }
        : { wall: found.wall, view, rectangle: rectangleBetween(first, at) };
    },
    [views, othersIn],
  );

  const pick = useCallback(
    (ray: PointerRay) => {
      const current = draftRef.current;
      const found = locate(ray);
      if (current === undefined || found === undefined) return false;
      if (found.corner !== undefined) {
        cornerRef.current = found.corner;
        setCorner(found.corner);
        draftRef.current = { ...current, wall: found.wall };
        setDraftState(draftRef.current);
        return true;
      }
      const r = found.rectangle;
      // A second corner on the first one's line gives no opening yet: the click still counts.
      if (r === undefined || !(r.width > 0 && r.height > 0)) return true;
      cornerRef.current = undefined;
      setCorner(undefined);
      setPlacing(false);
      setDraftState({
        ...current,
        wall: found.wall,
        offset: metres(r.offset),
        sill: metres(r.sill),
        width: metres(r.width),
        height: metres(r.height),
      });
      return true;
    },
    [locate],
  );

  const sketchAt = useCallback(
    (ray: PointerRay | undefined): OpeningSketch => {
      if (!placing || draft === undefined || views === undefined) return NO_SKETCH;
      const found = ray === undefined ? undefined : locate(ray);
      if (found?.rectangle !== undefined) {
        const points = openingCorners(found.rectangle).map((p) => inView(found.view, p));
        return { points, closed: true };
      }
      const at = found?.corner ?? corner;
      const view = views.get(found?.wall ?? draft.wall);
      return at === undefined || view === undefined
        ? NO_SKETCH
        : { points: [inView(view, at)], closed: false };
    },
    [placing, draft, views, locate, corner],
  );

  const wallToFace = useCallback(
    (ray: PointerRay | undefined) => {
      if (views === undefined) return undefined;
      const chosen = draft?.wall ?? "";
      const wall =
        chosen !== "" ? chosen : ray === undefined ? undefined : wallUnderRay(views, ray)?.wall;
      const view = wall === undefined ? undefined : views.get(wall);
      if (view === undefined) return undefined;
      const corners = openingCorners({
        offset: 0,
        sill: 0,
        width: view.width,
        height: view.height,
      }).map((p) => inView(view, p));
      return { corners, outwards: view.outwards };
    },
    [views, draft],
  );

  const shaped = useCallback(
    (byWall: ReadonlyMap<string, readonly Opening[]>): Opener["built"] => {
      if (target === undefined || shell === undefined) return undefined;
      const result = shapeOpenings({
        ...target,
        shell,
        openings: byWall,
        newId: () => `epsq-${crypto.randomUUID()}`,
      });
      // Copies of one opening fail alike: each reason once.
      const problems = [...new Set(result.ok ? [] : result.problems.map((p) => p.message))];
      return result.ok ? result : { ok: false, problems };
    },
    [target, shell],
  );

  const built = useMemo((): Opener["built"] => {
    if (draft === undefined || openings?.ok !== true) return undefined;
    if (draft.wall === "") return undefined;
    const sizes = [draft.offset, draft.sill, draft.width, draft.height].map(num);
    const [offset, sill, width, height] = sizes as [number, number, number, number];
    if (sizes.some((n) => !Number.isFinite(n))) {
      return placing
        ? undefined
        : { ok: false, problems: ["Enter where the opening goes, in metres."] };
    }
    const repeats = repeatsOf(draft);
    if (!repeats.ok) return { ok: false, problems: [repeats.problem] };
    const opening: Opening = {
      objectid: draft.objectid,
      kind: draft.kind,
      offset,
      sill,
      width,
      height,
    };
    const copies = repeatOpening(
      opening,
      repeats.across,
      repeats.up,
      () => `epsq-${crypto.randomUUID()}`,
    );
    const byWall = new Map(openings.byWall);
    byWall.set(draft.wall, [...othersIn(draft.wall, draft.objectid), ...copies]);
    return shaped(byWall);
  }, [draft, openings, othersIn, shaped, placing]);

  const cancel = useCallback(() => {
    setTarget(undefined);
    setRead(undefined);
    setDraftState(undefined);
    setPlacing(false);
    setCorner(undefined);
  }, []);

  return {
    target,
    read,
    openings,
    draft,
    replacing: pending !== undefined && pending !== "other",
    placing,
    sized: sizedDraft(draft),
    corners: corner === undefined ? 0 : 1,
    built,
    preview: built?.ok === true ? built.feature : undefined,
    faceRequests,
    start,
    place,
    drawSize() {
      setDraftState((current) =>
        current === undefined ? current : { ...current, width: "", height: "" },
      );
      setCorner(undefined);
    },
    edit,
    setDraft: (patch) =>
      setDraftState((current) => (current === undefined ? current : { ...current, ...patch })),
    pick,
    sketchAt,
    wallToFace,
    chooseWall: (wall) => {
      cornerRef.current = undefined;
      setCorner(undefined);
      setDraftState((current) => (current === undefined ? current : { ...current, wall }));
      if (wall !== "") setFaceRequests((n) => n + 1);
    },
    face: () => setFaceRequests((n) => n + 1),
    discard: () => {
      setDraftState(undefined);
      setPlacing(false);
      setCorner(undefined);
    },
    async remove(objectid) {
      if (openings?.ok !== true) return;
      const byWall = new Map(
        [...openings.byWall].map(([wall, list]) => [
          wall,
          list.filter((o) => o.objectid !== objectid),
        ]),
      );
      // The last opening this change set added: taking the reshape back leaves no empty version.
      const stored = read?.status === "ok" && read.shell.surfaces.some((s) => s.lod3.length > 0);
      const none = [...byWall.values()].every((list) => list.length === 0);
      if (none && !stored && pending !== undefined && target !== undefined) {
        if (await editing.revertReshape(target.objectid)) setDraftState(undefined);
        return;
      }
      const result = shaped(byWall);
      if (result?.ok !== true) return;
      const inputs = { removed: objectid };
      if (await editing.reshapeFeature(result.feature, { ...OPENINGS, inputs })) {
        setDraftState(undefined);
      }
    },
    cancel,
    async add() {
      if (built?.ok !== true || draft === undefined) return;
      const repeats = repeatsOf(draft);
      const inputs = {
        wall: draft.wall,
        opening: {
          objectid: draft.objectid,
          kind: draft.kind,
          offset: num(draft.offset),
          sill: num(draft.sill),
          width: num(draft.width),
          height: num(draft.height),
        },
        ...(repeats.ok && repeats.across.count * repeats.up.count > 1
          ? { across: repeats.across, up: repeats.up }
          : {}),
      };
      if (!(await editing.reshapeFeature(built.feature, { ...OPENINGS, inputs }))) return;
      setCorner(undefined);
      if (!draft.isNew) {
        setDraftState(undefined);
        return;
      }
      // Openings come in series: the next one of the kind follows the pointer at this size.
      const size = { width: draft.width, height: draft.height };
      sizes.current.set(draft.kind, size);
      setDraftState(blank(draft.kind, "", size));
      setPlacing(true);
    },
  };
}

/** The typed repeats, or what is wrong with them: whole counts, and a distance for more than one. */
function repeatsOf(draft: OpeningDraft) {
  const line = (count: string, every: string, which: string) => {
    const n = num(count);
    if (!Number.isInteger(n) || n < 1) {
      return { ok: false as const, problem: `Enter how many go ${which}: 1 or more.` };
    }
    const d = n === 1 ? 0 : num(every);
    if (!Number.isFinite(d) || (n > 1 && d === 0)) {
      return { ok: false as const, problem: `Enter how far apart they are ${which}, in metres.` };
    }
    return { ok: true as const, repeat: { count: n, every: d } };
  };
  const across = line(draft.across, draft.acrossEvery, "across");
  if (!across.ok) return across;
  const up = line(draft.up, draft.upEvery, "up");
  if (!up.ok) return up;
  return { ok: true as const, across: across.repeat, up: up.repeat };
}

const KINDS = Object.keys(OPENING_CLASS) as OpeningKind[];
const COMPASS = [
  "north",
  "north-east",
  "east",
  "south-east",
  "south",
  "south-west",
  "west",
  "north-west",
];

/**
 * The way a wall faces, from its outward normal in the database CRS, whose x runs east and y
 * north (projected CRSs, and longitude and latitude alike).
 */
const facing = (normal: Vec3) => {
  const azimuth = (Math.atan2(normal[0], normal[1]) * 180) / Math.PI;
  return COMPASS[Math.round((azimuth + 360) / 45) % 8];
};

/** A wall that takes openings, as the panel names and describes it. */
interface NamedWall {
  readonly objectid: string;
  readonly name: string;
  readonly description: string;
}
const kindLabel = (kind: OpeningKind) => classLabel(OPENING_CLASS[kind]);

/** The tool's panel in the inspector column. */
export function OpeningsPanel(props: { readonly opener: Opener }) {
  const { opener } = props;
  const { target, read, openings, draft } = opener;
  if (target === undefined) return null;
  const what = classLabel(target.className).toLowerCase();
  const walls =
    read?.status === "ok"
      ? read.shell.surfaces.flatMap((s) => {
          const framed = wallFrame(s);
          return framed.ok ? [{ objectid: s.objectid, frame: framed.frame }] : [];
        })
      : [];
  const named = walls.map(
    ({ objectid, frame }, i): NamedWall => ({
      objectid,
      name: `Wall ${i + 1}`,
      description: `faces ${facing(frame.normal)}, ${metres(frame.width)} m wide`,
    }),
  );
  const wallName = (wall: string) => named.find((w) => w.objectid === wall)?.name ?? "A wall";
  const listed = openings?.ok === true ? [...openings.byWall].filter(([, l]) => l.length > 0) : [];
  return (
    <section className="new-building" aria-labelledby="openings-title">
      <ToolHeader
        id="openings-title"
        className={target.className}
        replacing
        verb="Windows and doors of the"
        step="Openings in its walls"
      />
      <p className="muted">
        Openings are modelled in <Term topic="openings">LoD 3</Term>: the first one gives the {what}{" "}
        an LoD 3 copy of its shell, with a hole in the wall that the window or door fills. Its LoD 2
        shell stays as it is.
      </p>
      {read?.status === "loading" && <p className="muted">Reading its walls…</p>}
      {read?.status === "error" && <ToolProblems problems={[read.message]} />}
      {openings?.ok === false && <ToolProblems problems={[openings.message]} />}
      {openings?.ok === true && (
        <>
          {listed.length === 0 ? (
            <p className="muted">No openings yet.</p>
          ) : (
            <ul className="opening-list" aria-label="Openings">
              {listed.flatMap(([wall, list]) =>
                list.map((o) => (
                  <li key={o.objectid}>
                    <Icon name={o.kind} />
                    <span className="opening-text">
                      {kindLabel(o.kind)} · {wallName(wall)} · {metres(o.width)} ×{" "}
                      {metres(o.height)} m, {metres(o.offset)} m from the left,{" "}
                      {o.sill === 0 ? "on the base" : `${metres(o.sill)} m up`}
                    </span>
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => opener.edit(o.objectid)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => void opener.remove(o.objectid)}
                    >
                      Remove
                    </button>
                  </li>
                )),
              )}
            </ul>
          )}
          {draft === undefined ? (
            <div className="editor-actions">
              {KINDS.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  className="button"
                  onClick={() => opener.place(kind)}
                >
                  <Icon name={kind} /> Add a {kindLabel(kind).toLowerCase()}
                </button>
              ))}
              <button type="button" className="link-button" onClick={opener.cancel}>
                Done
              </button>
            </div>
          ) : (
            <OpeningForm opener={opener} draft={draft} walls={named} wallName={wallName} />
          )}
        </>
      )}
      {openings === undefined && read?.status !== "loading" && (
        <div className="editor-actions">
          <button type="button" className="link-button" onClick={opener.cancel}>
            Cancel
          </button>
        </div>
      )}
    </section>
  );
}

function OpeningForm(props: {
  readonly opener: Opener;
  readonly draft: OpeningDraft;
  readonly walls: readonly NamedWall[];
  readonly wallName: (wall: string) => string;
}) {
  const { opener, draft } = props;
  const set = opener.setDraft;
  return (
    <form
      className="fields"
      aria-label={draft.isNew ? "New opening" : "Opening"}
      onSubmit={(event) => {
        event.preventDefault();
        void opener.add();
      }}
    >
      <p className="muted" role="status">
        {!opener.placing
          ? `${props.wallName(draft.wall)}, seen from outside. Type to adjust.`
          : opener.sized
            ? `Click where the ${kindLabel(draft.kind).toLowerCase()} goes on ${draft.wall === "" ? "a wall" : props.wallName(draft.wall).toLowerCase()}: its sides, sill and head line up with the wall's ends and base and with other openings.`
            : opener.corners === 0
              ? `Click a corner of the opening on ${draft.wall === "" ? "a wall" : props.wallName(draft.wall).toLowerCase()}.`
              : "Click the opposite corner. Corners snap to the wall's ends and base and to other openings."}
      </p>
      <div className="editor-actions">
        <button type="button" className="link-button" onClick={opener.face}>
          Look at the wall from outside <kbd className="shortcut">F</kbd>
        </button>
        {opener.placing && opener.sized && (
          <button type="button" className="link-button" onClick={opener.drawSize}>
            Draw another size
          </button>
        )}
      </div>
      <fieldset className="value-fields">
        <legend>Kind</legend>
        {KINDS.map((kind) => (
          <label key={kind} className="checkbox">
            <input
              type="radio"
              name="opening-kind"
              checked={draft.kind === kind}
              onChange={() => set({ kind })}
            />
            {kindLabel(kind)}
          </label>
        ))}
      </fieldset>
      <div className="field">
        <label htmlFor="opening-wall">
          Wall{" "}
          <span className="muted">
            · {draft.isNew ? "Or point at it in the view." : "An opening stays in its wall."}
          </span>
        </label>
        <select
          id="opening-wall"
          className="input"
          value={draft.wall}
          disabled={!draft.isNew}
          onChange={(e) => opener.chooseWall(e.target.value)}
        >
          <option value="">The one you click</option>
          {props.walls.map((w) => (
            <option key={w.objectid} value={w.objectid}>
              {w.name} · {w.description}
            </option>
          ))}
        </select>
      </div>
      <Metres
        label="From the left"
        hint="From the wall's left end to the opening's left side."
        value={draft.offset}
        onChange={(offset) => set({ offset })}
      />
      <Metres
        label="Above the base"
        hint="0 stands it on the wall's base, as a door."
        value={draft.sill}
        onChange={(sill) => set({ sill })}
      />
      <Metres
        label="Width"
        hint="Across the wall."
        value={draft.width}
        onChange={(width) => set({ width })}
      />
      <Metres
        label="Height"
        hint="Up the wall."
        value={draft.height}
        onChange={(height) => set({ height })}
      />
      <details className="inspector-more" open={draft.across !== "1" || draft.up !== "1"}>
        <summary>Repeat it across and up the wall</summary>
        <Metres
          id="repeat-across"
          label="Across"
          hint="How many in a row, this one first."
          unit="×"
          value={draft.across}
          onChange={(across) => set({ across })}
        />
        <Metres
          id="repeat-across-every"
          label="Every"
          hint="From one's left side to the next's."
          value={draft.acrossEvery}
          onChange={(acrossEvery) => set({ acrossEvery })}
        />
        <Metres
          id="repeat-up"
          label="Up"
          hint="How many rows, as for storeys."
          unit="×"
          value={draft.up}
          onChange={(up) => set({ up })}
        />
        <Metres
          id="repeat-up-every"
          label="Every"
          hint="From one row's sill to the next's."
          value={draft.upEvery}
          onChange={(upEvery) => set({ upEvery })}
        />
      </details>
      <ToolProblems problems={opener.built?.ok === false ? opener.built.problems : []} />
      <ToolActions
        replacing={opener.replacing}
        ready={opener.built?.ok === true}
        onCancel={opener.discard}
      >
        {opener.placing && (
          <button
            type="button"
            className="link-button"
            onClick={() => opener.place(draft.kind, draft.wall)}
          >
            Start again
          </button>
        )}
      </ToolActions>
    </form>
  );
}
