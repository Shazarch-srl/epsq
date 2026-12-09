import { describe, expect, it } from "vitest";
import { type Command, commandFor, matching, sharedKeys, shortcutLabel } from "./commands.tsx";

const run = () => undefined;
const commands: Command[] = [
  { name: "Select", key: "v", run },
  { name: "Frame the loaded area", key: "a", also: ["Home"], run },
  { name: "Keys and navigation", key: "?", run },
  { name: "Validate the change set", run },
];

describe("commandFor", () => {
  it("matches a letter in either case, a symbol and an extra key", () => {
    expect(commandFor(commands, "V")?.name).toBe("Select");
    expect(commandFor(commands, "?")?.name).toBe("Keys and navigation");
    expect(commandFor(commands, "Home")?.name).toBe("Frame the loaded area");
  });

  it("finds nothing for a key no command has", () => {
    expect(commandFor(commands, "x")).toBeUndefined();
    expect(commandFor(commands, "h")).toBeUndefined();
  });
});

describe("sharedKeys", () => {
  it("finds a key two commands claim, also as an extra key", () => {
    expect(sharedKeys([...commands, { name: "Group", key: "v", run }])).toEqual(["v"]);
    expect(sharedKeys([...commands, { name: "Home view", key: "Home", run }])).toEqual(["Home"]);
  });

  it("finds none when every key is its own", () => {
    expect(sharedKeys(commands)).toEqual([]);
  });
});

describe("matching", () => {
  it("keeps commands holding every word, in any order and case", () => {
    expect(matching(commands, "AREA loaded").map((c) => c.name)).toEqual(["Frame the loaded area"]);
    expect(matching(commands, "  ")).toHaveLength(commands.length);
  });

  it("finds nothing when one word is missing", () => {
    expect(matching(commands, "validate roof")).toEqual([]);
  });
});

describe("shortcutLabel", () => {
  it("reads letters in capitals and prefers a chord", () => {
    expect(shortcutLabel({ key: "v" })).toBe("V");
    expect(shortcutLabel({ key: "Home" })).toBe("Home");
    expect(shortcutLabel({ chord: "⌘K" })).toBe("⌘K");
    expect(shortcutLabel({})).toBeUndefined();
  });
});
