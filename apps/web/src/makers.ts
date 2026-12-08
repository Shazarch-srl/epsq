/**
 * The catalogue of tools that make features (docs/ux/revision-plan-2.md, "Tools for more
 * classes"): which class each makes, how it is drawn, and its key. The classes come from the
 * geometry tools (`@epsq/geometry`); this file never names one.
 */
import {
  AREA_CLASSES,
  type AreaClass,
  BUILDING_CLASS,
  OBJECT_CLASSES,
  OBJECT_PRESETS,
  type ObjectClass,
  TREE_CLASS,
  TREE_PRESETS,
} from "@epsq/geometry";
import { objectFields, type Shape, treeFields } from "./tool-inputs.ts";

/** One tool: what it makes, how it is drawn (`kind`) and its single-key shortcut, if any. */
export type Maker = { readonly key?: string } & (
  | { readonly kind: "building"; readonly className: typeof BUILDING_CLASS }
  | { readonly kind: "area"; readonly className: AreaClass }
  | { readonly kind: "tree"; readonly className: typeof TREE_CLASS }
  | { readonly kind: "object"; readonly className: ObjectClass }
);

/** Keys of the area tools, in the order of `AREA_CLASSES`: land use, green, water, square, road. */
const AREA_KEYS = ["l", "g", "w", "q", "r"] as const satisfies {
  length: (typeof AREA_CLASSES)["length"];
};
/**
 * Keys of the object tools, in the order of `OBJECT_CLASSES`: furniture, other object. Every
 * letter is taken; O went to windows and doors (R8), used more often than other objects.
 */
const OBJECT_KEYS = ["u", undefined] as const satisfies {
  length: (typeof OBJECT_CLASSES)["length"];
};

export const MAKERS: readonly Maker[] = [
  { kind: "building", className: BUILDING_CLASS, key: "b" },
  ...AREA_CLASSES.map((className, i) => ({
    kind: "area" as const,
    className,
    key: AREA_KEYS[i] as string,
  })),
  { kind: "tree", className: TREE_CLASS, key: "e" },
  ...OBJECT_CLASSES.map((className, i) => {
    const key = OBJECT_KEYS[i];
    return { kind: "object" as const, className, ...(key === undefined ? {} : { key }) };
  }),
];

/** The tool that makes `className` with the tool `kind`, if the catalogue has one. */
export const makerOf = (kind: string, className: string) =>
  MAKERS.find((m) => m.kind === kind && m.className === className);

/** A typical feature a tool starts from, as the fields it fills. */
export interface Preset {
  readonly name: string;
  /** An icon name of the editor's set. */
  readonly icon: string;
  readonly fields: Partial<Shape>;
}

/** The presets of a tool, the first being where it starts; none for outline tools. */
export function presetsOf(maker: Maker): readonly Preset[] {
  if (maker.kind === "tree") {
    return TREE_PRESETS.map((p) => ({ name: p.name, icon: p.icon, fields: treeFields(p.tree) }));
  }
  if (maker.kind === "object") {
    return OBJECT_PRESETS[maker.className].map((p) => {
      // A preset keeps how the object is turned: a row of benches stays parallel.
      const { rotation: _turned, ...fields } = objectFields(p.shape);
      return { name: p.name, icon: p.icon, fields };
    });
  }
  return [];
}

/** True when the fields hold a preset's values, so it shows as chosen. */
export const isPresetShape = (preset: Preset, shape: Shape) =>
  Object.entries(preset.fields).every(([key, value]) => {
    const typed = shape[key as keyof Shape];
    return typed === value || Number(typed) === Number(value);
  });
