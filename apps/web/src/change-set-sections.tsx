import type { ReactNode } from "react";

/** The parts of the change set panel the rest of the editor can lead to. */
export type ChangeSetSection = "findings" | "sources" | "review";

/** The element id of a section of the change set panel. */
export const changeSetSectionId = (section: ChangeSetSection) => `change-set-${section}`;

/** Scrolls the change set panel to a section and moves focus there, once the panel is drawn. */
export function showChangeSetSection(section: ChangeSetSection) {
  requestAnimationFrame(() => {
    const element = document.getElementById(changeSetSectionId(section));
    element?.scrollIntoView({ block: "nearest" });
    element?.focus({ preventScroll: true });
  });
}

/** A titled section of the change set panel; one with a `section` name can be led to. */
export function PanelSection(props: {
  readonly title: string;
  readonly section?: ChangeSetSection;
  readonly children: ReactNode;
}) {
  return (
    <section
      className="inspector-section"
      id={props.section && changeSetSectionId(props.section)}
      tabIndex={props.section && -1}
    >
      <h3 className="section-title">{props.title}</h3>
      {props.children}
    </section>
  );
}
