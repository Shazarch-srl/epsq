import { faceOf, label } from "@epsq/schema";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useResource } from "./api.ts";
import type { InstalledCase } from "./api-types.ts";
import { type Command, shortcutLabel, useAllCommands, usePublishCommands } from "./commands.tsx";
import { Icon } from "./icons.tsx";
import { IconButton } from "./inspector-parts.tsx";

/**
 * Help for people who do not know CityGML (docs/ux/guidelines.md, "For people new to
 * CityGML"): the few words EPSq uses, explained where they first appear and in one dialog.
 */
const TOPICS = [
  {
    id: "feature",
    term: "Feature",
    text: "One thing in the city model: a building, a part of a building, a bridge, a tree. Its object ID stays the same across versions.",
  },
  {
    id: "change-set",
    term: "Change set",
    text: "A group of edits made for one reason, such as “Update roofs from the 2026 survey”. Nothing in the model changes until the change set is validated and committed.",
  },
  {
    id: "source",
    term: "Source",
    text: "Where the information behind an edit comes from: a survey, a dataset, an import or your own observation. Every commit needs at least one, so each value can be traced back.",
  },
  {
    id: "finding",
    term: "Finding",
    text: "Something the checks noticed. Errors block a commit; warnings and notes do not. Some can be accepted with a reason, one by one or together when they are the same problem.",
  },
  {
    id: "version",
    term: "Version",
    text: "Committing never overwrites a feature: it writes a new version and keeps the earlier one, with who changed it, when and why.",
  },
  {
    id: "lod",
    term: "Level of detail (LoD)",
    text: "How detailed a geometry is: LoD 0 is a footprint, LoD 1 a block, LoD 2 adds roof shapes, LoD 3 adds openings such as windows and doors.",
  },
  {
    id: "building-parts",
    term: "Building parts",
    text: "For a new LoD 2 building, draw the first footprint with B, set its height and roof, then choose Draw another part. To extend a building, select it and choose Add part to selected under Buildings in the creation menu, or press J. A new building of the open change set, drawn in LoD 2, takes the part at once. For a current building the inspector first checks its stored geometry: it needs one closed LoD 2 shell that stands on one level ground surface. Choose Draw footprint and place the first two corners on the same base edge to set the shared side. A horizontal edge supplies the proposed ground height. If edges at different heights overlap in the view, choose the part at the height you want. If the volumes meet along an imaginary division, select Contacts are virtual divisions. The shared area then closes both volumes and the exposed facades keep their class.",
  },
  {
    id: "closure",
    term: "Closure surface",
    text: "A virtual surface that closes a building part where it meets its neighbour and no wall stands, so the part's shell is closed. Correcting a roof keeps the closures, as it keeps the walls; splitting a part puts one on each piece where they meet.",
  },
  {
    id: "drawing",
    term: "Drawing precisely",
    text: "Corners snap to what is near them. Type a length and press Enter to put the next corner that far towards the pointer, or type X, a space and Y for its coordinates in the database CRS. Shift keeps a right angle, X draws a rectangle and P adds a guide along a facade, at the length typed. F shows the shape being drawn. Once the shape is made, drag its handles: round ones change heights, square ones move corners. Shift takes the height of what the pointer is on, or squares the corner, and Escape gives up the drag. Click a handle, or press Enter on it, to type its value in the inspector; the arrow keys move it by 10 cm. ⌘Z takes back the tool's last step, ⇧⌘Z does it again.",
  },
  {
    id: "roof-shapes",
    term: "Roof shapes",
    text: "Flat has one level surface. Shed has one slope. Gable has two slopes meeting at a ridge. Hip has four slopes and forms a pyramid over a square footprint.",
  },
  {
    id: "roof-correction",
    term: "Roof correction",
    text: "Select a construction and press C. The footprint and object ID stay, as do the ground, the walls along the footprint and the closures toward neighbours. The roof and the walls that stand on it get new surfaces.",
  },
  {
    id: "split",
    term: "Split",
    text: "Press S and draw a cut across the footprint. Choose which piece keeps the original object ID, ground and the walls and closures on its stretch of footprint. The other piece gets a new object ID and copies the attributes apart from external references. Both pieces get a new roof and a closure where they meet. Select the new piece in the 3D view to see its draft status. Its details are available after you commit the change set.",
  },
  {
    id: "merge",
    term: "Merge",
    text: "Select parts or constructions whose footprints touch and press M. The feature you choose keeps its object ID, attributes, ground and the walls and closures on its original footprint. The others end, along with their attributes. Their exposed walls and the merged roof get new surfaces. Closures where the pieces met are removed.",
  },
  {
    id: "surface-class",
    term: "Surface class",
    text: "What a boundary surface of a building or part is (OGC 20-010, Construction): ground, what it stands on; wall; interior wall, a wall seen from inside, such as one shared with an adjoining building, given only on evidence such as a survey, never because two buildings touch; roof; outer floor, a mostly level outer surface facing up that is not a roof, such as a terrace; outer ceiling, one facing down that is not ground, such as the underside of an overhang; closure, a virtual surface that closes a shell where nothing is built. Data sometimes classifies them wrongly, and the part tools need one level ground polygon: when there is none, they say whether a level base classified otherwise could take the ground class, and offer to select it, or whether no class change would give one, as under a sloping bridge deck stored as a building. Click a building twice to select one of its surfaces, or Alt+click to reach one out of sight such as its base, then choose Change its class in the inspector, beside its class; the full list of its surfaces in Structure and shape says how each faces and how high it is. A feature keeps its class for its whole life, so the surface ends and a new one of the chosen class, with a new object ID, takes its polygons; the other surfaces keep theirs, and further surfaces changed join the same change. A surface with windows or doors, attributes, a texture or references keeps its class, as a new surface would not carry them.",
  },
  {
    id: "feature-class",
    term: "Class of a construction",
    text: "Whether a construction is a building, a bridge, a tunnel or another construction (OGC 20-010, Construction). Models often record one as another, such as bridges stored as buildings, and then it takes the wrong attributes, code lists and parts. Select it and choose Change its class in the inspector, beside its class: it lists the constructions the model registers, and for each one the attributes a feature of that class cannot have, such as a building's roof type on a bridge. A feature keeps its class for its whole life, so the construction ends when the change set is committed and a new feature of the chosen class, with a new object ID, takes its place. Its shape, surfaces with their object IDs, openings, textures, name and other attributes go with it, and its history records that it derives from the old one, which keeps the attributes that were not carried. A construction with parts or other features its new class cannot hold keeps its class, and the tool says which. In the same change set nothing else changes it: edit the new feature once the change is committed.",
  },
  {
    id: "group",
    term: "Group",
    text: "Features gathered by a criterion of yours: a block, a campus, the result of a search. A group is a feature of its own, with a name; its members keep their object IDs and are referenced, not copied, so a member edited later stays in the group. Select several features (Shift+click) and press K. To change a group, select it with the features to add or take out, and press K.",
  },
  {
    id: "codelist",
    term: "Code list",
    text: "The allowed values of a property, such as building functions. EPSq shows a code's meaning next to the code. When no registered code list defines a code, the code shows alone and says so; the project's profile can name the list for codes that come without one.",
  },
  {
    id: "terrain",
    term: "Terrain layer",
    text: "A terrain model (DTM) added from a GeoTIFF, ASCII Grid or XYZ file and shown under the city model in the 3D view. It is a reference, like a survey sheet: it is not part of the model, and adding or retiring it changes no feature. Drop the file on the 3D view, or use Import…. Added files stay in the project's Terrain list. EPSq records the file and its checksum as the source. When the vertical datum is unknown, heights from the layer are marked accordingly. This browser remembers which layers you show and which you see through. A new building, tree or object takes its ground height from it, its lowest point along the outline, and the file becomes a source of the change set; validation warns when a building stands more than 0.5 m above it or 2 m below. Close up the view draws it in full detail; the button by a layer's eye makes the terrain and any map imagery on it see-through. Switching it off restores each image's opacity.",
  },
  {
    id: "import",
    term: "Importing a file",
    text: "Drop a file on the 3D view, or choose Import a file. A CityGML 3.0 file (.gml, .xml), GeoJSON building footprints or a package from the Blender add-on become new features in a change set, with the file as its source, for you to review and commit. For CityGML, EPSq first lists the features, those the model already has, which it never changes, and the content it does not keep, such as addresses and appearances; the review lists that again. The file must be in the model's CRS. If it names its CRS in a way EPSq does not recognize, you confirm it.",
  },
  {
    id: "map-layer",
    term: "Map layer",
    text: "A reference over the city model, from outside it: imagery from a map service (WMS, WMTS or XYZ tiles, such as an agency's orthophotos) or vector data from a GeoJSON, GeoPackage or Shapefile. Imagery lies on the terrain where one is shown under it, and at the layer's height elsewhere. Click a line, a point or inside a polygon to read its attributes. If a model feature covers the reference, hide its class to reach the reference. Drawing snaps to vector corners and edges. Add a service from the Map layers section, or drop a file on the 3D view. Added layers stay in the project's Map layers list. EPSq records the service address or the file and its checksum as the source. This browser remembers which ones you show. Linked imagery is loaded from its service when needed.",
  },
  {
    id: "heights-here",
    term: "Heights here",
    text: "The heights tool (Z) asks for a point in the 3D view and shows the heights there side by side: the model's, each shown terrain layer's with its vertical datum and how far it is from the model, and the nearest feature with heights of a vector map layer. When a building seems to float or sink, it tells whether the building, the terrain or the reference is off. The model's own vertical datum is not stated when the database's CRS is horizontal only, as EPSG:25833 is.",
  },
  {
    id: "facade-image",
    term: "Facade image",
    text: "A photo or a rectified image of a facade laid on a wall, to model its details from it, such as windows. Select a wall, choose Lay an image on it in the inspector, and click the same point in the image and on the wall, two or more times: two points place a rectified image, four or more also straighten a photo taken at an angle. It is a reference until it is laid as a texture of the model; the points can be matched again later. Press F to face the wall again. EPSq records the image and its checksum as the source.",
  },
  {
    id: "texture",
    term: "Texture",
    text: "An image on a surface of the model, part of it as a CityGML appearance and exported with it. A facade image laid on a wall becomes one: open the image under Images laid on it, choose Lay as texture and name the theme, such as Facade photos. The photo is straightened onto the wall's plane, kept as an image derived from it, and laid on the wall, its LoD 3 copy and the windows and doors in it, in the open change set. Its texture coordinates follow the wall's plane, so cutting an opening, correcting the roof or splitting keeps it aligned; a surface that leaves the plane loses it, and the change set says so before the commit. Themes group textures, as other tools read them: choose under Textures which one the 3D view draws.",
  },
  {
    id: "openings",
    term: "Windows and doors",
    text: "Openings in a wall, in LoD 3. Select a building, a building part or one of its walls and press O; choose the wall by where it faces and how wide it is, or point at it, and F looks at it from outside, cutting away what stands in front. Click two opposite corners on a wall: the rectangle follows the pointer with its sizes, and corners snap to the wall's ends and base and to other openings. Enter adds it, and the next one of its kind follows the pointer at the same size, lining up with the others: one click places it, Escape stops. Sizes can be typed, and Repeat makes rows across the wall and up it, as for storeys. An opening standing on the base is a door. The first opening gives the building or part an LoD 3 copy of its shell with a hole where the opening goes; its LoD 2 shell stays as surveyed, and removing the last opening removes the copy. A facade image laid on the wall is a reference to place them by. Edit moves or resizes an opening and keeps its identity; a committed window stays a window, so to make it a door remove it and add one. Correcting the roof, splitting and merging keep the openings where they are; one that would no longer fit, or would stand across a cut, has to be moved or removed first.",
  },
  {
    id: "crs",
    term: "CRS",
    text: "Coordinate reference system: how coordinates map to places on Earth, named by an EPSG code such as 25833 (ETRS89 / UTM zone 33N). A vertical datum says what heights are measured from, such as 7837 (DHHN2016 heights).",
  },
  {
    id: "citygml",
    term: "CityGML",
    text: "The OGC standard (version 3.0) for 3D city models that EPSq works with underneath. You do not need to know it; names such as bldg:Building appear only if you ask for them.",
  },
] as const;

/** The parts of the editor, each with its own "?" (docs/ux/guidelines.md, "Help where you are"). */
const PLACES = [
  {
    id: "model",
    term: "Model",
    text: "Find a feature by name or identifier (/): any part of a name, or a whole identifier. The filter button beside the box narrows the search by class, by attributes (the data's own too, such as the provider's) and to the area the 3D view shows; Select all turns what is found into the selection, to read or edit together. The classes in the model, each with how many features it has, are also the layers of the 3D view: the eye shows or hides one, the dot shows it alone. Open a class to pick a feature; Shift+click adds one to the selection. Right-click (or Shift+F10) a class to show, hide or find in it, and a feature for the same menu as in the 3D view. Missing or wrong counts what the profile requires and features lack, and codes that are not in the list it binds; a count selects them, to put it right from the inspector.",
  },
  {
    id: "view",
    term: "3D view",
    text: "In Navigate (H) a drag turns the view; in Select (V) it draws a box that selects; Alt switches while held. Right-drag or the arrow keys move, scroll zooms; click selects, Shift+click adds to the selection, ⌘A selects all shown. A right-click (or Shift+F10) opens the selection's menu: the tools that apply to it with their keys, framing and layers, its details in the inspector and Remove from model. View appearance (D) switches between Shaded, with soft daylight and shadows where surfaces meet, and Fast, for smoother navigation on slower devices. The ground grid and surface edges can be switched independently. Open the corner menu of the creation tool to see all feature types. During outline drawing, dots and dashed lines mark nearby snap targets. When placing points such as trees, the tool stays on after each addition. Press Esc to stop and ? for shortcuts. Features with open findings are tinted by the most severe; the count in the legend opens their list in the change set. The Keyboard focus label marks the view as you tab through the editor. When the view is focused, the arrow keys move it.",
  },
  {
    id: "inspector",
    term: "Inspector",
    text: "What is selected: one feature (its attributes, geometry and parts, where it comes from and its versions), a new one (its attributes and shape, Reshape and Remove), or several (what the profile finds missing in them, a property set on all of them at once, and the list of them). A count of parts or surfaces, such as “3 roofs”, selects them. Click a property's name to see where its value comes from; in an open change set, Edit changes it and “Add a property…” sets one that is missing. At the bottom of the Inspector, “Remove from model…” proposes ending a top-level feature and its parts, with their history kept. New features, imports and changes to geometry are prepared here too. See Roof correction (C), Split (S) and Merge (M) for what each tool changes.",
  },
  {
    id: "changes",
    term: "Change set",
    text: "The Changes tab holds the open change set, named at its top, in sections that fold: what it changes, one change a row with its Undo at the end; ⌘Z and ⇧⌘Z undo and redo the last steps, those of the tool under way first. Every change is checked as it is made: findings say what to fix, with the fix at hand. Sources are what the edits rely on; one is needed. Review and commit ends it: committing writes new versions and cannot be undone.",
  },
  {
    id: "commands",
    term: "Commands",
    text: "⌘K or Ctrl+K finds any command by name and runs it, with its key next to it, and goes to a feature by its name or identifier. Its first entry, Ask EPSq, puts a question or an instruction in words to a language model: see Ask EPSq.",
  },
  {
    id: "ask",
    term: "Assistant",
    text: "Talk with EPSq about the model in the Assistant, a tab first beside the Inspector in the right panel: bring it in front from Ask or find in the top bar (⌘K, Ctrl+K), then Ask EPSq, or with \\; drag its tab to the edge of the Inspector's column to see the two side by side. While it answers out of sight, its tab carries a dot. A language model answers: the one EPSq Desktop's Settings (⌘, or Ctrl+,) sets up, on your computer or at the provider you chose. It sees what you have selected, so “the selection” means it, and the draft you have open, which it can add to; it remembers the conversation, so “and their heights?” follows on. Requests to start from, as cards before the first question and all of them under the light bulb beside the question box, show what it can do: some ask at once, some go into the box with parts in brackets for your values (Tab goes to the next), and some need a photo. It looks features up, counts and sums them up, checks their completeness and geometry, exports them as CSV or GeoJSON, and selects them for you, so they show in the 3D view and in the Inspector, whose tab carries a dot while the conversation stays in front; when it names features with problems without selecting them, a button under the answer selects them. Your questions sit on the right, its answers below them: the steps it took fold away under each answer, and buttons under the reply select what it found, save a file it made or open a draft it prepared; the features it names go to them. It prepares changes as the editor's tools make them: it sets attributes, draws features, corrects roofs, splits, merges and adds parts, puts in the doors and windows a photo of a facade shows, moves, resizes or removes those a wall has, and lays a photo, straightened onto its wall, as the wall's texture or takes one off. Attach the photo with the paper clip, or paste or drop it; it goes to the model with that question only, and needs a model that reads images. A photo it reads doors and windows from, or makes a texture of, stays on the wall it shows, as a source of the draft: Select its wall, under Sources in Changes, takes you there to compare, and you can retire it under Images laid on it. A change it prepares comes back as a draft change set: each value says where its source states it, and only you commit. The button that sends a question becomes Stop while it works. New conversation, beside the question box, starts afresh and puts the one you were having with the past conversations, which the clock beside it lists to reopen or forget; the latest show before you ask anything new. The conversations stay in this browser for your next visit, the latest 20.",
  },
] as const;

export type HelpTopic = (typeof TOPICS)[number]["id"] | (typeof PLACES)[number]["id"];

interface Help {
  /** Open the help, at a topic when given. */
  readonly open: (topic?: HelpTopic) => void;
  /** Show CityGML names (`bldg:roofType`) next to plain labels. Off until asked for. */
  readonly showNames: boolean;
  readonly setShowNames: (show: boolean) => void;
  /** The first-run welcome has been read. */
  readonly welcomed: boolean;
  readonly setWelcomed: () => void;
}

const HelpContext = createContext<Help | undefined>(undefined);

const NAMES_KEY = "epsq.showCityGmlNames";
const WELCOMED_KEY = "epsq.welcomed";

export function HelpProvider(props: { readonly children: ReactNode }) {
  const [topic, setTopic] = useState<HelpTopic | "top">();
  const [showNames, setShowNamesState] = useState(() => localStorage.getItem(NAMES_KEY) === "1");
  const [welcomed, setWelcomedState] = useState(() => localStorage.getItem(WELCOMED_KEY) === "1");

  const help: Help = {
    open: (next) => setTopic(next ?? "top"),
    showNames,
    setShowNames: (show) => {
      localStorage.setItem(NAMES_KEY, show ? "1" : "0");
      setShowNamesState(show);
    },
    welcomed,
    setWelcomed: () => {
      localStorage.setItem(WELCOMED_KEY, "1");
      setWelcomedState(true);
    },
  };

  usePublishCommands("help", [
    { name: "Help", run: () => help.open() },
    {
      name: showNames ? "Hide CityGML names" : "Show CityGML names",
      run: () => help.setShowNames(!showNames),
    },
  ]);

  return (
    <HelpContext.Provider value={help}>
      {props.children}
      {topic !== undefined && <HelpDialog topic={topic} onClose={() => setTopic(undefined)} />}
    </HelpContext.Provider>
  );
}

export function useHelp(): Help {
  const help = useContext(HelpContext);
  if (help === undefined) throw new Error("useHelp needs a HelpProvider");
  return help;
}

function HelpDialog(props: { readonly topic: HelpTopic | "top"; readonly onClose: () => void }) {
  const help = useHelp();
  const all = useAllCommands();
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const { topic } = props;
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w !== "");
  const found = (text: string) => words.every((w) => text.toLowerCase().includes(w));
  const places = PLACES.filter((t) => found(`${t.term} ${t.text}`));
  const terms = TOPICS.filter((t) => found(`${t.term} ${t.text}`));
  const keys = all().filter((c) => shortcutLabel(c) !== undefined && found(c.name));
  const searching = words.length > 0;

  useEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    if (!element.open) element.showModal();
    const target = topic === "top" ? null : element.querySelector<HTMLElement>(`#help-${topic}`);
    target?.scrollIntoView({ block: "center" });
    target?.focus();
  }, [topic]);

  return (
    <dialog
      ref={dialog}
      className="help-dialog"
      aria-labelledby="help-title"
      onClose={props.onClose}
    >
      <header className="help-header">
        <h2 id="help-title">Help</h2>
        <label
          className="checkbox muted"
          title="Show CityGML names beside plain labels, e.g. bldg:roofType, and the rule behind each finding"
        >
          <input
            type="checkbox"
            checked={help.showNames}
            onChange={(e) => help.setShowNames(e.target.checked)}
          />
          CityGML names
        </label>
        <button type="button" className="button" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </header>

      <input
        className="input help-search"
        type="search"
        aria-label="Search the help"
        placeholder="Search the help…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />

      {!searching && (
        <section aria-labelledby="help-start">
          <h3 id="help-start">Getting started</h3>
          <CaseAssignment />
          <GettingStarted />
        </section>
      )}

      {places.length > 0 && (
        <section aria-labelledby="help-places">
          <h3 id="help-places">The parts of the editor</h3>
          <Entries entries={places} current={topic} />
        </section>
      )}

      {terms.length > 0 && (
        <section aria-labelledby="help-words">
          <h3 id="help-words">Words used in EPSq</h3>
          <Entries entries={terms} current={topic} />
        </section>
      )}

      {keys.length > 0 && (
        <section aria-labelledby="help-keys">
          <h3 id="help-keys">Keys</h3>
          <Keys commands={keys} />
        </section>
      )}

      {searching && places.length + terms.length + keys.length === 0 && (
        <p className="empty">
          Nothing in the help mentions “{query.trim()}”. The command bar (⌘K) finds commands by
          name.
        </p>
      )}

      <section aria-labelledby="help-display">
        <h3 id="help-display">Display</h3>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={help.showNames}
            onChange={(e) => help.setShowNames(e.target.checked)}
          />
          Show CityGML names next to labels, e.g. <code>bldg:roofType</code> beside “Roof type”, and
          the rule behind each finding
        </label>
      </section>

      <footer className="help-credits">
        EPSq was conceived at{" "}
        <a href="https://shazarch.com" target="_blank" rel="noreferrer">
          Shazarch
        </a>{" "}
        and is developed by Shazarch with the EPSq contributors, as open source under the Apache
        License 2.0.
      </footer>
    </dialog>
  );
}

function Entries(props: {
  readonly entries: readonly {
    readonly id: string;
    readonly term: string;
    readonly text: string;
  }[];
  readonly current: HelpTopic | "top";
}) {
  return (
    <dl className="help-terms">
      {props.entries.map((t) => (
        <div
          key={t.id}
          id={`help-${t.id}`}
          tabIndex={-1}
          className={t.id === props.current ? "help-term current" : "help-term"}
        >
          <dt>{t.term}</dt>
          <dd>{t.text}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The shortcut sheet: the commands that have a key, as the UI offers them right now. */
function Keys(props: { readonly commands: readonly Command[] }) {
  const keyed = props.commands;
  return (
    <dl className="help-keys">
      <div>
        <dt>
          <kbd>⌘K</kbd> / <kbd>Ctrl+K</kbd>
        </dt>
        <dd>Find any command, or ask EPSq</dd>
      </div>
      <div>
        <dt>
          <kbd>Shift+F10</kbd> / right-click
        </dt>
        <dd>The menu of the selection or of a class, with the commands that apply to it</dd>
      </div>
      {keyed.map((c) => (
        <div key={c.name}>
          <dt>
            <kbd>{shortcutLabel(c)}</kbd>
          </dt>
          <dd>{c.name}</dd>
        </div>
      ))}
    </dl>
  );
}

function GettingStarted() {
  return (
    <ol className="steps">
      <li>
        <strong>Find a feature.</strong> Click it in the 3D view, pick it in the model tree on the
        left, or type its name or identifier in the search box above the tree; its filters find
        features by class, attribute and area.
      </li>
      <li>
        <strong>Read it.</strong> The inspector on the right shows its properties; click a
        property's name to see where its value comes from.
      </li>
      <li>
        <strong>Change it.</strong> Start a change set and say why, edit values, add a source, then
        validate and commit. The earlier version is kept.
      </li>
    </ol>
  );
}

/**
 * The onboarding case installed with this database, where there is one: what to do and which
 * steps the database shows done, read again each time it appears.
 */
function CaseAssignment() {
  const installed = useResource<InstalledCase | null>("/case", "Loading the tutorial");
  const titleId = useId();
  if (installed?.status !== "ok" || installed.data === null) return null;
  const { title, summary, tutorial, guide, modelSource, steps } = installed.data;
  const done = steps.filter((s) => s.done).length;
  return (
    <section className="case-assignment" aria-labelledby={titleId}>
      <h4 id={titleId}>{title}</h4>
      <p>{summary}</p>
      {modelSource !== undefined && (
        <p className="muted">
          <a href={modelSource} target="_blank" rel="noreferrer">
            Official model source
          </a>
        </p>
      )}
      <p className="muted">
        {guide === undefined ? (
          <>
            The steps are explained in <code>{tutorial}</code>, in the EPSq repository.
          </>
        ) : (
          <a href={`/api/case/guide/${guide}`} target="_blank" rel="noreferrer">
            Open the step-by-step guide
          </a>
        )}{" "}
        {done} of {steps.length} done:
      </p>
      <ol className="case-steps">
        {steps.map((s) => (
          <li key={s.step} data-done={s.done || undefined}>
            {s.done ? <Icon name="check" size={14} /> : <span className="case-step-open" />}
            <span>
              {s.step}
              <span className="visually-hidden">{s.done ? ", done" : ", to do"}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * A CityGML name beside its plain label, when the person asked to see them: a chip in its
 * module's colour, so the modules a feature draws on can be told apart at a glance.
 */
export function CityGmlName(props: { readonly name: string }) {
  const help = useHelp();
  if (!help.showNames) return null;
  const face = faceOf(props.name);
  return (
    <code
      className="citygml-name"
      data-module={face.colour}
      title={`${props.name} · ${face.module} module`}
    >
      {props.name}
    </code>
  );
}

/** Text for a property in a list of choices: the label, and the CityGML name if shown. */
export function useOptionLabel(): (name: string) => string {
  const { showNames } = useHelp();
  return (name) => (showNames ? `${label(name)} · ${name}` : label(name));
}

/** Tooltip for a plain label: what it means, and the CityGML name behind it. */
export const nameHint = (name: string, description: string | undefined) =>
  description === undefined ? name : `${description} (${name})`;

/** An EPSq word explained in place: opens the help at its entry. */
export function Term(props: { readonly topic: HelpTopic; readonly children: ReactNode }) {
  const help = useHelp();
  return (
    <button
      type="button"
      className="term"
      title={`What does “${String(props.children)}” mean?`}
      onClick={() => help.open(props.topic)}
    >
      {props.children}
    </button>
  );
}

/** First run: what EPSq is and the next step, over the 3D view until dismissed. */
export function Welcome() {
  const help = useHelp();
  if (help.welcomed) return null;
  return (
    <section className="viewport-overlay welcome" aria-labelledby="welcome-title">
      <div className="welcome-heading">
        <h2 id="welcome-title">Welcome to EPSq</h2>
        <IconButton icon="close" label="Close the welcome" onClick={help.setWelcomed} />
      </div>
      <p className="muted">
        <i lang="la">Effigies Parvae Simulacraque</i>
      </p>
      <p>
        EPSq edits the 3D city model in this database. Every change is kept as a new{" "}
        <Term topic="version">version</Term>, with who made it, why, and from which{" "}
        <Term topic="source">source</Term>.
      </p>
      <CaseAssignment />
      <GettingStarted />
      <div className="welcome-actions">
        <button type="button" className="button primary" onClick={help.setWelcomed}>
          Got it
        </button>
        <button type="button" className="button" onClick={() => help.open()}>
          Learn the words
        </button>
      </div>
    </section>
  );
}

/** The "?" of a part of the editor: opens the help at what that part does. */
export function PanelHelp(props: { readonly topic: HelpTopic; readonly name: string }) {
  const help = useHelp();
  return (
    <button
      type="button"
      className="panel-help"
      aria-label={`Help on ${props.name}`}
      title={`What ${props.name} shows and how to use it`}
      onClick={() => help.open(props.topic)}
    >
      <Icon name="help" />
    </button>
  );
}
