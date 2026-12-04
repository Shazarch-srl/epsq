import type { CreateFeatureParams, NewFeature, PropertyInput, Source } from "@gromatica/core";
import type { CodelistView, TypeView } from "@gromatica/schema";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { send, useResource } from "./api.ts";
import type { ChangeSetView, FeatureVersion, Profile } from "./api-types.ts";

const OPEN_KEY = "gromatica.openChangeSet";

/** The registry parts forms are built from, with the profile's code list bindings. */
export interface FormRegistry {
  readonly types: ReadonlyMap<string, TypeView>;
  readonly codelists: ReadonlyMap<string, CodelistView>;
  /** Property → the code list its codes without a code space come from (the profile's). */
  readonly defaultCodeLists: Readonly<Record<string, string>>;
}

export interface Editing {
  /** Name of the identified person; undefined when the editor is read-only. */
  readonly person: string | undefined;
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
  addSource(sourceId: string): Promise<boolean>;
  createSource(source: Omit<Source, "id">): Promise<Source | undefined>;
  validate(): Promise<boolean>;
  commit(): Promise<readonly FeatureVersion[] | undefined>;
  reject(): Promise<boolean>;
  waive(findingId: string, reason: string): Promise<boolean>;
}

const EditingContext = createContext<Editing | undefined>(undefined);

/** The editing state shared by the change-set bar, inspector and bottom panel. */
export function useEditing(): Editing {
  const editing = useContext(EditingContext);
  if (editing === undefined) throw new Error("useEditing outside EditingProvider");
  return editing;
}

export function EditingProvider(props: { readonly children: ReactNode }) {
  const me = useResource<{ person: { name: string } | null }>("/me");
  const types = useResource<TypeView[]>("/registry/types");
  const codelists = useResource<CodelistView[]>("/registry/codelists");
  const profile = useResource<Profile>("/profile");
  const [openId, setOpenId] = useState<string | undefined>(
    () => localStorage.getItem(OPEN_KEY) ?? undefined,
  );
  const [open, setOpen] = useState<ChangeSetView>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [dataVersion, setDataVersion] = useState(0);
  const [reloads, setReloads] = useState(0);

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
    fetch(`/api/change-sets/${openId}`)
      .then(async (response) => {
        if (!current) return;
        if (response.ok) setOpen((await response.json()) as ChangeSetView);
        else openChangeSet(undefined);
      })
      .catch(() => current && setProblem("Could not load the open change set."));
    return () => {
      current = false;
    };
  }, [openId, openChangeSet, reloads]);

  /** Run one write; on success its answer becomes the open change set. */
  const act = useCallback(
    async <T extends Partial<ChangeSetView>>(path: string, body?: unknown) => {
      setBusy(true);
      setProblem(undefined);
      const sent = await send<T>("POST", path, body);
      setBusy(false);
      if (!sent.ok) {
        setProblem(sent.message);
        return undefined;
      }
      const { changeSet, findings } = sent.data;
      if (changeSet !== undefined && findings !== undefined) setOpen({ changeSet, findings });
      return sent.data;
    },
    [],
  );

  const id = open?.changeSet.id;
  const editing = useMemo((): Editing => {
    const status = open?.changeSet.status;
    const operation = (name: string, params: unknown) =>
      act(`/change-sets/${id}/operations`, { name, params }).then((r) => r !== undefined);
    return {
      person: me?.status === "ok" ? (me.data.person?.name ?? undefined) : undefined,
      open,
      canEdit: status === "draft" || status === "validated",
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
        const created = await act<ChangeSetView>("/change-sets", { intent });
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
      addSource: (sourceId) =>
        act(`/change-sets/${id}/sources`, { sourceId }).then((r) => r !== undefined),
      async createSource(source) {
        setBusy(true);
        const sent = await send<Source>("POST", "/sources", source);
        setBusy(false);
        if (!sent.ok) setProblem(sent.message);
        return sent.ok ? sent.data : undefined;
      },
      validate: () => act(`/change-sets/${id}/validate`).then((r) => r !== undefined),
      async commit() {
        const done = await act<ChangeSetView & { versions: FeatureVersion[] }>(
          `/change-sets/${id}/commit`,
        );
        if (done === undefined) return undefined;
        setDataVersion((v) => v + 1);
        return done.versions;
      },
      reject: () => act(`/change-sets/${id}/reject`).then((r) => r !== undefined),
      async waive(findingId, reason) {
        const waived = await act(`/findings/${findingId}/waive`, { reason });
        if (waived === undefined) return false;
        setReloads((n) => n + 1); // the answer is the finding, not the change set
        return true;
      },
    };
  }, [me, types, codelists, profile, open, busy, problem, dataVersion, act, id, openChangeSet]);

  return <EditingContext.Provider value={editing}>{props.children}</EditingContext.Provider>;
}
