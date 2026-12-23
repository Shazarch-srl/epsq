# ADR-0025: Make a facade photo a rectified texture of the wall's plane

- Status: Accepted (2026-12-09)
- Date: 2026-12-09

## Context

Roadmap R9 asks to place a photo on a surface by matching points, adjust it and keep its
source; it must match the modelled windows and still look right after an edit and an export.
R6 already keeps facade images as references beside the model (ADR-0022): `epsq.facade_image`
holds the image, the surface it lies on by objectid, its source and two or more matched
points, from which `@epsq/geometry` (`image-map.ts`) fits a similarity, an affine map or a
homography. ADR-0022 leaves to R9 how such an image becomes model content.

CityGML 3.0 keeps textures in the Appearance module
([OGC 20-010, Appearance](https://docs.ogc.org/is/20-010/20-010.html#Appearance-section)): an
`app:Appearance` of a theme holds `app:ParameterizedTexture`s, each an image mapped onto
target surfaces either by texture coordinates for every ring vertex (`app:TexCoordList`) or
by a 3×4 matrix from world to texture coordinates (`app:TexCoordGen`), which can express a
projective map. 3DCityDB v5 stores them in `appearance` (local to a feature through
`feature_id`, or global), `surface_data`, `tex_image` (the bytes in `image_data`, or only an
`image_uri`) and `surface_data_mapping`, whose `texture_mapping` lists, by the polygon's
objectid, one `[s, t]` pair per ring coordinate, closing one included, and whose
`world_to_texture_mapping` holds the matrix
([3DCityDB appearance module](https://docs.3dcitydb.org/1.2/3dcitydb/appearance-module/)).
3DCityDB advises against global appearances; citydb-tool turns them into local ones on
import. CityJSON 2.0 maps textures only by coordinates per vertex. `commit.ts` already copies
a feature's appearances and their mappings into each new version, so a texture stored on a
feature survives edits that do not touch its surfaces.

A photo taken at an angle is a homography of the wall's plane: per-vertex coordinates can
carry it only by resampling the image, the matrix carries it exactly but few clients read it.
A wall edited later (an opening cut, a roof corrected, a split) has new rings in the same
plane, and R8 gives a wall an LoD 3 geometry beside its LoD 2 one.

## Decision

1. **A texture is model content, written by a change set.** A new domain operation in
   `@epsq/core`, `texture-surface`, names the boundary surface, the facade image it comes from
   and the theme; it is recorded with the image's source (ADR-0004) and committed by a person
   (ADR-0007). Removing a texture is the same operation without an image. Placing and
   adjusting a facade image stays a reference action (ADR-0022) until the person applies it.
2. **The texture is the photo rectified to the wall's plane, mapped by coordinates per
   vertex** (`app:TexCoordList`, `texture_mapping`). The editor resamples the facade image
   through its fitted map into an image of the wall's plane, axis-aligned with the wall, and
   keeps it as a derived facade image (source kind `derived`, citing the photo's source).
   Every texture coordinate is then an affine function of the point's place in the plane, so
   any ring in that plane, made later by an edit, gets its coordinates from the same function:
   textures follow reshapes, openings and splits without asking the person again.
   _Alternative_: keep the original photo and map it by `app:TexCoordGen`
   (`world_to_texture_mapping`): exact without resampling, but CityJSON cannot carry it and
   viewers that ignore the matrix draw the wall untextured.
3. **Images are stored in the database** (`tex_image.image_data`, with `image_uri` set to
   the file name), so 3DCityDB stays the system of record (ADR-0001) and a CityGML or
   CityJSON export carries them. _Alternative_: only `image_uri`, linking files kept
   elsewhere, which the database then does not guard.
4. **Appearances are local to the top-level feature** (`appearance.feature_id`), one per
   theme, as citydb-tool writes them on import. A theme is named by the person when the first
   texture is applied; the editor proposes the last one used in the project.
5. **Every geometry of the surface in that plane is textured**: the wall's LoD 2 polygons and,
   where R8 made one, its LoD 3 polygons and the openings in it (a window's glass shows the
   photo of the window). _Alternative_: only the LoD the person is editing.
6. **The commit recomputes texture coordinates of rings it changes.** Applying a reshape, an
   opening or a split, the commit keeps each textured surface's affine function (fitted on
   its old ring's coordinates) and writes the new rings' coordinates from it; a surface that
   leaves its plane loses its texture, and the change set's findings say so before the
   commit.
7. **The editor draws appearances** of the theme the person chooses, from what the server
   reads for the features in view; the Blender add-on keeps exporting without them.

## Consequences

- A photo placed once lies on the wall in every client that reads CityGML or CityJSON
  textures, and stays aligned through EPSq's edits; the exchange check (ADR-0023) extends to
  appearances.
- Rectifying resamples the photo: detail far from the camera is blurred, as in any rectified
  facade; the original photo stays as the facade image and its source.
- Commits that change textured surfaces write more rows (`surface_data_mapping` per
  geometry); the scale test covers it.
- Textures made elsewhere and imported are read and drawn, and kept through edits by the same
  affine rule where their coordinates are affine in the plane; others are dropped from a
  changed ring with a finding, until a case needs more.
- The editor straightens in the browser; for the agent (ADR-0036) the server does it with the
  same function (`straightenPhoto` in `@epsq/geometry`), reading and writing JPEG with
  `jpeg-js`: plain JavaScript, so the installers carry no native module. _Alternative_:
  `sharp`, faster and reading every format, but a native binary per platform to ship and sign.
  A JPEG at the size the Assistant sends holds the server for a second or two.
- Materials (`app:X3DMaterial`) and georeferenced textures (`app:GeoreferencedTexture`, as on
  terrain) are out of scope.
