/**
 * Windows and doors in the walls of a selected building or part (R8, ADR-0024): click two
 * opposite corners on a wall, snapped to its ends and base and to its other openings, or type
 * where the opening goes; correct or remove it later. Each change is one `reshape-feature` of
 * the feature's LoD 3 shell; LoD 2 stays as it is.
 */
import { type NewFeature, OPENINGS } from "@epsq/core";
import {
  inWall,
  OPENING_CLASS,
  type Opening,
  type OpeningKind,
  pendingShell,
  readOpenings,
  rectangleBetween,
  type Shell3,
  shapeOpenings,
  snapInWall,
  type Vec2,
  type Vec3,
  type WallFrame,
  wallAt,
  wallFrame,
} from "@epsq/geometry";
import { classLabel } from "@epsq/schema";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePendingActivity, useTrackActivity } from "./activity.tsx";
import { useEditing } from "./editing.tsx";
import { Term } from "./help.tsx";
import { Icon } from "./icons.tsx";
import { transform } from "./new-feature.tsx";
import { Metres, ToolActions, ToolHeader, ToolProblems } from "./tool-parts.tsx";

/** A feature as the tool starts from it: the selection or one that contains it. */
export interface OpeningTarget {
  readonly id: number;
  readonly objectid: string;
  readonly className: string;
}

/** The opening being placed or corrected, its sizes as typed. */
interface OpeningDraft {
  readonly wall: string;
  readonly objectid: string;
  readonly isNew: boolean;
  readonly kind: OpeningKind;
  readonly offset: string;
  readonly sill: string;
  readonly width: string;
  readonly height: string;
}

type Read =
  | { readonly status: "loading" }
  | { readonly status: "ok"; readonly shell: Shell3 }
  | { readonly status: "error"; readonly message: string };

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
  /** The 3D view puts down the opening's corners while this is true. */
  readonly placing: boolean;
  readonly corners: readonly Vec3[];
  readonly built:
    | { readonly ok: true; readonly feature: NewFeature }
    | { readonly ok: false; readonly problems: string[] }
    | undefined;
  /** The new shape to draw in place of the target, while an opening is placed. */
  readonly preview: NewFeature | undefined;
  /** Start on the selection: a building or part, one of its walls or one of their openings. */
  start(selection: OpeningTarget, containers: readonly OpeningTarget[]): void;
  place(kind: OpeningKind, wall?: string): void;
  edit(objectid: string): void;
  setDraft(patch: Partial<OpeningDraft>): void;
  /** Leave the opening under way; the tool stays open. */
  discard(): void;
  addPoint(ecef: Vec3): void;
  remove(objectid: string): Promise<void>;
  cancel(): void;
  add(): Promise<void>;
}

/** Pointer snaps reach this far (m) to a wall's ends and base and to other openings. */
const SNAP = 0.1;
const metres = (value: number) => (Math.round(value * 100) / 100).toString();
const num = (text: string) => (text.trim() === "" ? Number.NaN : Number(text));

async function readShell(id: number): Promise<Shell3 | undefined> {
  return fetch(`/api/features/${id}/shell`)
    .then(async (response) => (response.ok ? ((await response.json()) as Shell3) : undefined))
    .catch(() => undefined);
}

const framesOf = (shell: Shell3) =>
  new Map(
    shell.surfaces.flatMap((s) => {
      const framed = wallFrame(s);
      return framed.ok ? [[s.objectid, framed.frame] as const] : [];
    }),
  );

export function useOpener(): Opener {
  const editing = useEditing();
  const track = useTrackActivity();
  const [target, setTarget] = useState<OpeningTarget>();
  const [read, setRead] = useState<Read>();
  const [draft, setDraftState] = useState<OpeningDraft>();
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [placing, setPlacing] = useState(false);
  // Once the walls are read, the tool goes on with what was selected.
  const [focus, setFocus] = useState<{
    readonly edit?: string;
    readonly place?: string | undefined;
  }>();
  const [points, setPoints] = useState<readonly { ecef: Vec3; at: Vec2 }[]>([]);
  const pointsRef = useRef(points);
  pointsRef.current = points;
  usePendingActivity("Loading the walls for openings", read?.status === "loading");

  // What this change set already did to the target: a pending openings reshape continues it.
  const operations = editing.open?.changeSet.operations;
  const pending = useMemo(() => {
    if (target === undefined || operations === undefined) return undefined;
    const last = operations.findLast((op) => {
      const feature = (op.params as { feature?: NewFeature }).feature;
      return feature?.objectid === target.objectid || op.params.objectid === target.objectid;
    });
    if (last === undefined || last.name !== "reshape-feature") return undefined;
    const { feature, generator } = last.params as {
      feature: NewFeature;
      generator?: { tool?: string };
    };
    return generator?.tool === OPENINGS.tool ? feature : ("other" as const);
  }, [target, operations]);

  const shell = useMemo(() => {
    if (read?.status !== "ok") return undefined;
    return pending === undefined || pending === "other"
      ? read.shell
      : pendingShell(read.shell, pending);
  }, [read, pending]);
  const frames = useMemo(() => (shell === undefined ? undefined : framesOf(shell)), [shell]);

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
    setPoints([]);
    setTarget(selection);
    setRead({ status: "loading" });
    void (async () => {
      // The nearest of the selection and what contains it whose walls take openings.
      for (const candidate of [selection, ...[...containers].reverse()]) {
        const found = await readShell(candidate.id);
        if (found === undefined) break;
        if (framesOf(found).size === 0) continue;
        setTarget(candidate);
        setRead({ status: "ok", shell: found });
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
          "It has no walls that take openings. Select one of its building parts, or a wall: openings go in vertical walls made of one polygon.",
      });
    })();
  }, []);

  const place = useCallback((kind: OpeningKind, wall = "") => {
    setDraftState({
      wall,
      objectid: `epsq-${crypto.randomUUID()}`,
      isNew: true,
      kind,
      offset: "",
      sill: "",
      width: "",
      height: "",
    });
    setPoints([]);
    setPlacing(true);
  }, []);

  const edit = useCallback(
    (objectid: string) => {
      if (openings?.ok !== true) return;
      for (const [wall, list] of openings.byWall) {
        const o = list.find((x) => x.objectid === objectid);
        if (o === undefined) continue;
        setDraftState({
          wall,
          objectid,
          isNew: false,
          kind: o.kind,
          offset: metres(o.offset),
          sill: metres(o.sill),
          width: metres(o.width),
          height: metres(o.height),
        });
        setPoints([]);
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

  // Corners are taken in the order they were clicked, though their transforms may not return so.
  const corner = useRef(Promise.resolve());
  const addPoint = useCallback(
    (ecef: Vec3) => {
      const read = track("Placing a corner of the opening", () => transform([ecef], "database"));
      corner.current = corner.current.then(() =>
        read.then((crs) => {
          const p = crs?.[0];
          const current = draftRef.current;
          const before = pointsRef.current;
          if (p === undefined || shell === undefined || frames === undefined) return;
          if (current === undefined || before.length >= 2) return;
          // The first corner picks the wall when none is chosen; later ones lie in its plane.
          const found = current.wall === "" ? wallAt(shell, p) : undefined;
          const wall = found?.wall ?? current.wall;
          const frame: WallFrame | undefined = frames.get(wall);
          if (frame === undefined) return;
          const { at } = snapInWall(
            found?.at ?? inWall(frame, p).at,
            frame,
            othersIn(wall, current.objectid),
            SNAP,
          );
          const next = [...before, { ecef, at }];
          pointsRef.current = next;
          setPoints(next);
          const [a, b] = next;
          if (a === undefined || b === undefined) {
            draftRef.current = { ...current, wall };
            setDraftState(draftRef.current);
            return;
          }
          setPlacing(false);
          const r = rectangleBetween(a.at, b.at);
          setDraftState({
            ...current,
            wall,
            offset: metres(r.offset),
            sill: metres(r.sill),
            width: metres(r.width),
            height: metres(r.height),
          });
        }),
      );
    },
    [track, shell, frames, othersIn],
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
      return result.ok ? result : { ok: false, problems: result.problems.map((p) => p.message) };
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
    const opening: Opening = {
      objectid: draft.objectid,
      kind: draft.kind,
      offset,
      sill,
      width,
      height,
    };
    const byWall = new Map(openings.byWall);
    byWall.set(draft.wall, [...othersIn(draft.wall, draft.objectid), opening]);
    return shaped(byWall);
  }, [draft, openings, othersIn, shaped, placing]);

  const cancel = useCallback(() => {
    setTarget(undefined);
    setRead(undefined);
    setDraftState(undefined);
    setPlacing(false);
    setPoints([]);
  }, []);

  return {
    target,
    read,
    openings,
    draft,
    replacing: pending !== undefined && pending !== "other",
    placing,
    corners: points.map((p) => p.ecef),
    built,
    preview: built?.ok === true ? built.feature : undefined,
    start,
    place,
    edit,
    setDraft: (patch) =>
      setDraftState((current) => (current === undefined ? current : { ...current, ...patch })),
    addPoint,
    discard: () => {
      setDraftState(undefined);
      setPlacing(false);
      setPoints([]);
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
      };
      if (await editing.reshapeFeature(built.feature, { ...OPENINGS, inputs })) {
        setDraftState(undefined);
        setPoints([]);
      }
    },
  };
}

const KINDS = Object.keys(OPENING_CLASS) as OpeningKind[];
const kindLabel = (kind: OpeningKind) => classLabel(OPENING_CLASS[kind]);

/** The tool's panel in the inspector column. */
export function OpeningsPanel(props: { readonly opener: Opener }) {
  const { opener } = props;
  const { target, read, openings, draft } = opener;
  if (target === undefined) return null;
  const what = classLabel(target.className).toLowerCase();
  const walls =
    read?.status === "ok"
      ? read.shell.surfaces.filter((s) => wallFrame(s).ok).map((s) => s.objectid)
      : [];
  const wallName = (wall: string) => `Wall ${walls.indexOf(wall) + 1}`;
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
            <OpeningForm opener={opener} draft={draft} wallName={wallName} />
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
        {opener.placing
          ? draft.wall === ""
            ? "Click a corner of the opening on a wall."
            : opener.corners.length === 0
              ? `Click a corner of the opening on ${props.wallName(draft.wall).toLowerCase()}.`
              : "Click the opposite corner. Corners snap to the wall's ends and base and to other openings."
          : `${props.wallName(draft.wall)}, seen from outside. Type to adjust.`}
      </p>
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
