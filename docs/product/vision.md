# Vision

**EPSq is to CityGML 3.0 what a BIM authoring tool is to IFC: a native editor where the city model
is built directly in its standard, inside its database, with a record of where every piece came
from.**

The name stands for _Effigies parvae simulacraque_, "small likenesses and images", which is
what a city model is. The subtitle says what EPSq does: CityGML editor.

## The problem

Large semantic city models are assembled over years from many sources: cadastre, LiDAR,
photogrammetry, surveys, BIM, manual modelling, and now LLM-assisted work. Today:

- editing happens in general tools (SketchUp, Blender, FME) and the model round-trips through
  files, losing history and context;
- coverage is partial (mostly buildings), attributes are hard-coded, ADEs are unsupported;
- nobody can reliably answer _where does this come from, who changed it, why, and what known
  issues does it have?_

## Who it is for

- **Model maintainers** at municipalities, mapping agencies and utilities who keep a city model
  current with frequent, small, traceable edits.
- **Project modellers** who build large models fast (LoD1/LoD2 at district scale) and need
  bulk operations with guaranteed validity.
- **Researchers and consultants** who enrich models with attributes, ADEs and analyses.

## What success looks like

1. A maintainer creates a valid LoD2 building with correct semantics in under a minute, without
   knowing GML.
2. Any feature shows its full history — versions, sources, operations, authors (human or LLM),
   accepted findings — in one click.
3. Upgrading 3DCityDB or adding an ADE makes new classes and attributes editable without a
   code release.
4. The open-findings count for a project only goes down over time, and every waiver has a
   reason and a name.

## What EPSq is not

- Not a general 3D modeller (use Blender; import through the bridge).
- Not a visualisation portal (publish with 3D Tiles and existing viewers).
- Not an ETL tool (use citydb-tool, FME, or scripts for bulk format conversion).
