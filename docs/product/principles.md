# Product principles

Use these to settle disagreements. Earlier principles win over later ones.

1. **The database is the truth.** Groma edits 3DCityDB directly. Files are channels, not
   working copies.
2. **Every change has a who, a why and a source.** No anonymous edits, no unexplained data.
   Errors that are accepted are accepted by someone, for a reason.
3. **Valid by construction, verified continuously.** Tools create correct geometry and
   semantics; validation runs on every change and before every commit.
4. **The standard drives the software.** Classes, attributes and codelists come from the schema
   registry. When the standard grows, Groma grows with data, not rewrites.
5. **Agents propose, people commit.** LLMs and scripts are first-class contributors whose work
   is reviewed like anyone else's.
6. **Less is more.** Few tools, each excellent. Remove before adding. One obvious way to do a
   thing.
7. **Earn trust visibly.** Calm interface, honest states, nothing hidden: if something is
   uncertain, invalid or unsaved, the user can see it.
