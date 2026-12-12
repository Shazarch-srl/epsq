import type { FeatureDetail, FeatureProvenance, FeatureSummary } from "@epsq/core";
import { classLabel, faceOf, label, moduleFace } from "@epsq/schema";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { type Resource, useResource } from "./api.ts";
import type { DefectLines } from "./api-types.ts";
import type { Member } from "./Completeness.tsx";
import { type Classer, useClassChange } from "./class-tool.tsx";
import { type Command, usePublishCommands } from "./commands.tsx";
import { ClassTile, StandardLink } from "./face.tsx";
import { FeatureRemoval } from "./feature-removal.tsx";
import { findingLabel, propertyOf, useOpenFindings, worst } from "./findings.tsx";
import { CityGmlName, Term } from "./help.tsx";
import { Chip, formatDate, IconButton, Section, Sheet, SheetRow } from "./inspector-parts.tsx";
import { Properties } from "./Properties.tsx";
import { ErrorState, Skeleton } from "./states.tsx";
import { Versions } from "./Versions.tsx";

/**
 * One feature (docs/ux/guidelines.md): a header card that says what it is and what it
 * belongs to, then sections that fold — about its class, its findings, its attributes, the data
 * provider's attributes, its structure and shape, its history. Properties come from the
 * registry (ADR-0002); which are attributes, parts or shapes is told by the stored data.
 */
export function Inspector(props: {
  /** The selected feature; undefined when nothing is selected. */
  readonly feature: Resource<FeatureDetail> | undefined;
  readonly onSelect: (id: number) => void;
  /** Select several features at once, e.g. the roofs of a part. */
  readonly onSelectMany: (members: readonly Member[]) => void;
  /** Find the current version of a feature, by objectid. */
  readonly onShowCurrent: (objectid: string) => void;
  /** Show where a defect in a stored shape is in the 3D view; empty clears it. */
  readonly onShowDefect: (at: DefectLines) => void;
  /** No change set is open: ask for one in place, then go on with `then`. */
  readonly onNeedChangeSet: (purpose: string, then: () => void) => void;
  /** Point the 3D view at the selection. */
  readonly onFrame: () => void;
  /** Starts the class change of the feature shown (ADR-0017, ADR-0028). */
  readonly classer: Pick<Classer, "start">;
}) {
  const { feature } = props;
  const loaded = feature?.status === "ok" ? feature.data : undefined;
  const findings = useOpenFindings();
  /** The section asked for from a command, each request with its own number. */
  const [reveal, setReveal] = useState<{ readonly id: string; readonly n: number }>();
  const show = (id: string) => setReveal((last) => ({ id, n: (last?.n ?? 0) + 1 }));
  const revealed = (id: string) => (reveal?.id === id ? reveal.n : undefined);
  const changeClass = useClassChange(props.classer, loaded, props.onNeedChangeSet);
  usePublishCommands("inspector", [
    ...(changeClass === undefined
      ? []
      : [
          {
            name: "Change the class of the selection",
            icon: "class-change",
            menu: { place: "tools", label: "Change class" },
            ...changeClass,
          } satisfies Command,
        ]),
    ...(loaded === undefined
      ? []
      : inspectCommands(loaded, (findings.get(loaded.objectid)?.length ?? 0) > 0, show)),
  ]);

  if (feature === undefined) {
    return (
      <div className="inspector-empty">
        <p className="empty">Select a feature in the 3D view or Model panel.</p>
      </div>
    );
  }
  if (feature.status === "loading") return <Skeleton lines={8} />;
  if (feature.status === "error") {
    return <ErrorState what="this feature" message={feature.message} retry={feature.retry} />;
  }

  const detail = feature.data;
  return (
    <div className="inspector-body">
      <FeatureHeader
        className={detail.className}
        name={detail.name}
        objectid={detail.objectid}
        ancestors={detail.ancestors}
        onSelect={props.onSelect}
        actions={
          <>
            <IconButton icon="frame" label="Frame it in the 3D view (F)" onClick={props.onFrame} />
            <CopyLinkButton />
          </>
        }
        classAction={
          changeClass !== undefined && (
            <IconButton
              icon="class-change"
              label={changeClass.unavailable ?? CHANGE_CLASS}
              disabled={changeClass.unavailable !== undefined}
              onClick={changeClass.run}
            />
          )
        }
        chips={<StatusChips detail={detail} />}
      />

      {detail.provenance.terminationDate !== undefined && (
        <p className="notice" role="note">
          This is an earlier <Term topic="version">version</Term>, ended on{" "}
          {formatDate(detail.provenance.terminationDate)}.{" "}
          <button
            type="button"
            className="link-button"
            onClick={() => props.onShowCurrent(detail.objectid)}
          >
            Find the current version
          </button>
        </p>
      )}

      <AboutClass className={detail.className} description={detail.classDescription} />
      <FeatureFindings objectid={detail.objectid} reveal={revealed("findings")} />
      <Properties
        detail={detail}
        onSelect={props.onSelect}
        onSelectMany={props.onSelectMany}
        onNeedChangeSet={props.onNeedChangeSet}
        onLocate={props.onShowCurrent}
        onShowDefect={props.onShowDefect}
      />

      <Section
        id="history"
        icon="history"
        title="History"
        open={false}
        reveal={revealed("history")}
        explain={
          <>
            Committing never overwrites: each change leaves a <Term topic="version">version</Term>{" "}
            with who made it, why and from what.
          </>
        }
      >
        <Provenance provenance={detail.provenance} />
        <Versions objectid={detail.objectid} onSelect={props.onSelect} />
        <Sheet>
          <SheetRow
            term="Object ID"
            hint="Stays the same across versions"
            value={<code>{detail.objectid}</code>}
            actions={<CopyButton text={detail.objectid} what="the object ID" />}
          />
          {detail.identifier !== undefined && (
            <SheetRow
              term="Identifier"
              value={<code>{detail.identifier}</code>}
              actions={<CopyButton text={detail.identifier} what="the identifier" />}
            />
          )}
        </Sheet>
      </Section>
      <FeatureRemoval key={detail.id} detail={detail} onNeedChangeSet={props.onNeedChangeSet} />
    </div>
  );
}

function CopyLinkButton() {
  const [message, setMessage] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(window.location.href);
      setMessage("Copied!");
    } catch {
      setMessage("Could not copy. Try again.");
    }
    timer.current = setTimeout(() => setMessage(""), 3000);
  }

  return (
    <span className="copy-link">
      <IconButton icon="link" label="Copy a link to it" onClick={() => void copy()} />
      <span className="copy-link-message" role="status">
        {message}
      </span>
    </span>
  );
}

/**
 * What is selected, at a glance: the class's face, the name (or what it is when it has none),
 * what contains it, actions, and status chips.
 */
export function FeatureHeader(props: {
  readonly className: string;
  readonly name: string | undefined;
  /** Secondary line under the name, such as the object ID. */
  readonly objectid?: string;
  readonly title?: string;
  /** What contains the feature, outermost first. */
  readonly ancestors?: readonly FeatureSummary[] | undefined;
  readonly onSelect?: (id: number) => void;
  readonly actions?: ReactNode;
  /** An action on the class, beside its label: changing it. */
  readonly classAction?: ReactNode;
  readonly chips?: ReactNode;
}) {
  const face = faceOf(props.className);
  const { ancestors = [], onSelect } = props;
  return (
    <header className="feature-card" data-module={face.colour}>
      {ancestors.length > 0 && onSelect !== undefined && (
        <nav className="breadcrumb" aria-label="Part of">
          <span className="muted">Part of</span>
          <ol>
            {ancestors.map((ancestor) => (
              <li key={ancestor.id}>
                <button
                  type="button"
                  className="breadcrumb-link"
                  onClick={() => onSelect(ancestor.id)}
                  title={`Select the ${classLabel(ancestor.className).toLowerCase()} (Esc goes up one level)`}
                >
                  <ClassTile className={ancestor.className} size="sm" />
                  {ancestor.name ?? classLabel(ancestor.className)}
                </button>
              </li>
            ))}
          </ol>
        </nav>
      )}
      <div className="feature-card-main">
        <ClassTile className={props.className} size="lg" />
        <div className="feature-card-text">
          <h3 className="feature-title">
            {props.title ?? props.name ?? `Unnamed ${face.label.toLowerCase()}`}
          </h3>
          <p className="feature-class">
            <span className="feature-class-label">{face.label}</span>
            {props.classAction}
            <CityGmlName name={props.className} />
            {props.objectid !== undefined && (
              <code className="feature-id" title="Object ID">
                {props.objectid}
              </code>
            )}
          </p>
        </div>
        {props.actions !== undefined && <div className="feature-actions">{props.actions}</div>}
      </div>
      {props.chips}
    </header>
  );
}

/** Findings, what the profile finds missing, and the levels of detail, as chips. */
function StatusChips(props: { readonly detail: FeatureDetail }) {
  const findings = useOpenFindings().get(props.detail.objectid) ?? [];
  const severity = worst(findings);
  const lods = [
    ...new Set(
      props.detail.properties.flatMap((p) =>
        p.reference?.kind === "geometry"
          ? p.qualifiers.filter((q) => q.name === "lod").map((q) => q.value)
          : [],
      ),
    ),
  ].sort();
  if (findings.length === 0 && lods.length === 0) return null;
  return (
    <div className="chips">
      {severity !== undefined && (
        <Chip
          icon={severity === "error" ? "error" : "warning"}
          tone={severity}
          title="Open findings in the change set"
        >
          {findings.length} finding{findings.length === 1 ? "" : "s"}
        </Chip>
      )}
      {lods.map((lod) => (
        <Chip key={lod} icon="shape" title={`Has a geometry in level of detail ${lod}`}>
          LoD {lod}
        </Chip>
      ))}
    </div>
  );
}

/**
 * What the class is, in plain words and in the standard's: its module, what it is a kind of,
 * and links to OGC 20-010. Folded until asked for.
 */
function AboutClass(props: {
  readonly className: string;
  readonly description?: string | undefined;
}) {
  const face = faceOf(props.className);
  const module = moduleFace(props.className);
  const { kinds, ade } = useKinds(props.className);
  return (
    <Section id="about" icon="info" title={`About ${face.label.toLowerCase()}`} open={false}>
      {face.summary !== undefined && <p className="about-summary">{face.summary}</p>}
      {props.description !== undefined && (
        <blockquote className="definition">
          <p>{props.description}</p>
          <footer>
            Definition in {ade ?? "CityGML 3.0"} · <code>{props.className}</code>
          </footer>
        </blockquote>
      )}
      <Sheet>
        {ade !== undefined && (
          <SheetRow
            term="Extension"
            hint="An Application Domain Extension (ADE) registered in this database adds this class to CityGML"
            value={ade}
          />
        )}
        <SheetRow
          term="Module"
          value={
            <span className="class-name">
              <ClassTile className={props.className} size="sm" />
              {face.module}
              {module !== undefined && <span className="muted"> · {module.summary}</span>}
            </span>
          }
        />
        {kinds.length > 0 && (
          <SheetRow
            term="A kind of"
            hint="The more general classes it inherits its properties from"
            value={kinds
              .map((k) =>
                label(k)
                  .replace(/^Abstract /, "")
                  .toLowerCase(),
              )
              .join(" › ")}
          />
        )}
      </Sheet>
      <div className="about-links">
        <StandardLink name={props.className} />
        <StandardLink name={props.className} module>
          The {face.module} module
        </StandardLink>
      </div>
    </Section>
  );
}

interface ClassInfo {
  readonly name: string;
  readonly superclass?: string;
  readonly ade?: string;
}

/** The classes a class inherits from, nearest first, and the ADE defining it, if any. */
function useKinds(className: string): { kinds: readonly string[]; ade?: string | undefined } {
  const classes = useResource<ClassInfo[]>("/registry/classes", "Loading class definitions");
  if (classes?.status !== "ok") return { kinds: [] };
  const byName = new Map(classes.data.map((c) => [c.name, c]));
  const chain: string[] = [];
  for (let c = byName.get(className)?.superclass; c !== undefined; ) {
    chain.push(c);
    c = byName.get(c)?.superclass;
  }
  // The roots every feature shares say nothing about this one.
  return { kinds: chain.slice(0, -3), ade: byName.get(className)?.ade };
}

/** The selection's findings and versions, and its object ID to copy, from its context menu. */
function inspectCommands(
  detail: FeatureDetail,
  hasFindings: boolean,
  show: (section: string) => void,
): Command[] {
  return [
    ...(hasFindings
      ? [
          {
            name: "Show the findings of the selection",
            icon: "warning",
            menu: { place: "inspect", label: "Findings" },
            run: () => show("findings"),
          } satisfies Command,
        ]
      : []),
    {
      name: "Show the versions of the selection",
      icon: "history",
      menu: { place: "inspect", label: "Versions" },
      run: () => show("history"),
    },
    {
      name: "Copy the object ID of the selection",
      icon: "link",
      menu: { place: "inspect", label: "Copy object ID" },
      run: () => void navigator.clipboard?.writeText(detail.objectid),
    },
  ];
}

function CopyButton(props: { readonly text: string; readonly what: string }) {
  return (
    <IconButton
      icon="link"
      label={`Copy ${props.what}`}
      onClick={() => void navigator.clipboard?.writeText(props.text)}
    />
  );
}

/** Open findings of this feature in the open change set, above its properties. */
export function FeatureFindings(props: {
  readonly objectid: string;
  readonly reveal?: number | undefined;
}) {
  const findings = useOpenFindings().get(props.objectid) ?? [];
  const severity = worst(findings);
  if (findings.length === 0) return null;
  return (
    <Section
      id="findings"
      icon={severity === "error" ? "error" : "warning"}
      title="Findings"
      count={findings.length}
      tone={severity === "error" ? "error" : "warning"}
      reveal={props.reveal}
      explain={
        <>
          What the checks noticed in this change set. <Term topic="finding">Findings</Term> that
          block must be fixed before commit.
        </>
      }
    >
      <ul className="finding-list">
        {findings.map((f) => (
          <li key={f.id} className={`finding severity-${f.severity}`}>
            <span className="finding-severity">{findingLabel(f)}</span>
            <span className="finding-message">{f.message}</span>
            {propertyOf(f) !== undefined && (
              <span className="muted">{label(propertyOf(f) ?? "")}</span>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Provenance(props: { readonly provenance: FeatureProvenance }) {
  const p = props.provenance;
  const rows: [string, string | undefined][] = [
    ["Created", formatDate(p.creationDate)],
    [
      "Last modified",
      p.lastModificationDate === undefined
        ? undefined
        : `${formatDate(p.lastModificationDate)}${p.updatingPerson === undefined ? "" : ` · ${p.updatingPerson}`}`,
    ],
    ["Reason", p.reasonForUpdate],
    ["Lineage", p.lineage],
    ["Valid from", formatDate(p.validFrom)],
    ["Valid to", formatDate(p.validTo)],
  ];
  const known = rows.filter((row): row is [string, string] => row[1] !== undefined);
  if (known.length === 0) return <p className="empty">The database records no provenance.</p>;
  return (
    <Sheet>
      {known.map(([term, value]) => (
        <SheetRow key={term} term={term} value={value} />
      ))}
    </Sheet>
  );
}

const CHANGE_CLASS = "Change its class";
