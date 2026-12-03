/**
 * Plain-language labels derived from CityGML names until the registry's label layer (M1)
 * provides curated, translated ones: `bldg:roofType` → "Roof type".
 */
export function label(qualifiedName: string): string {
  const local = qualifiedName.slice(qualifiedName.indexOf(":") + 1);
  const words = local
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Short unit symbol for a unit-of-measure URI or URN (`urn:adv:uom:m` → "m"). */
export function unitSymbol(uom: string): string {
  return uom.split(/[:#/]/).at(-1) || uom;
}
