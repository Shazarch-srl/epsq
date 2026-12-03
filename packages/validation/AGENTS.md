# packages/validation

Validation rules and completeness profiles. See `docs/architecture/validation.md`.

- One rule per file, named after its id (`geometry/non-planar-polygon.ts`).
- Rule ids are stable and never reused; bump `version` when behaviour changes, because
  findings in the ledger reference `(id, version)`.
- Geometry rules reuse val3dity error codes in `details.val3dityCode` where one applies.
- Each rule has tests for: valid input (no findings), each failure mode, and edge tolerance.
- Messages are written for the person fixing the model: what is wrong, where, what to do.
