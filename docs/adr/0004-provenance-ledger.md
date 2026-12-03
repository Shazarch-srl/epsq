# ADR-0004: Keep a provenance ledger of change sets, operations, sources and findings

- Status: Accepted
- Date: 2026-12-03

## Context

3DCityDB's per-feature `lineage` / `reason_for_update` columns are free text: useful, but not
enough to answer "which survey produced this roof?", "which edits did the LLM propose?",
or "which errors were knowingly accepted, and by whom?".

## Decision

- A `groma` schema (migration in `packages/db/migrations`) holds:
  `agent` (person / software / llm, with provider + model id for LLMs), `source`
  (dataset, survey, import, …), `change_set` (intent, status, author, committer),
  `operation` (append-only journal of domain operations with parameters), `feature_change`
  (which FEATURE versions a change set produced) and `finding` (validation results with a
  lifecycle: open → resolved | waived-with-reason).
- Concepts follow W3C PROV (Agent, Activity, Entity) so the ledger can be exported as PROV.
- Append-only and state-transition rules are enforced **in the database** by triggers, not only
  in application code.
- Every change set needs a stated intent and at least one source before it can be committed.

## Consequences

- Any feature can be traced to its sources, operations and authors, including LLM proposals.
- Operations are replayable, which enables review, undo before commit, and audits.
- The ledger has no foreign keys into `citydb` (rows there may be removed by other tools);
  links use `objectid` plus FEATURE row ids.
