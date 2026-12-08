import type { Vec3 } from "@epsq/geometry";

/** What the 3D view reports for the status bar. */
export interface ViewStatus {
  /** How much of the area around the camera is shown. */
  readonly area?: string | undefined;
  /** The area loaded and shown: its Earth-centred centre and half-side in metres. */
  readonly shown?: { readonly centre: Vec3; readonly radius: number } | undefined;
  /** The pointer hit or the proposed vertex, in the database CRS. */
  readonly pointer?:
    | { readonly at: Vec3; readonly srid: number; readonly drawing?: boolean }
    | undefined;
}

const metres = (n: number) =>
  n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * The thin bar under everything: what the 3D view shows, what is selected, and where the
 * pointer is in the database's coordinates, as surveying and GIS tools show it.
 */
export function StatusBar(props: {
  readonly status: ViewStatus;
  /** Name of the selected feature, if any. */
  readonly selected: string | undefined;
}) {
  const { area, pointer } = props.status;
  return (
    <footer className="status-bar">
      <span role="status">{area}</span>
      <span>
        {props.selected === undefined ? "Nothing selected" : `Selected: ${props.selected}`}
      </span>
      {pointer !== undefined && (
        <span
          className="status-pointer"
          title={
            pointer.drawing
              ? "The proposed vertex, in the database CRS"
              : "The point under the pointer, in the database CRS"
          }
        >
          x {metres(pointer.at[0])} · y {metres(pointer.at[1])} · z {metres(pointer.at[2])} · EPSG:
          {pointer.srid}
        </span>
      )}
    </footer>
  );
}
