/** Linear RGB per surface class; spike-only, the product will style from the registry. */
export function classColor(className: string): [number, number, number] {
  if (className.endsWith("RoofSurface")) return [0.62, 0.22, 0.16];
  if (className.endsWith("GroundSurface")) return [0.3, 0.3, 0.3];
  return [0.85, 0.83, 0.78];
}
