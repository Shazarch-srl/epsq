# ADR-0037: A model places openings from a photo through matched wall points

- Status: Proposed
- Date: 2026-12-17
- Builds on [ADR-0024](0024-openings-are-filling-surfaces-in-an-lod3-shell.md) (openings cut by
  the kernel), [ADR-0025](0025-facade-photos-become-rectified-textures.md) (a facade photo
  rectified through matched points) and
  [ADR-0036](0036-the-agent-reads-everything-and-writes-only-drafts.md) (the agent writes
  drafts)

## Context

Putting the doors and windows of a facade into a model is slow work. A person reads a photo,
measures each opening, and types or draws it in the wall. Language models that see images can
find the openings in a photo. They cannot measure them: a photo taken from the street is in
perspective, so equal widths look unequal, and the model has no scale. Asked for
"offset, sill, width and height in metres", a model guesses by eye, and the reviewer cannot
tell a good guess from a bad one.

A model can do something easier and better defined. It can point: say where a wall corner
is in the photo, and where each corner of a window is. EPSq already turns points on a wall
matched to points in a photo into a plane-to-image homography for facade textures
(ADR-0025, `fitImageMap`). The inverse maps any pixel back to metres on the wall, whatever
the angle the photo was taken from.

## Decision

- **The agent's `openings` proposal** adds doors and windows to a wall of a current building
  or part, as the editor's opening tool does. It writes the same `reshape-feature` with the
  `epsq openings` generator, so the person can continue the draft in the editor's tool. It
  keeps the openings the wall, or the draft, already has, unless the proposal names them to
  move, resize or remove; `explain` lists them, with a `changeSet` as that draft leaves them.
  Each opening is given in metres on the wall, or by its four corners in a photo.
- **A photo's openings are read through the wall.** The model matches at least four points
  of the wall, usually its corners, which `explain` lists in metres with `walls: true`, to
  pixels in the photo. EPSq fits the homography, maps each opening's four corners back to the
  wall, and takes the rectangle they make (`openingsFromPhoto` in `@epsq/geometry`), to the
  centimetre. A bottom within 10 cm of the wall's base stands on it.
- **The points check each other.** With five or more, the homography is overdetermined.
  When the matched points disagree by more than 25 cm on the wall, the proposal is refused
  with that distance, so a misread corner does not become a misplaced window. Points with
  three or more in a line are refused, as they cannot fix a plane.
- **The kernel shapes the result.** The rectangles go to `shapeOpenings`, which refuses an
  opening outside its wall or over another (ADR-0024). The geometry stays parametric: what
  the model gives is read into rectangles on a wall, never written as coordinates.
- **The Assistant takes photos.** A person attaches up to four photos to a question, by
  button, paste or drop. The editor sends each as a JPEG no larger than 2,000 px on its
  longest side, and the model is told each photo's name and size in pixels, so its pixel
  coordinates and the server's agree. Photos go to the provider with that question only.
  They are not kept in the conversation.
- **A photo that openings are read from stays on its wall.** Once the draft holds the openings,
  EPSq lays the photo on the wall as a facade image (ADR-0022) in the person's name, by the
  points the model matched. Its source, a `survey` with the file's name and the SHA-256 of the
  image kept, becomes a source of the draft, so no other needs naming. The review links the
  source to the wall, where the photo lies in the 3D view beside the openings. A photo the wall
  already has, by its checksum, is not stored again. _Alternative_: a file attached to the source
  alone, which would keep any photo but show it away from the wall and need a second store.

## Consequences

- "Put in the doors and windows this photo shows" works on any wall the model can identify
  in the photo, from any angle, and a person reviews openings already measured.
- Accuracy depends on how well the model points. The residual check catches a misread wall
  point. It cannot catch an opening corner read a few pixels off, which shifts that opening
  by as much on the wall. The person reviews the draft and can adjust each opening in the
  editor's tool.
- A kept photo is a reference, not part of the draft: discarding the draft or undoing its
  steps leaves it on the wall until a person retires it, which keeps it in the ledger as every
  facade image. The image kept is the one the model saw, at most 2,000 px, not the original.
- A photo no wall is matched in, such as one a value was read from, is not kept. Neither is one
  an MCP client's model saw, as the client does not send it to EPSq.
- Photos are sent to the model's provider, like the person's words, so the deployment notes
  say so.
- The same pointing approach fits other readings from photos, such as the storeys or the
  eaves height of a facade, and can extend this proposal later.
