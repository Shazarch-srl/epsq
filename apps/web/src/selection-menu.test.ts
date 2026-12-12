import { describe, expect, it } from "vitest";
import type { Command } from "./commands.tsx";
import { type ClassKinds, selectionMenu, toolsFor } from "./selection-menu.ts";
import source from "./selection-menu.ts?raw";

const run = () => undefined;
// Made-up classes: what decides is what the registry says of them, never their names.
const kinds: ClassKinds = {
  construction: (c) => c === "x:Shelter" || c === "x:Pavilion",
  surface: (c) => c === "x:Panel",
};

describe("toolsFor", () => {
  it("gives one construction every tool of the selection", () => {
    expect([...toolsFor(["x:Shelter"], kinds)]).toEqual([
      "roof",
      "split",
      "part",
      "openings",
      "merge",
      "group",
    ]);
  });

  it("gives one surface windows and doors only", () => {
    expect([...toolsFor(["x:Panel"], kinds)]).toEqual(["openings"]);
  });

  it("gives one feature of another class no tool", () => {
    expect(toolsFor(["x:Bench"], kinds).size).toBe(0);
    expect(toolsFor([], kinds).size).toBe(0);
  });

  it("gives several constructions merge and group", () => {
    expect([...toolsFor(["x:Shelter", "x:Pavilion"], kinds)]).toEqual(["merge", "group"]);
  });

  it("gives several features that are not all constructions group only", () => {
    expect([...toolsFor(["x:Shelter", "x:Bench"], kinds)]).toEqual(["group"]);
  });
});

describe("selectionMenu", () => {
  const commands: Command[] = [
    { name: "Remove from model…", menu: { place: "remove", label: "Remove…" }, run },
    { name: "Frame the selection", key: "f", menu: { place: "view", label: "Frame" }, run },
    { name: "Top view", key: "t", run },
    {
      name: "Split the selection in two",
      key: "s",
      menu: { place: "tools", label: "Split" },
      unavailable: "Busy",
      run,
    },
    {
      name: "Correct the roof of the selection",
      key: "c",
      menu: { place: "tools", label: "Correct roof" },
      run,
    },
    { name: "Copy the object ID", menu: { place: "inspect", label: "Copy object ID" }, run },
  ];

  it("groups the commands with a place in the menu's order, each group as published", () => {
    expect(selectionMenu(commands).map((group) => group.map((c) => c.name))).toEqual([
      ["Split the selection in two", "Correct the roof of the selection"],
      ["Frame the selection"],
      ["Copy the object ID"],
      ["Remove from model…"],
    ]);
  });

  it("keeps an unavailable command, with its reason, beside the available ones", () => {
    const [tools] = selectionMenu(commands);
    expect(tools?.map((c) => c.unavailable)).toEqual(["Busy", undefined]);
  });

  it("leaves out empty groups and commands with no place", () => {
    expect(selectionMenu([{ name: "Top view", run }])).toEqual([]);
  });

  it("names no CityGML class in its code", () => {
    expect(source).not.toMatch(/["'`][a-z]+:[A-Z]/);
  });
});
