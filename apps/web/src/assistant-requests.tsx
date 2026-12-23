/**
 * Requests to start from in the Assistant (docs/architecture/llm-tools.md): what it can do,
 * shown by example. Some ask at once; some go into the question box with blanks in brackets
 * for the person's own values; one asks for a photo first.
 */
import { Icon, type IconName } from "./icons.tsx";

/** What starting a request does. */
export type Start =
  /** Asks it as it is. */
  | "ask"
  /** Puts it in the question box, its first [blank] selected for the person's value. */
  | "fill"
  /** Puts it in the question box and asks for a photo to go with it. */
  | "photo";

/** A request to start from: its icon, its words, and what clicking it does. */
export interface Request {
  readonly icon: IconName;
  readonly words: string;
  readonly start: Start;
}

/** A request shown first, with a title saying what it is for. */
interface Featured extends Request {
  readonly title: string;
}

const PHOTO_OPENINGS: Featured = {
  icon: "window",
  title: "Doors and windows from a photo",
  words: "Put the doors and windows this photo shows in the selected building.",
  start: "photo",
};
const MISSING: Featured = {
  icon: "missing",
  title: "What is missing",
  words: "Which features lack what the profile requires?",
  start: "ask",
};
const PROBLEMS: Featured = {
  icon: "select",
  title: "Geometry problems",
  words: "Select the buildings whose geometry has problems.",
  start: "ask",
};
const SET_FROM_SOURCE: Featured = {
  icon: "draft",
  title: "Values from a source",
  words: "Set [the storeys above ground] of the selection to [4], from [the 2026 survey].",
  start: "fill",
};

/** The requests shown first: what sets the Assistant apart, one of each way to start. */
const FEATURED: readonly Featured[] = [PHOTO_OPENINGS, MISSING, PROBLEMS, SET_FROM_SOURCE];

/** Every request to start from, by what it does. */
const GROUPS: readonly { readonly name: string; readonly requests: readonly Request[] }[] = [
  {
    name: "Find and count",
    requests: [
      { icon: "ask", words: "What can you do?", start: "ask" },
      {
        icon: "search",
        words: "How many buildings are there of each function?",
        start: "ask",
      },
      { icon: "roof", words: "Which buildings have no roof type?", start: "ask" },
      {
        icon: "history",
        words: "Who changed the selected feature last, and why?",
        start: "ask",
      },
    ],
  },
  {
    name: "Check",
    requests: [
      MISSING,
      PROBLEMS,
      { icon: "warning", words: "Why is the selected feature flagged?", start: "ask" },
    ],
  },
  {
    name: "Export",
    requests: [
      {
        icon: "attributes",
        words: "Export the buildings without a roof type as a table.",
        start: "ask",
      },
      { icon: "map-layers", words: "Export the selection as GeoJSON.", start: "ask" },
    ],
  },
  {
    name: "Prepare a draft",
    requests: [
      SET_FROM_SOURCE,
      {
        icon: "roof",
        words: "Give the selected building a [gable] roof, eaves at [9] m and ridge at [14] m.",
        start: "fill",
      },
      {
        icon: "building-part",
        words: "Add a part [4] × [6] m on the [east] side of the selected building, [3] m high.",
        start: "fill",
      },
      {
        icon: "split",
        words: "Split the selected part in two where [the roof steps up].",
        start: "fill",
      },
      PHOTO_OPENINGS,
      {
        icon: "window",
        words: "Move the [ground-floor] windows of the selected building up by [0.2] m.",
        start: "fill",
      },
      {
        icon: "facade-image",
        words: "Lay this photo as the texture of the wall it shows in the selected building.",
        start: "photo",
      },
      { icon: "undo", words: "Undo the last step of the open draft.", start: "ask" },
    ],
  },
];

/** What a click on a request does, as its button tells it. */
const STARTS: Record<
  Start,
  { readonly icon: IconName; readonly key: string; readonly tells: string }
> = {
  ask: { icon: "send", key: "asks now", tells: "Asks it now" },
  fill: {
    icon: "edit",
    key: "fill in the [blanks]",
    tells: "Puts it in the question box: fill in the parts in brackets, Tab goes to the next",
  },
  photo: {
    icon: "attach",
    key: "with a photo",
    tells: "Puts it in the question box and asks for a photo",
  },
};

/** The featured requests as cards, before the first question. */
export function FeaturedRequests(props: {
  readonly onStart: (request: Request) => void;
  readonly onMore: () => void;
}) {
  return (
    <div className="assistant-featured">
      <ul aria-label="Start from">
        {FEATURED.map((request) => (
          <li key={request.words}>
            <button
              type="button"
              className="assistant-card"
              title={STARTS[request.start].tells}
              onClick={() => props.onStart(request)}
            >
              <span className="assistant-card-icon">
                <Icon name={request.icon} size={20} />
              </span>
              <strong>{request.title}</strong>
              <span className="assistant-card-words">{request.words}</span>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="link-button" onClick={props.onMore}>
        More requests to start from
      </button>
    </div>
  );
}

/** Every request to start from, by what it does, each saying what a click does. */
export function AllRequests(props: { readonly onStart: (request: Request) => void }) {
  return (
    <div className="assistant-requests">
      <h3>Requests to start from</h3>
      <ul className="muted assistant-requests-key" aria-label="What a click does">
        {Object.values(STARTS).map((start) => (
          <li key={start.icon}>
            <Icon name={start.icon} size={14} />
            {start.key}
          </li>
        ))}
      </ul>
      {GROUPS.map((group) => (
        <section key={group.name} aria-label={group.name}>
          <h4>{group.name}</h4>
          <ul>
            {group.requests.map((request) => (
              <li key={request.words}>
                <button
                  type="button"
                  className="assistant-request"
                  title={STARTS[request.start].tells}
                  onClick={() => props.onStart(request)}
                >
                  <Icon name={request.icon} size={16} />
                  <span>{request.words}</span>
                  <span className="assistant-request-start">
                    <Icon name={STARTS[request.start].icon} size={14} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Where the next [blank] of `words` from `from` on is, to select it; undefined past the last. */
export function nextBlank(words: string, from = 0): readonly [number, number] | undefined {
  const start = words.indexOf("[", from);
  const end = start < 0 ? -1 : words.indexOf("]", start);
  return end < 0 ? undefined : [start, end + 1];
}
