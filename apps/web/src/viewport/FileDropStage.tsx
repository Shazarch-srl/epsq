import { type ReactNode, useRef, useState } from "react";
import { Icon } from "../icons.tsx";

/** Highlight the 3D view while files can be dropped for import. */
export function FileDropStage(props: {
  readonly children: ReactNode;
  readonly onDropFile: (files: readonly File[]) => void;
}) {
  const depth = useRef(0);
  const [dragging, setDragging] = useState(false);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the Import button provides keyboard access.
    <div
      className="viewport-stage"
      onDragEnter={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        depth.current += 1;
        setDragging(true);
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setDragging(false);
      }}
      onDrop={(event) => {
        depth.current = 0;
        setDragging(false);
        const files = [...event.dataTransfer.files];
        if (files.length === 0) return;
        event.preventDefault();
        props.onDropFile(files);
      }}
    >
      {props.children}
      {dragging && (
        <div className="file-drop-overlay" aria-hidden="true">
          <div className="file-drop-message">
            <Icon name="import" size={32} />
            <strong>Drop files to import</strong>
            <span>CityGML, Blender package, footprints, terrain or map data</span>
          </div>
        </div>
      )}
    </div>
  );
}
