# ADR-0009: Choose the 3D renderer by spike

- Status: Proposed — decide at the end of M0
- Date: 2026-12-03

## Context

The viewport must show city context (3D Tiles from citydb-3dtiler or pg2b3dm, terrain,
imagery) and thousands of **editable** features with snapping, picking and live updates.

Candidates:

1. **CesiumJS as a library** (not a fork): excellent georeferencing and 3D Tiles; dynamic
   geometry updates are comparatively costly.
2. **three.js + 3DTilesRendererJS**: fast, flexible editing scene; precision must be handled
   with a local origin and relative-to-center coordinates.

## Decision

Pending. Spike: load 5,000 LoD2 buildings from a 3DCityDB v5 instance as editable geometry
over a 3D Tiles context; measure frame time, edit latency (move a vertex, re-extrude),
picking accuracy at 1 cm, memory. Record numbers here.

## Consequences

Until decided, viewport code stays behind a small `Viewport` interface in `apps/web` so the
choice does not leak into domain packages.
