# packages/core

Domain model: features, operations, change sets, provenance. Pure TypeScript.

- Every state change is a function `(state, input, now) => Result<newState>`; never mutate
  inputs.
- Change set lifecycle and commit rules live here and are mirrored by database triggers in
  `packages/db/migrations`. If you change one, change the other and test both.
- A new kind of edit = a new domain operation (name + typed params + apply function + tests).
  Operations are what humans, scripts and LLMs all use.
