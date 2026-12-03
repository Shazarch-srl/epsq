/**
 * Plain-language labels derived from CityGML names until the registry's label layer
 * provides curated ones: `bldg:roofType` → "Roof type", `core:lod2Solid` → "LoD 2 solid".
 */
export function label(qualifiedName: string): string {
  const local = qualifiedName.slice(qualifiedName.indexOf(":") + 1);
  const words = local
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase();
  // Levels of detail read as "LoD 2", the way OGC 20-010 §6.2 writes them.
  const text = words.replace(/\blod ?(\d)?/g, (_, n?: string) => (n ? `LoD ${n}` : "LoD"));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Short unit symbol for a unit-of-measure URI or URN (`urn:adv:uom:m` → "m"). */
export function unitSymbol(uom: string): string {
  return uom.split(/[:#/]/).at(-1) || uom;
}
