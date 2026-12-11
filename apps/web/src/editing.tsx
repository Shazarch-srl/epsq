import {
  type AddBuildingPartsParams,
  type ChangeClassParams,
  type CreateFeatureParams,
  compensation,
  type DomainOperation,
  groupOperations,
  type MergeFeaturesParams,
  type NewFeature,
  type NewGroup,
  type PropertyInput,
  parseOperation,
  type RemoveFeatureParams,
  type Source,
  type SplitFeatureParams,
  type TextureSurfaceParams,
} from "@epsq/core";
import { type CodelistView, classLabel, classPlural, label, type TypeView } from "@epsq/schema";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useBeginActivity, useTrackActivity } from "./activity.tsx";
import { get, type Resource, send, useResource } from "./api.ts";
import type { ChangeSetView, FeatureVersion, Profile } from "./api-types.ts";

const OPEN_KEY = "epsq.openChangeSet";

/** The registry parts forms are built from, with the profile's code list bindings. */
export interface FormRegistry {
  readonly types: ReadonlyMap<string, TypeView>;
  readonly codelists: ReadonlyMap<string, CodelistView>;
  /** Property → the code list its codes without a code space come from (the profile's). */
  readonly defaultCodeLists: Readonly<Record<string, string>>;
}

/** One step that ⌘Z takes back: what it did, and the operations that undo and redo it. */
interface Step {
  readonly name: string;
  readonly undo: readonly DomainOperation[];
  readonly redo: readonly DomainOperation[];
}

export interface Editing {
  /** Name of the identified person; undefined when nobody is identified. */
  readonly person: string | undefined;
  /**
   * Why nothing can be edited, in words for the person (access is still being checked or could
   * not be, nobody is identified, or the database role may not write); undefined when editing
   * is possible.
   */
  readonly readOnly: string | undefined;
  /** True until the server has said who is editing and whether they may. */
  readonly checkingAccess: boolean;
  /** The change set being worked on, if any. */
  readonly open: ChangeSetView | undefined;
  /** True while the open change set can take edits (draft or validated). */
  readonly canEdit: boolean;
  readonly busy: boolean;
  /** What went wrong with the last action, in words for the person. */
  readonly problem: string | undefined;
  readonly registry: FormRegistry | undefined;
  /** The project's completeness profile, once loaded. */
  readonly profile: Profile | undefined;
  /** Bumped by every commit, so views fetch the new versions. */
  readonly dataVersion: number;
  create(intent: string): Promise<boolean>;
  openChangeSet(id: string | undefined): void;
  setProperty(
    objectids: readonly string[],
    property: string,
    values: readonly PropertyInput[],
  ): Promise<boolean>;
  revertProperty(objectids: readonly string[], property: string): Promise<boolean>;
  createFeature(feature: NewFeature, generator: CreateFeatureParams["generator"]): Promise<boolean>;
  /** Drop a feature created in this change set. */
  revertCreation(objectid: string): Promise<boolean>;
  addBuildingParts(params: AddBuildingPartsParams): Promise<boolean>;
  revertBuildingParts(objectid: string): Promise<boolean>;
  /** Give a current feature new geometry (ADR-0017). */
  reshapeFeature(
    feature: NewFeature,
    generator: CreateFeatureParams["generator"],
  ): Promise<boolean>;
  /** Drop a reshape made in this change set. */
  revertReshape(objectid: string): Promise<boolean>;
  /** Cut a current feature in pieces; `feature` is the one that continues it (ADR-0018). */
  splitFeature(params: SplitFeatureParams): Promise<boolean>;
  /** Drop a split made in this change set. */
  revertSplit(objectid: string): Promise<boolean>;
  /** Join current features into one; `feature` is the one that continues (ADR-0018). */
  mergeFeatures(params: MergeFeaturesParams): Promise<boolean>;
  /** Drop a merge made in this change set. */
  revertMerge(objectid: string): Promise<boolean>;
  /** Lay a rectified facade image on a surface as a texture, or take it off (ADR-0025). */
  textureSurface(params: TextureSurfaceParams): Promise<boolean>;
  /** Drop what the change set does to a surface's texture in a theme. */
  revertTexture(objectid: string, theme: string): Promise<boolean>;
  /** End a current construction; a new one of another class takes its place (ADR-0028). */
  changeClass(params: ChangeClassParams): Promise<boolean>;
  /** Drop a class change made in this change set. */
  revertClassChange(objectid: string): Promise<boolean>;
  removeFeature(params: RemoveFeatureParams): Promise<boolean>;
  revertRemoval(objectid: string): Promise<boolean>;
  /** Make a group of current features (ADR-0019); one step to undo. */
  makeGroup(group: NewGroup): Promise<boolean>;
  addSource(sourceId: string): Promise<boolean>;
  createSource(source: Omit<Source, "id">): Promise<Source | undefined>;
  validate(): Promise<boolean>;
  /** What ⌘Z would take back, in words; undefined when there is nothing. */
  readonly undoName: string | undefined;
  /** What ⇧⌘Z would do again, in words; undefined when there is nothing. */
  readonly redoName: string | undefined;
  undo(): Promise<void>;
  redo(): Promise<void>;
  commit(): Promise<readonly FeatureVersion[] | undefined>;
  reject(): Promise<boolean>;
  waive(findingId: string, reason: string): Promise<boolean>;
}

const EditingContext = createContext<Editing | undefined>(undefined);

/** What `/me` answers: the identified person, and why they may not write if they may not. */
export interface Access {
  readonly person: { readonly name: string } | null;
  readonly readOnly?: string;
}

/**
 * Why nothing can be edited, read from the `/me` answer: while it loads, when it fails, when
 * the role may not write or nobody is identified. Undefined when editing is possible.
 */
export function accessRefusal(me: Resource<Access> | undefined): string | undefined {
  if (me === undefined || me.status === "loading") return "checking editing access";
  // Callers add their own punctuation after the reason.
  if (me.status === "error")
    return `editing access could not be checked: ${me.message.replace(/\.$/, "")}`;
  if (me.data.readOnly !== undefined) return me.data.readOnly;
  return me.data.person === null ? "no person is identified" : undefined;
}

/**
 * Why a change to `what` ("a class change") cannot be made now: the model is read-only, or
 * the open change set can no longer change. Undefined when it can, or when no change set is
 * open and one can be started for it.
 */
export function editRefusal(
  editing: Pick<Editing, "readOnly" | "open" | "canEdit">,
  what: string,
): string | undefined {
  if (editing.readOnly !== undefined) return `Read-only: ${editing.readOnly}`;
  return editing.open !== undefined && !editing.canEdit
    ? `This change set is ${editing.open.changeSet.status} and can no longer change; close it to add ${what}`
    : undefined;
}

/** The editing state shared by the change-set bar, the Change set tab and the inspector. */
export function useEditing(): Editing {
  const editing = useContext(EditingContext);
  if (editing === undefined) throw new Error("useEditing outside EditingProvider");
  return editing;
}

export function EditingProvider(props: { readonly children: ReactNode }) {
  const begin = useBeginActivity();
  const track = useTrackActivity();
  const me = useResource<Access>("/me", "Checking editing access");
  const types = useResource<TypeView[]>("/registry/types", "Loading property definitions");
  const codelists = useResource<CodelistView[]>(
    "/registry/codelists",
    "Loading property definitions",
  );
  const profile = useResource<Profile>("/profile", "Loading the project profile");
  const [openId, setOpenId] = useState<string | undefined>(
    () => localStorage.getItem(OPEN_KEY) ?? undefined,
  );
  const [open, setOpen] = useState<ChangeSetView>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [dataVersion, setDataVersion] = useState(0);
  const [reloads, setReloads] = useState(0);
  // Steps of this session in the open change set, for ⌘Z and ⇧⌘Z.
  const [done, setDone] = useState<readonly Step[]>([]);
  const [undone, setUndone] = useState<readonly Step[]>([]);

  const openChangeSet = useCallback((id: string | undefined) => {
    if (id === undefined) localStorage.removeItem(OPEN_KEY);
    else localStorage.setItem(OPEN_KEY, id);
    setOpenId(id);
    setProblem(undefined);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `reloads` fetches the change set again.
  useEffect(() => {
    if (openId === undefined) {
      setOpen(undefined);
      return;
    }
    let current = true;
    const end = begin("Opening the change set");
    void get<ChangeSetView>(`/change-sets/${openId}`)
      .then((read) => {
        if (!current) return;
        if (read.ok) setOpen(read.data);
        // One this browser remembers that the database no longer has: forget it.
        else if (read.httpStatus === 404) openChangeSet(undefined);
        else setProblem(`Could not open the change set: ${read.message}`);
      })
      .finally(end);
    return () => {
      current = false;
      end();
    };
  }, [begin, openId, openChangeSet, reloads]);

  /** Run one write; on success its answer becomes the open change set. */
  const act = useCallback(
    async <T extends Partial<ChangeSetView>>(label: string, path: string, body?: unknown) => {
      setBusy(true);
      setProblem(undefined);
      const sent = await track(label, () => send<T>("POST", path, body));
      setBusy(false);
      if (!sent.ok) {
        setProblem(sent.message);
        return undefined;
      }
      const { changeSet, findings } = sent.data;
      if (changeSet !== undefined && findings !== undefined) setOpen({ changeSet, findings });
      return sent.data;
    },
    [track],
  );

  const id = open?.changeSet.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: another change set, other steps.
  useEffect(() => {
    setDone([]);
    setUndone([]);
  }, [id]);

  const editing = useMemo((): Editing => {
    const status = open?.changeSet.status;
    /** Append operations in order, then validate: validation follows every change. */
    const append = async (operations: readonly DomainOperation[]) => {
      for (const o of operations) {
        const sent = await act("Saving changes", `/change-sets/${id}/operations`, {
          name: o.name,
          params: o.params,
        });
        if (sent === undefined) return false;
      }
      await act("Validating changes", `/change-sets/${id}/validate`);
      return true;
    };
    const operation = async (name: string, params: unknown) => {
      const parsed = parseOperation(name, params);
      // The server words what is wrong with an operation that does not parse.
      if (!parsed.ok || open === undefined) return append([{ name, params } as DomainOperation]);
      const undo = compensation(open.changeSet.operations, parsed.value);
      if (!(await append([parsed.value]))) return false;
      if (undo.length > 0) {
        setDone((steps) => [
          ...steps,
          { name: stepName(parsed.value), undo, redo: [parsed.value] },
        ]);
        setUndone([]);
      }
      return true;
    };
    const person = me?.status === "ok" ? (me.data.person?.name ?? undefined) : undefined;
    const readOnly = accessRefusal(me);
    return {
      person,
      readOnly,
      checkingAccess: me === undefined || me.status === "loading",
      open,
      canEdit: readOnly === undefined && (status === "draft" || status === "validated"),
      busy,
      problem,
      registry:
        types?.status === "ok" && codelists?.status === "ok"
          ? {
              types: new Map(types.data.map((t) => [t.name, t])),
              codelists: new Map(codelists.data.map((c) => [c.url, c])),
              defaultCodeLists: profile?.status === "ok" ? profile.data.codeLists : {},
            }
          : undefined,
      profile: profile?.status === "ok" ? profile.data : undefined,
      dataVersion,
      async create(intent) {
        const created = await act<ChangeSetView>("Starting the change set", "/change-sets", {
          intent,
        });
        if (created !== undefined) openChangeSet(created.changeSet.id);
        return created !== undefined;
      },
      openChangeSet,
      setProperty: (objectids, property, values) =>
        operation("set-property", { objectids, property, values }),
      revertProperty: (objectids, property) =>
        operation("revert-property", { objectids, property }),
      createFeature: (feature, generator) =>
        operation("create-feature", generator === undefined ? { feature } : { feature, generator }),
      revertCreation: (objectid) => operation("revert-creation", { objectid }),
      addBuildingParts: (params) => operation("add-building-parts", params),
      revertBuildingParts: (objectid) => operation("revert-building-parts", { objectid }),
      reshapeFeature: (feature, generator) =>
        operation(
          "reshape-feature",
          generator === undefined ? { feature } : { feature, generator },
        ),
      revertReshape: (objectid) => operation("revert-reshape", { objectid }),
      splitFeature: (params) => operation("split-feature", params),
      revertSplit: (objectid) => operation("revert-split", { objectid }),
      mergeFeatures: (params) => operation("merge-features", params),
      revertMerge: (objectid) => operation("revert-merge", { objectid }),
      textureSurface: (params) => operation("texture-surface", params),
      revertTexture: (objectid, theme) => operation("revert-texture", { objectid, theme }),
      changeClass: (params) => operation("change-feature-class", params),
      removeFeature: (params) => operation("remove-feature", params),
      revertRemoval: (objectid) => operation("revert-removal", { objectid }),
      revertClassChange: (objectid) => operation("revert-class-change", { objectid }),
      async makeGroup(group) {
        const operations = groupOperations(group);
        if (!(await append(operations))) return false;
        const undo: DomainOperation[] = [
          { name: "revert-creation", params: { objectid: group.objectid } },
        ];
        setDone((steps) => [
          ...steps,
          { name: `group ${group.name.trim()} made`, undo, redo: operations },
        ]);
        setUndone([]);
        return true;
      },
      async addSource(sourceId) {
        if (
          (await act("Adding the source", `/change-sets/${id}/sources`, { sourceId })) === undefined
        )
          return false;
        await act("Validating changes", `/change-sets/${id}/validate`);
        return true;
      },
      async createSource(source) {
        setBusy(true);
        const sent = await track("Creating the source", () =>
          send<Source>("POST", "/sources", source),
        );
        setBusy(false);
        if (!sent.ok) setProblem(sent.message);
        return sent.ok ? sent.data : undefined;
      },
      validate: () =>
        act("Validating changes", `/change-sets/${id}/validate`).then((r) => r !== undefined),
      undoName: done.at(-1)?.name,
      redoName: undone.at(-1)?.name,
      async undo() {
        const step = done.at(-1);
        if (step === undefined || busy || !(await append(step.undo))) return;
        setDone((steps) => steps.slice(0, -1));
        setUndone((steps) => [...steps, step]);
      },
      async redo() {
        const step = undone.at(-1);
        if (step === undefined || busy || !(await append(step.redo))) return;
        setUndone((steps) => steps.slice(0, -1));
        setDone((steps) => [...steps, step]);
      },
      async commit() {
        const done = await act<ChangeSetView & { versions: FeatureVersion[] }>(
          "Committing changes",
          `/change-sets/${id}/commit`,
        );
        if (done === undefined) return undefined;
        setDataVersion((v) => v + 1);
        return done.versions;
      },
      reject: () =>
        act("Rejecting the change set", `/change-sets/${id}/reject`).then((r) => r !== undefined),
      async waive(findingId, reason) {
        const waived = await act("Saving the waiver", `/findings/${findingId}/waive`, { reason });
        if (waived === undefined) return false;
        setReloads((n) => n + 1); // the answer is the finding, not the change set
        return true;
      },
    };
  }, [
    me,
    types,
    codelists,
    profile,
    open,
    busy,
    problem,
    dataVersion,
    act,
    track,
    id,
    openChangeSet,
    done,
    undone,
  ]);

  return <EditingContext.Provider value={editing}>{props.children}</EditingContext.Provider>;
}

/** A step in words, as Undo and Redo name it. */
function stepName(operation: DomainOperation): string {
  switch (operation.name) {
    case "set-property":
      return `${label(operation.params.property)} set`;
    case "revert-property":
      return `${label(operation.params.property)} edit dropped`;
    case "create-feature":
      return `${classLabel(operation.params.feature.className)} added`;
    case "revert-creation":
      return "new feature removed";
    case "reshape-feature":
      return `${classLabel(operation.params.feature.className)} reshaped`;
    case "revert-reshape":
      return "reshape dropped";
    case "split-feature":
      return `${classLabel(operation.params.feature.className)} split`;
    case "revert-split":
      return "split dropped";
    case "merge-features":
      return `${classPlural(operation.params.feature.className)} merged`;
    case "add-building-parts":
      return "building parts added";
    case "revert-building-parts":
      return "building parts dropped";
    case "revert-merge":
      return "merge dropped";
    case "texture-surface":
      return operation.params.image === undefined ? "texture taken off" : "texture laid";
    case "revert-texture":
      return "texture dropped";
    case "remove-feature":
      return "feature removal proposed";
    case "revert-removal":
      return "feature removal dropped";
    case "change-feature-class":
      return `class changed to ${classLabel(operation.params.className).toLowerCase()}`;
    case "revert-class-change":
      return "class change dropped";
  }
}
