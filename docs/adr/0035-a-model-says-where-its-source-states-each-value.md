# ADR-0035: A model says where its source states each value it proposes

- Status: Proposed
- Date: 2026-12-14

## Context

ADR-0004 asks every change set for at least one source, and ADR-0014 records which model
proposed a draft, for whom and on what request. That says where a change set's values come
from as a whole, not where each value does. A model asked "give the buildings without a
function their function from the register" can name the register as the source and still
fill in features the register says nothing about. The reviewer then sees a value and a source
and has no way to check one against the other without searching the source again (roadmap
R10: "the proposal supplies a value only where a source supports it, and each proposed value
and source can be checked in review before commit").

Operation parameters are recorded as JSON in the journal (ADR-0004), so a property edit can
carry more than its values without a change to the ledger's tables.

## Decision

- `set-property` takes an optional `evidence`: up to 1,000 characters saying where the change
  set's sources state these values for these features (a record, a page, a passage). It is a
  reference into a source, not a copy of it.
- The `propose` tool refuses a `set-property` without `evidence`. Its description tells the
  model to set a value only where the source states it and to leave out the features it says
  nothing about, one operation per place in the source. Clearing a value needs evidence too:
  the source says the value is wrong. A person editing in the inspector gives none; the change
  set's sources speak for them as before.
- Undo restores a value together with its evidence.
- The change set's review shows the evidence under each value it supports, so the reviewer
  can look it up before committing.
- Once committed, the feature's history shows the evidence with the value it supports, and so
  do the attribute's details in the inspector and the agent's `explain`.

## Consequences

- A reviewer can check each proposed value at the place its source names, and a model cannot
  propose a value without naming one. Whether the place says what the model claims is still
  for the person to verify: evidence is a claim, as the model id is (ADR-0014).
- A model fills one operation per place in the source, so a proposal for many features has
  many operations.
- Evidence lives in the journal, where the history reads it. The PROV export does not carry
  it yet.
