# Product principles

EPSq is a native CityGML 3.0 editor for maintaining city models in 3DCityDB v5. It brings
survey, cadastral, terrain and modelling evidence into the same workflow as editing and
review, so the model keeps a record of what changed and where it came from. Its name is
_Effigies Parvae Simulacraque_, “small likenesses and images.”

EPSq serves model maintainers at municipalities, mapping agencies and utilities, project
modellers working at district scale, and researchers or consultants enriching semantic
city models. The design goals are to let a maintainer create a valid LoD 2 building in
under a minute, make a feature's history reachable in one click, let the registry expose
newly registered classes and properties, and make progress on findings visible over time.

## Principles in order of precedence

1. **The database is the truth.** EPSq edits 3DCityDB directly. Files are channels, not
   working copies.
2. **Every change has a who, a why and a source.** No anonymous edits, no unexplained data.
   Errors that are accepted are accepted by someone, for a reason.
3. **Valid by construction, verified continuously.** Tools create correct geometry and
   semantics; validation runs on every change and before every commit.
4. **The standard drives the software.** Classes, attributes and codelists come from the schema
   registry. When the standard grows, EPSq grows with data, not rewrites.
5. **Agents propose, people commit.** LLMs and scripts are first-class contributors whose work
   is reviewed like anyone else's.
6. **Less is more.** Few tools, each excellent. Remove before adding. One obvious way to do a
   thing.
7. **Earn trust visibly.** Calm interface, honest states, nothing hidden: if something is
   uncertain, invalid or unsaved, the user can see it. Care shows: a polished, consistent,
   modern look is part of being trustworthy, not decoration.
8. **Open to people who do not know CityGML.** Plain language first, the standard one hover
   away; the 3D view is pleasant to look at, to move around in and to edit. If a new user
   needs the specification to do a common task, the interface is not finished.
