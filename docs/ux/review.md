# UX review

Where the editor stands against `guidelines.md` and principles 7–8. Updated as gaps close;
the order is the order of work.

Reviewed 2026-12-03 on the M1 editor (tree, viewport, inspector, change-set bar, bottom
panel), light and dark themes, 800 × 600 and wider.

## What already works

- One screen, no modes; the change-set bar always says what you are working on and its state.
- Honest states: skeletons, empty states that teach, errors with cause and retry.
- Committing and discarding cannot be undone and ask for confirmation inline.
- Forms come from the registry; codes show their meaning when the codelist is known.
- Severity is shown with text, not colour alone; design tokens for every colour and space;
  light and dark themes; visible focus.
- The 3D view (U3, 2026-12-03): sky and sun light, roofs and walls in their own tones,
  edges, a ground with a 50 m grid fading into the horizon, hover, eased flights, a compass
  that faces north on click, "frame selection" and "show the whole area" buttons and keys,
  zoom towards the pointer, and the controls explained in the view. Edges cost about 130 ms
  for a full 3,000-building area load.
- For people new to CityGML (U4, 2026-12-03): plain labels only, CityGML names on hover or
  with the "CityGML names" switch; levels of detail read "LoD 2"; a first-run welcome with
  three steps; a Help dialog with getting started and the words Groma uses; those words are
  explained where they first appear (change set, source, finding, version).

## Gaps, in order of impact

| #   | Gap                                                                                                                                        | Guideline                      | Plan |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------ | ---- |
| 1   | ~~The 3D view is flat-lit, edgeless and floating~~: done in U3 (above). Findings in the view remain (gap 3).                               | The 3D view                    | U3 ✓ |
| 2   | ~~CityGML names as prominent as labels; no first-run guidance~~: done in U4 (above).                                                       | For people new to CityGML      | U4 ✓ |
| 3   | Findings live only in the bottom list, not on the feature in the tree, inspector or viewport; provenance of a value is not one click away. | Interaction rules 3 and 4      | U5   |
| 4   | No product identity: a word mark only, default typography; contrast of muted text not checked in both themes.                              | Visual language, accessibility | U6   |
| 5   | The ⌘K hint promises a command bar that does not exist yet.                                                                                | Interaction rule 6             | M3   |
