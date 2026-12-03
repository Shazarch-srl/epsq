# apps/web

The editor UI. Follow `docs/ux/guidelines.md` strictly.

- Use tokens from `src/styles/tokens.css`; no raw colours, sizes or shadows in components.
- Forms for features are generated from the schema registry, never hand-written per class.
- Every view has its loading, empty, error and success states designed, not left default.
- Keyboard first: every action reachable from the command bar (⌘K / Ctrl+K).
- The 3D engine stays behind the `Viewport` interface until ADR-0009 is decided.
