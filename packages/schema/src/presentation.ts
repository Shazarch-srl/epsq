/**
 * The presentation layer (ADR-0016, foreseen by ADR-0002): how CityGML modules and classes are
 * shown to people — a plain name, an icon, a colour and a short plain description — and where
 * the standard defines them. This is data keyed by qualified name; nothing branches on it. A
 * name it does not list (an ADE, a future version) falls back to its module's face, then to a
 * neutral one, and to the label derived from the name.
 */
import { label } from "./labels.ts";

/** One of the eight module colours of the editor's tokens (`--color-module-N`). */
export type Colour = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export interface ModuleFace {
  /** The module as people say it, e.g. "Buildings". */
  readonly name: string;
  /** An icon name of the editor's set (`apps/web/src/icons.tsx`). */
  readonly icon: string;
  readonly colour: Colour;
  /** What the module holds, in one plain sentence. */
  readonly summary: string;
  /** Anchor of the module's section in OGC 20-010 (§7, requirements classes). */
  readonly section: string;
}

export interface ClassFace {
  /** A plainer label than the one derived from the name. */
  readonly label?: string;
  /** The label for several, when adding "s" is wrong: furniture. */
  readonly plural?: string;
  readonly icon?: string;
  /** What it is, in one plain sentence; the OGC definition stays the registry's. */
  readonly summary?: string;
  /** How the 3D view shades it when not by which way it faces: openings look like glass. */
  readonly tone?: "opening";
}

/** The face a class or property is shown with, every part resolved. */
export interface Face {
  readonly label: string;
  readonly icon: string;
  readonly colour: Colour;
  /** The module's plain name, or the namespace alias when the module is not listed. */
  readonly module: string;
  readonly summary?: string;
  readonly tone?: "opening";
}

/** OGC 20-010, CityGML 3.0 Conceptual Model, as published (checked 2026-12-04). */
export const STANDARD_URL = "https://docs.ogc.org/is/20-010/20-010.html";

/** CityGML 3.0 modules by the namespace alias 3DCityDB v5 gives them (OGC 20-010 §6.1). */
const MODULES: Readonly<Record<string, ModuleFace>> = {
  core: {
    name: "Core",
    icon: "shape",
    colour: 8,
    summary:
      "What every city object shares: names, identifiers, levels of detail, spaces and surfaces.",
    section: "toc30",
  },
  app: {
    name: "Appearance",
    icon: "appearance",
    colour: 6,
    summary: "Textures and materials that give surfaces their look.",
    section: "toc31",
  },
  frn: {
    name: "City furniture",
    icon: "furniture",
    colour: 6,
    summary: "Fixed objects in streets and squares: benches, lamps, signs, bins, bollards.",
    section: "toc32",
  },
  grp: {
    name: "Groups",
    icon: "group",
    colour: 8,
    summary: "Named groups of city objects, such as a block or a project area.",
    section: "toc33",
  },
  dyn: {
    name: "Dynamizer",
    icon: "dynamizer",
    colour: 8,
    summary: "Values that change over time, such as sensor readings.",
    section: "toc34",
  },
  gen: {
    name: "Generics",
    icon: "object",
    colour: 8,
    summary:
      "Objects and attributes no other module defines; data providers use them for their own fields.",
    section: "toc35",
  },
  luse: {
    name: "Land use",
    icon: "land-use",
    colour: 5,
    summary:
      "Areas of the earth's surface dedicated to a use, such as housing, industry or farming.",
    section: "toc36",
  },
  pcl: {
    name: "Point clouds",
    icon: "point-cloud",
    colour: 8,
    summary: "Clouds of measured points that represent an object.",
    section: "toc37",
  },
  dem: {
    name: "Relief",
    icon: "relief",
    colour: 5,
    summary: "The shape of the terrain.",
    section: "toc38",
  },
  tran: {
    name: "Transportation",
    icon: "road",
    colour: 4,
    summary: "Roads, tracks, railways, waterways and squares, and the areas that make them up.",
    section: "toc39",
  },
  veg: {
    name: "Vegetation",
    icon: "tree",
    colour: 2,
    summary: "Trees and other single plants, and areas covered with plants.",
    section: "toc40",
  },
  vers: {
    name: "Versioning",
    icon: "versioning",
    colour: 8,
    summary: "Versions of the city model and the transitions between them.",
    section: "toc41",
  },
  wtr: {
    name: "Water",
    icon: "water",
    colour: 3,
    summary: "Rivers, lakes, ponds and seas, and the surfaces that bound them.",
    section: "toc42",
  },
  con: {
    name: "Construction",
    icon: "wall",
    colour: 7,
    summary:
      "What buildings, bridges and tunnels share: walls, roofs, openings, installations and heights.",
    section: "toc43",
  },
  brid: {
    name: "Bridges",
    icon: "bridge",
    colour: 7,
    summary: "Bridges, their parts, rooms and installations.",
    section: "toc44",
  },
  bldg: {
    name: "Buildings",
    icon: "building",
    colour: 1,
    summary: "Buildings, their parts, storeys, rooms, installations and furniture.",
    section: "toc45",
  },
  tun: {
    name: "Tunnels",
    icon: "tunnel",
    colour: 7,
    summary: "Tunnels, their parts, hollow spaces and installations.",
    section: "toc46",
  },
};

/** Classes whose derived label, icon or meaning is not plain enough on its own. */
const CLASSES: Readonly<Record<string, ClassFace>> = {
  "core:CityModel": { icon: "layers", summary: "The whole city model." },
  "core:Address": { icon: "pointer" },
  "core:ClosureSurface": {
    label: "Closure surface",
    icon: "closure",
    summary: "A surface that closes an open side, such as a gateway, so the space is closed.",
  },
  "core:ImplicitGeometry": { label: "Shared shape", icon: "shape" },
  "bldg:Building": { summary: "A building, as a whole." },
  "bldg:BuildingPart": {
    icon: "building-part",
    summary: "A part of a building with its own height, roof or use.",
  },
  "bldg:BuildingInstallation": {
    icon: "installation",
    summary: "Something fixed to a building: a balcony, a chimney, stairs outside.",
  },
  "bldg:BuildingRoom": { label: "Room", icon: "room" },
  "bldg:Storey": { icon: "storey" },
  "bldg:BuildingFurniture": { label: "Furniture", plural: "Furniture", icon: "furniture" },
  "bldg:BuildingUnit": { label: "Unit", summary: "An apartment, office or other unit." },
  "con:RoofSurface": { label: "Roof", icon: "roof" },
  "con:WallSurface": { label: "Wall", icon: "wall" },
  "con:GroundSurface": { label: "Ground surface", icon: "ground" },
  "con:OuterCeilingSurface": { label: "Outer ceiling", icon: "ceiling" },
  "con:OuterFloorSurface": { label: "Outer floor", icon: "floor" },
  "con:InteriorWallSurface": { label: "Interior wall", icon: "interior-wall" },
  "con:FloorSurface": { label: "Floor", icon: "floor" },
  "con:CeilingSurface": { label: "Ceiling", icon: "ceiling" },
  "con:Window": { icon: "window", tone: "opening" },
  "con:Door": { icon: "door", tone: "opening" },
  "con:WindowSurface": {
    label: "Window",
    icon: "window",
    summary: "A window's surface, sealing an opening in a wall.",
    tone: "opening",
  },
  "con:DoorSurface": {
    label: "Door",
    icon: "door",
    summary: "A door's surface, sealing an opening in a wall.",
    tone: "opening",
  },
  "con:OtherConstruction": {
    summary: "A construction that is not a building, bridge or tunnel: a wall, a tower, a dam.",
    icon: "fence",
  },
  "veg:SolitaryVegetationObject": {
    label: "Tree or plant",
    icon: "tree",
    summary: "A single tree, bush or other plant.",
  },
  "veg:PlantCover": {
    icon: "plant-cover",
    summary: "An area covered with plants: a lawn, a meadow, a flower bed, a wood.",
  },
  "wtr:WaterBody": { summary: "A river, lake, pond, canal or sea." },
  "wtr:WaterSurface": { icon: "water" },
  "wtr:WaterGroundSurface": { label: "Water bed", icon: "ground" },
  "luse:LandUse": {
    label: "Land use area",
    summary: "An area of land with one use, such as housing, a park or farmland.",
  },
  "tran:Road": { summary: "A road, street or path." },
  "tran:Square": { icon: "square", summary: "An open area such as a plaza or a market place." },
  "tran:Railway": { icon: "railway" },
  "tran:Waterway": { icon: "water" },
  "tran:Track": { summary: "A small path, mainly for walking, cycling or farm vehicles." },
  "tran:TrafficArea": { summary: "A surface used by traffic: a lane, a footway, a cycle lane." },
  "tran:AuxiliaryTrafficArea": {
    label: "Side area",
    summary: "A surface beside the traffic: a kerb, a verge, a green strip.",
  },
  "frn:CityFurniture": {
    plural: "City furniture",
    summary: "A fixed object in a street or square: a bench, a lamp, a sign, a bin, a bollard.",
  },
  "gen:GenericOccupiedSpace": {
    label: "Other object",
    summary: "A solid object no other class describes.",
  },
  "gen:GenericUnoccupiedSpace": { label: "Other open space" },
  "gen:GenericLogicalSpace": { label: "Other logical space" },
  "gen:GenericThematicSurface": { label: "Other surface", icon: "surface" },
  "dem:ReliefFeature": { label: "Terrain" },
  "dem:TINRelief": { label: "Terrain (triangles)" },
  "dem:RasterRelief": { label: "Terrain (grid)" },
  "dem:MassPointRelief": { label: "Terrain (points)" },
  "dem:BreaklineRelief": { label: "Terrain (break lines)" },
  "grp:CityObjectGroup": { label: "Group" },
};

const NEUTRAL: Omit<ModuleFace, "name" | "section" | "summary"> = { icon: "object", colour: 8 };

const aliasOf = (qualifiedName: string) => qualifiedName.slice(0, qualifiedName.indexOf(":"));

/** The module a qualified name belongs to, when it is a CityGML 3.0 module. */
export function moduleFace(qualifiedName: string): ModuleFace | undefined {
  return MODULES[aliasOf(qualifiedName)];
}

/** How a class (or any qualified name) is shown: label, icon, colour, module. */
export function faceOf(className: string): Face {
  const module = moduleFace(className);
  const own = CLASSES[className];
  const summary = own?.summary;
  return {
    label: own?.label ?? label(className),
    icon: own?.icon ?? module?.icon ?? NEUTRAL.icon,
    colour: module?.colour ?? NEUTRAL.colour,
    module: module?.name ?? aliasOf(className),
    ...(summary === undefined ? {} : { summary }),
    ...(own?.tone === undefined ? {} : { tone: own.tone }),
  };
}

/** The plain label of a class: its face's, or the one derived from the name. */
export const classLabel = (className: string) => CLASSES[className]?.label ?? label(className);

/** The plain label of several features of a class: "Walls", "Furniture". */
export const classPlural = (className: string) =>
  CLASSES[className]?.plural ?? `${classLabel(className)}s`;

/**
 * Where OGC 20-010 defines a class or data type (its data dictionary entry,
 * `#<Name>-section`), or undefined for names outside the CityGML 3.0 modules (ADEs).
 */
export function standardUrl(qualifiedName: string): string | undefined {
  if (moduleFace(qualifiedName) === undefined) return undefined;
  return `${STANDARD_URL}#${qualifiedName.slice(qualifiedName.indexOf(":") + 1)}-section`;
}

/** Where OGC 20-010 introduces a module, or undefined when it is not a CityGML 3.0 module. */
export function moduleUrl(qualifiedName: string): string | undefined {
  const module = moduleFace(qualifiedName);
  return module === undefined ? undefined : `${STANDARD_URL}#${module.section}`;
}
