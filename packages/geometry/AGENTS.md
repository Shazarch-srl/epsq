# packages/geometry

Constrained geometry kernel (ADR-0006). Pure functions on plain arrays; units are metres in
the database CRS.

- Tolerances are explicit parameters with documented defaults; never compare floats with `===`.
- Every operation preserves validity (planarity, closed shells, orientation) or returns an
  error. Tests include degenerate input (collinear points, zero area, self-intersection).
- Third-party geometry libraries (WASM included) are wrapped here and never imported elsewhere.
