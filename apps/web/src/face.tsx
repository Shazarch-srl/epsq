/**
 * Faces of classes and modules (docs/ux/revision-plan-2.md, "Every class has a face"): an icon
 * on a tile in the module's colour, the same in the tree, the inspector, the tool menu and the
 * change set. What each class looks like is presentation data (`faceOf`, ADR-0016).
 */
import { faceOf, moduleUrl, standardUrl } from "@gromatica/schema";
import type { ReactNode } from "react";
import { CityGmlName } from "./help.tsx";
import { Icon, isIconName } from "./icons.tsx";

/** The class's icon on its module's tint; decorative, the label beside it names the class. */
export function ClassTile(props: {
  readonly className: string;
  readonly size?: "sm" | "md" | "lg";
}) {
  const face = faceOf(props.className);
  const size = props.size ?? "md";
  return (
    <span className={`class-tile class-tile-${size}`} data-module={face.colour} aria-hidden="true">
      <Icon
        name={isIconName(face.icon) ? face.icon : "object"}
        size={size === "lg" ? 24 : size === "md" ? 18 : 14}
      />
    </span>
  );
}

/** A class as people say it, with its tile: "▣ Building". */
export function ClassName(props: { readonly className: string; readonly size?: "sm" | "md" }) {
  return (
    <span className="class-name">
      <ClassTile className={props.className} size={props.size ?? "sm"} />
      {faceOf(props.className).label}
      <CityGmlName name={props.className} />
    </span>
  );
}

/** A link to where OGC 20-010 defines a class or type, or its module; nothing for an ADE. */
export function StandardLink(props: {
  readonly name: string;
  readonly module?: boolean;
  readonly children?: ReactNode;
}) {
  const href = props.module === true ? moduleUrl(props.name) : standardUrl(props.name);
  if (href === undefined) return null;
  return (
    <a className="standard-link" href={href} target="_blank" rel="noreferrer">
      <Icon name="standard" size={16} />
      {props.children ?? "Read in the standard"}
      <span className="visually-hidden"> (OGC 20-010, opens in a new tab)</span>
    </a>
  );
}
