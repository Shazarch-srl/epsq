# UX and UI guidelines

Groma must feel like a precise instrument: calm, predictable, honest. People trust tools that
never surprise them and never hide problems.

## Layout (one screen, no modes to get lost in)

```
┌──────────────────────────────────────────────────────────────────────┐
│ Project · Change set: "Update roofs, block 12" (draft · 3 findings) │  ← change-set bar
├────────────┬─────────────────────────────────────────┬───────────────┤
│ Model      │                                         │ Inspector     │
│ tree by    │               Viewport                  │ (schema-      │
│ class and  │                                         │  driven form) │
│ hierarchy  │                                         │               │
├────────────┴─────────────────────────────────────────┴───────────────┤
│ Findings · History · Sources                                         │  ← bottom panel
└──────────────────────────────────────────────────────────────────────┘
```

- The **change-set bar** is always visible: what you are working on, why, and its state.
- **Command bar** (⌘K / Ctrl+K) reaches every action and hosts the LLM tools. Typing a
  request and typing a command use the same box.

## Interaction rules

1. **Class first.** Creation starts by choosing what you make ("Building · LoD2"), then the
   tool guides the geometry. Never "draw a mesh, classify later".
2. **Reversible until commit.** Every operation can be undone inside a draft change set.
   Committing is the only irreversible act and is always explicit.
3. **Provenance one click away.** Every value in the inspector can reveal its source,
   operation and author.
4. **Problems are shown where they are.** Findings appear on the feature in the viewport, in
   the tree and in the inspector, not only in a list.
5. **No modal dialogs in the main flow.** Use inline panels; modals only for destructive or
   irreversible confirmations.
6. **Keyboard first, mouse friendly.** Every action has a command; frequent ones have shortcuts
   shown in the UI.
7. **Bulk is normal.** Any property edit works on a selection; any selection can come from a
   query.

## Language

- UI labels in plain language, with the CityGML name visible on hover or in a secondary line:
  "Roof type · `bldg:roofType`".
- Numbers always show units and meaningful precision (0.01 m, not 0.0100000001).
- Messages say what happened, where, and what to do next. No blame, no jargon without help.
- Localisable from day one (all strings through the i18n layer); English and Italian first.

## States (design all of them)

Loading (skeletons, not spinners, for panels), empty (teach the next step), error (cause +
action), partial (some data failed — say which), success (quiet confirmation, no confetti).

## Visual language

- Neutral, cartographic palette; colour is reserved for meaning: selection, severity
  (error / warning / info), state (draft / committed).
- Severity is never colour-only: icon + text as well.
- One type family, a tight type scale, generous whitespace in panels, dense but legible tables.
- Motion only to explain change (selection, panel open), under 200 ms, respecting
  `prefers-reduced-motion`.
- All values come from design tokens (`apps/web/src/styles/tokens.css`). Light and dark themes.

## Accessibility

WCAG 2.2 AA: contrast, focus visible, full keyboard operation of panels and forms, labels on
every control, viewport actions also available from the tree and inspector.

## Less is more — checklist before adding UI

- Can an existing control do this with a better default?
- Can this be a command instead of a button?
- Will a new user understand it without docs? If not, what label or empty state fixes that?
