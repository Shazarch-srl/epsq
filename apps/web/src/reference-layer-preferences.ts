import { useState } from "react";

type Preference = "hidden-terrain" | "see-through-terrain" | "hidden-map";
type LayerIds = ReadonlySet<string>;

/** Read the layer IDs a browser saved, ignoring unreadable or invalid values. */
export function readLayerIds(saved: string | null): LayerIds {
  if (saved === null) return new Set();
  try {
    const ids: unknown = JSON.parse(saved);
    if (Array.isArray(ids))
      return new Set(ids.filter((id): id is string => typeof id === "string"));
  } catch {
    // Older or damaged browser data is treated as an unset preference.
  }
  return new Set();
}

/** Restore a personal view preference before the layer catalog arrives, and save changes. */
export function useReferenceLayerPreference(
  preference: Preference,
): [ids: LayerIds, setIds: (ids: LayerIds) => void, saved: boolean] {
  const key = `epsq.reference-layers.${preference}`;
  const [ids, setIds] = useState<LayerIds>(() => {
    try {
      return readLayerIds(localStorage.getItem(key));
    } catch {
      // The browser may disallow storage. The view still works for this visit.
      return new Set();
    }
  });
  const [saved, setSaved] = useState(true);
  return [
    ids,
    (next) => {
      setIds(next);
      try {
        localStorage.setItem(key, JSON.stringify([...next]));
        setSaved(true);
      } catch {
        setSaved(false);
      }
    },
    saved,
  ];
}
