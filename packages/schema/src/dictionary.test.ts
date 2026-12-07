import { describe, expect, it } from "vitest";
import { parseDictionary } from "./dictionary.ts";

const ADV = `<?xml version="1.0" encoding="UTF-8"?>
<gml:Dictionary xmlns="http://www.opengis.net/gml" xmlns:gml="http://www.opengis.net/gml" gml:id="RoofTypeType">
  <name>RoofTypeType</name>
  <dictionaryEntry>
    <gml:Definition gml:id="AdVid357">
      <gml:description></gml:description>
      <gml:name codeSpace="http://www.adv-online.de/codespaces">1000</gml:name>
      <gml:name>Flachdach</gml:name>
    </gml:Definition>
  </dictionaryEntry>
  <dictionaryEntry>
    <gml:Definition gml:id="AdVid358">
      <gml:name codeSpace="http://www.adv-online.de/codespaces">2100</gml:name>
      <gml:name>Pultdach &amp; Sh&#xE9;d</gml:name>
    </gml:Definition>
  </dictionaryEntry>
</gml:Dictionary>`;

const SIG3D = `<gml:Dictionary xmlns:gml="http://www.opengis.net/gml" gml:id="function">
  <gml:name>_AbstractBuilding_function</gml:name>
  <gml:dictionaryEntry>
    <gml:Definition gml:id="id1000">
      <gml:description>residential building</gml:description>
      <gml:name>1000</gml:name>
    </gml:Definition>
  </gml:dictionaryEntry>
</gml:Dictionary>`;

describe("parseDictionary", () => {
  it("reads AdV's convention: the code has a code space, the meaning is the other name", () => {
    expect(parseDictionary(ADV)).toEqual({
      ok: true,
      entries: [
        { code: "1000", definition: "Flachdach" },
        { code: "2100", definition: "Pultdach & Shéd" },
      ],
    });
  });

  it("reads SIG3D's convention: the name is the code, the description its meaning", () => {
    expect(parseDictionary(SIG3D)).toEqual({
      ok: true,
      entries: [{ code: "1000", definition: "residential building" }],
    });
  });

  it("refuses what is not a dictionary, defines nothing or repeats a code", () => {
    expect(parseDictionary("<html></html>")).toMatchObject({ ok: false });
    expect(parseDictionary('<gml:Dictionary gml:id="x"></gml:Dictionary>')).toMatchObject({
      ok: false,
      problem: "The dictionary defines no code.",
    });
    const twice = ADV.replace(">2100<", ">1000<");
    expect(parseDictionary(twice)).toEqual({ ok: false, problem: "Code 1000 repeats." });
  });
});
