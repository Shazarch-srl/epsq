/**
 * What the panels ask of the 3D view for references (ADR-0022): a point clicked in it instead
 * of a selection, the surface whose points are matched, images laid on walls, the corners of a
 * shown surface, and the model's textures of one appearance theme (ADR-0025).
 */
import { type PlaneFrame, pickOnPlane, type Ray, type Vec3 } from "@epsq/geometry";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ImageryLayer, ShownSurface } from "./viewport/viewport.ts";

/** A click in the 3D view gives a point, snapped to a corner near it, to `onPoint`. */
export interface PointRequest {
  /** What the point is for, said in the view while it waits. */
  readonly purpose: string;
  /** The plane the point lies on, if it must: a click off it takes where the sight meets it. */
  readonly plane?: PlaneFrame;
  readonly onPoint: (point: Vec3) => void;
}

/**
 * The point a click gives a request: the one picked under the pointer (undefined off everything
 * shown) or, when the request wants a plane, where the line of sight meets it.
 */
export function pointFor(
  request: PointRequest | undefined,
  picked: Vec3 | undefined,
  sight: Ray,
): Vec3 | undefined {
  return request?.plane === undefined ? picked : pickOnPlane(request.plane, sight, picked);
}

interface ReferenceView {
  readonly pointRequest: PointRequest | undefined;
  readonly requestPoint: (request: PointRequest | undefined) => void;
  /** Images laid on walls, by id, as the view draws them. */
  readonly facades: ReadonlyMap<string, ImageryLayer>;
  readonly showFacade: (id: string, layer: ImageryLayer | undefined) => void;
  /** A shown surface's corners and the side it faces. */
  readonly surfaceOf: (objectid: string) => ShownSurface | undefined;
  /** The view says how to read a surface. */
  readonly provideSurfaces: (read: (objectid: string) => ShownSurface | undefined) => void;
  /** Counts the times the view drew other features: a surface not shown may be now. */
  readonly surfacesDrawn: number;
  readonly drewSurfaces: () => void;
  /** The appearance theme whose textures the view draws (`null`: those without a theme). */
  readonly textureTheme: { readonly theme: string | null } | undefined;
  readonly showTextures: (shown: { readonly theme: string | null } | undefined) => void;
  /** The surface a facade image's points are being matched on: the view faces it. */
  readonly matchedSurface: string | undefined;
  readonly matchOn: (objectid: string | undefined) => void;
}

const Context = createContext<ReferenceView | undefined>(undefined);

export function ReferenceViewProvider(props: { readonly children: ReactNode }) {
  const [pointRequest, requestPoint] = useState<PointRequest>();
  const [facades, setFacades] = useState<ReadonlyMap<string, ImageryLayer>>(new Map());
  const surfaces = useRef<(objectid: string) => ShownSurface | undefined>(() => undefined);
  const showFacade = useCallback((id: string, layer: ImageryLayer | undefined) => {
    setFacades((current) => {
      const next = new Map(current);
      if (layer === undefined) next.delete(id);
      else next.set(id, layer);
      return next;
    });
  }, []);
  const [surfacesDrawn, setSurfacesDrawn] = useState(0);
  const [textureTheme, showTextures] = useState<{ readonly theme: string | null }>();
  const [matchedSurface, matchOn] = useState<string>();
  const drewSurfaces = useCallback(() => setSurfacesDrawn((n) => n + 1), []);
  const surfaceOf = useCallback((objectid: string) => surfaces.current(objectid), []);
  const provideSurfaces = useCallback((read: (objectid: string) => ShownSurface | undefined) => {
    surfaces.current = read;
  }, []);
  const value = useMemo(
    (): ReferenceView => ({
      pointRequest,
      requestPoint,
      facades,
      showFacade,
      surfaceOf,
      provideSurfaces,
      surfacesDrawn,
      drewSurfaces,
      textureTheme,
      showTextures,
      matchedSurface,
      matchOn,
    }),
    [
      pointRequest,
      facades,
      showFacade,
      surfaceOf,
      provideSurfaces,
      surfacesDrawn,
      drewSurfaces,
      textureTheme,
      matchedSurface,
    ],
  );
  return <Context.Provider value={value}>{props.children}</Context.Provider>;
}

export function useReferenceView(): ReferenceView {
  const view = useContext(Context);
  if (view === undefined) throw new Error("useReferenceView needs a ReferenceViewProvider");
  return view;
}
