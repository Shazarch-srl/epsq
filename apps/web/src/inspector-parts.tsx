/**
 * Building blocks of the inspector (docs/ux/guidelines.md, "Attributes read as a schema"):
 * folding sections that remember their state, property rows with actions on hover and
 * focus, and status chips.
 */
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Icon, type IconName } from "./icons.tsx";

const FOLDED_KEY = "epsq.folded";

function readFolded(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(FOLDED_KEY) ?? "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
}

/** Whether a section is open: what the person last chose, else `initial`. */
function useFolding(id: string, initial: boolean): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => {
    const saved = readFolded()[id];
    return saved === undefined ? initial : !saved;
  });
  return [
    open,
    (next) => {
      setOpen(next);
      try {
        localStorage.setItem(FOLDED_KEY, JSON.stringify({ ...readFolded(), [id]: !next }));
      } catch {
        // Storage refused (private window): the section still folds for this visit.
      }
    },
  ];
}

/**
 * A section of the inspector: an icon, a title, a count, an optional action, and a one-line
 * explanation of what it holds; it folds and the editor remembers it per `id`.
 */
export function Section(props: {
  /** Names the section for remembering whether it is folded. */
  readonly id: string;
  readonly icon: IconName;
  readonly title: string;
  readonly count?: number | string | undefined;
  /** What the section holds, in one sentence; its "?" shows it under the title. */
  readonly explain?: ReactNode;
  /** An action beside the title, such as "Add". */
  readonly aside?: ReactNode;
  /** Open unless the person folded it; false for depth that waits to be asked for. */
  readonly open?: boolean;
  readonly tone?: "error" | "warning" | undefined;
  /** A new number opens the section, brings it into view and focuses its title. */
  readonly reveal?: number | undefined;
  readonly children: ReactNode;
}) {
  const [open, setOpen] = useFolding(props.id, props.open ?? true);
  const section = useRef<HTMLElement>(null);
  const { reveal } = props;
  // A request made before the section was there, such as for the feature selected before, is old.
  const revealed = useRef(reveal);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new request reveals it.
  useEffect(() => {
    if (reveal === undefined || reveal === revealed.current) return;
    revealed.current = reveal;
    setOpen(true);
    section.current?.scrollIntoView({ block: "start" });
    section.current?.querySelector<HTMLElement>(".section-toggle")?.focus({ preventScroll: true });
  }, [reveal]);
  const [explained, setExplained] = useState(false);
  const bodyId = useId();
  const explainId = useId();
  return (
    <section
      ref={section}
      className={`section${open ? " open" : ""}${props.tone ? ` tone-${props.tone}` : ""}`}
      aria-label={props.title}
    >
      <div className="section-header">
        <button
          type="button"
          className="section-toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen(!open)}
        >
          <Icon name={open ? "expand" : "collapse"} size={16} />
          <Icon name={props.icon} size={18} />
          <span className="section-name">{props.title}</span>
          {props.count !== undefined && <span className="section-count">{props.count}</span>}
        </button>
        {props.explain !== undefined && (
          <IconButton
            icon="help"
            label={`What ${props.title.toLowerCase()} shows`}
            pressed={explained}
            controls={explainId}
            onClick={() => {
              setExplained(!explained);
              if (!open) setOpen(true);
            }}
          />
        )}
        {props.aside}
      </div>
      {open && (
        <div className="section-body" id={bodyId}>
          {explained && (
            <p className="section-explain" id={explainId}>
              {props.explain}
            </p>
          )}
          {props.children}
        </div>
      )}
    </section>
  );
}

/** A property sheet: terms on the left, values on the right, wrapping when narrow. */
export function Sheet(props: { readonly children: ReactNode; readonly nested?: boolean }) {
  return <dl className={props.nested ? "sheet nested" : "sheet"}>{props.children}</dl>;
}

/**
 * A row of the sheet. `actions` show on hover and focus; `details` opens under the row when
 * the info button is pressed (definition, CityGML name, where the value comes from).
 */
export function SheetRow(props: {
  readonly term: ReactNode;
  readonly value: ReactNode;
  /** Plain text naming the term for buttons that act on the row. */
  readonly name?: string;
  readonly hint?: string | undefined;
  readonly actions?: ReactNode;
  readonly details?: ReactNode;
  readonly tone?: "draft" | "missing" | undefined;
  /** Values long enough to need the whole width go under the term. */
  readonly wide?: boolean;
}) {
  const [showDetails, setShowDetails] = useState(false);
  const detailsId = useId();
  return (
    <div className={`sheet-row${props.tone ? ` ${props.tone}` : ""}${props.wide ? " wide" : ""}`}>
      <dt title={props.hint}>{props.term}</dt>
      <dd className="sheet-value">{props.value}</dd>
      {(props.actions !== undefined || props.details !== undefined) && (
        <dd className="sheet-actions">
          {props.details !== undefined && (
            <IconButton
              icon="info"
              label={`About ${props.name ?? "this value"}`}
              pressed={showDetails}
              controls={detailsId}
              onClick={() => setShowDetails(!showDetails)}
            />
          )}
          {props.actions}
        </dd>
      )}
      {showDetails && (
        <dd className="sheet-details" id={detailsId}>
          {props.details}
        </dd>
      )}
    </div>
  );
}

/** A small icon-only button; its name is its accessible label and its tooltip. */
export function IconButton(props: {
  readonly icon: IconName;
  readonly label: string;
  readonly onClick: () => void;
  readonly pressed?: boolean;
  readonly controls?: string;
  readonly disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="icon-button"
      aria-label={props.label}
      title={props.label}
      aria-pressed={props.pressed}
      aria-controls={props.controls}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <Icon name={props.icon} size={18} />
    </button>
  );
}

/** A short status: an icon and words, never colour alone. */
export function Chip(props: {
  readonly icon?: IconName;
  readonly tone?: "error" | "warning" | "info" | "draft" | "neutral";
  readonly title?: string;
  readonly children: ReactNode;
}) {
  return (
    <span className={`chip chip-${props.tone ?? "neutral"}`} title={props.title}>
      {props.icon !== undefined && <Icon name={props.icon} size={14} />}
      {props.children}
    </span>
  );
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
export const formatDate = (iso: string | undefined) =>
  iso === undefined ? undefined : dateFormat.format(new Date(iso));
