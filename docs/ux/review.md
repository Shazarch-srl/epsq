# UX review

Where the editor stands against `guidelines.md` and principles 7–8. Updated as gaps close;
the order is the order of work.

Reviewed 2026-12-03 on the M1 editor (tree, viewport, inspector, change-set bar, bottom
panel), light and dark themes, 800 × 600 and wider.

## What already works

- One screen, no modes; the change-set bar always says what you are working on and its state.
- Honest states: skeletons, empty states that teach, errors with cause and retry.
- Committing is the only irreversible act and asks for confirmation inline.
- Forms come from the registry; codes show their meaning when the codelist is known.
- Severity is shown with text, not colour alone; design tokens for every colour and space;
  light and dark themes; visible focus.

## Gaps, in order of impact

| #   | Gap                                                                                                                                                             | Guideline                      | Plan |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | ---- |
| 1   | All strings are hard-coded English; there is no i18n layer (English and Italian were due "from day one").                                                       | Language                       | U2   |
| 2   | The 3D view is flat-lit, edgeless and floating: volumes read poorly, there is no ground, no north, no "frame all", and navigation is not explained.             | The 3D view                    | U3   |
| 3   | CityGML names are as prominent as labels; the first screen does not say what to do; change set, source and finding are never explained; raw codes have no hint. | For people new to CityGML      | U4   |
| 4   | Findings live only in the bottom list, not on the feature in the tree, inspector or viewport; provenance of a value is not one click away.                      | Interaction rules 3 and 4      | U5   |
| 5   | No product identity: a word mark only, default typography; contrast of muted text not checked in both themes.                                                   | Visual language, accessibility | U6   |
| 6   | The ⌘K hint promises a command bar that does not exist yet.                                                                                                     | Interaction rule 6             | M3   |
| 7   | Discarding a change set has no confirmation although it cannot be resumed.                                                                                      | Interaction rule 5             | U4   |
