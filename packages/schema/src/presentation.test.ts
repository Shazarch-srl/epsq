import { describe, expect, it } from "vitest";
import {
  classLabel,
  classPlural,
  faceOf,
  moduleUrl,
  STANDARD_URL,
  standardUrl,
} from "./presentation.ts";

describe("presentation layer", () => {
  it("gives a listed class its plain label, icon and its module's colour", () => {
    expect(faceOf("veg:SolitaryVegetationObject")).toEqual({
      label: "Tree or plant",
      icon: "tree",
      colour: 2,
      module: "Vegetation",
      summary: "A single tree, bush or other plant.",
    });
  });

  it("falls back to the module's face for a class it does not list", () => {
    expect(faceOf("bldg:Storey").colour).toBe(1);
    expect(faceOf("tran:Intersection")).toMatchObject({
      label: "Intersection",
      icon: "road",
      module: "Transportation",
    });
  });

  it("falls back to a neutral face outside the CityGML modules", () => {
    expect(faceOf("energy:ThermalZone")).toEqual({
      label: "Thermal zone",
      icon: "object",
      colour: 8,
      module: "energy",
    });
    expect(classLabel("energy:ThermalZone")).toBe("Thermal zone");
  });

  it("links CityGML classes to their entry in OGC 20-010, and nothing else", () => {
    expect(standardUrl("bldg:BuildingPart")).toBe(`${STANDARD_URL}#BuildingPart-section`);
    expect(standardUrl("energy:ThermalZone")).toBeUndefined();
    expect(moduleUrl("veg:PlantCover")).toBe(`${STANDARD_URL}#toc40`);
  });
  it("names several features of a class, furniture included", () => {
    expect(classPlural("con:WallSurface")).toBe("Walls");
    expect(classPlural("bldg:BuildingFurniture")).toBe("Furniture");
    expect(classPlural("energy:ThermalZone")).toBe("Thermal zones");
  });
});
