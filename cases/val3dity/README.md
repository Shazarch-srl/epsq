# EPSq beside val3dity

EPSq's geometry rules follow the error codes and default tolerances of
[val3dity](https://val3dity.readthedocs.io/), the reference validator of 3D city models. This is
the comparison of the two on the same input (roadmap R11): how to run it, what it gave and why
they differ. It was last run on 2026-12-24 with val3dity 2.7.0.

## Run it

```bash
docker build -t epsq-val3dity cases/val3dity
node apps/server/scripts/val3dity.ts export work/val3dity
docker run --rm --network none -v "$PWD/work/val3dity:/data" epsq-val3dity /data/polygons.json --report /data/polygons.report.json
docker run --rm --network none -v "$PWD/work/val3dity:/data" epsq-val3dity /data/solids.json --report /data/solids.report.json
node apps/server/scripts/val3dity.ts compare work/val3dity/polygons.json work/val3dity/polygons.report.json
node apps/server/scripts/val3dity.ts compare work/val3dity/solids.json work/val3dity/solids.report.json
```

The export only reads the database the `PG*` variables name. Building the image downloads
val3dity's source and about 110 MB of Debian packages. val3dity is GPL-3.0 and stays a separate
program: EPSq neither links nor ships it.

Each polygon is a feature of its own, because val3dity looks for folds only once every polygon
beside it is sound. Solids are exported again whole. Coordinates are written as stored, in
[tu3djson](https://github.com/tudelft3d/tu3djson), not rounded to a grid as CityJSON would.

## Results

**Berlin Mitte tile**, 763 buildings, all tolerances at their defaults:

| Code | On              | Both | EPSq only | val3dity only |
| ---- | --------------- | ---- | --------- | ------------- |
| 104  | 24,287 polygons | 3    | 0         | 0             |
| 204  | 24,287 polygons | 8    | 0         | 0             |
| 302  | 1,551 solids    | 58   | 9         | 0             |
| 303  | 1,551 solids    | 0    | 2         | 3             |
| 305  | 1,551 solids    | 0    | 1         | 0             |
| 307  | 1,551 solids    | 0    | 0         | 1             |

**OGC examples** (`cases/ogc-examples`, read from the files by EPSq's importer), 17,231 polygons
and 9 solids. The solids have no defect of their shell in either.

| Code | On              | Both | EPSq only | val3dity only |
| ---- | --------------- | ---- | --------- | ------------- |
| 101  | 17,231 polygons | 0    | 3,278     | 0             |
| 102  | 17,231 polygons | 123  | 0         | 3,278         |
| 104  | 17,231 polygons | 5    | 11        | 0             |

**Defects made on purpose.** Neither sample holds a 203, a 307, a 405 or a misplaced hole, so
sound Berlin polygons and solids were damaged at random, 20 to 100 of each kind. The two agree on
every polygon of two corners (101) or with a corner doubled (102), and on every solid of three
faces (301), with a face removed (302) or doubled (303), a second piece far away (305) or all
faces turned (405). With one face turned EPSq gives 307 to all 100, val3dity to 96 and 303 to the
other 4. Of 900 polygons with a corner lifted by 2 to 50 mm (203, 204) they judge 899 alike, sound
or not.

## Why they differ

- **101 and 102.** The 3,278 are triangles with two corners at the same place. val3dity reports
  the repeated corner; EPSq reports that no area is left, since removing the corner, its advice
  for 102, would not mend them.
- **104.** The 11 are triangles whose three corners are on one line. val3dity tests that exactly,
  so the last decimal of a coordinate hides it; EPSq allows a micrometre.
- **Solids: val3dity stops at the first level that fails.** It checks the shell only when every
  polygon of the solid is sound. Of the 16 solids judged differently, 8 have a folded polygon and 3
  a crossing outline, reported in place of the shell's defects; EPSq reports both, each where it is.
- **302, 303 and 307.** val3dity builds the shell triangle by triangle, and gives 303 or 307 to one
  it cannot attach before it looks for gaps. Four solids with corners 1 to 2 mm apart, just beyond
  the snapping tolerance, are such: EPSq calls them what they are, open along those edges.
- **305.** In one solid a wall touches the rest at a single corner. EPSq counts pieces joined by
  edges, so two; val3dity reports the gap alone.
- **203 beside 204.** On a polygon too far from its plane val3dity does not go on to the folds;
  EPSq may report both.
- **Not checked by EPSq:** holes that cross the outline (201), lie outside it (206), or are wound
  as it is (208), the other rules on holes (202, 205, 207), faces that cross each other (306), and
  vertices where a shell pinches (303 names edges only). val3dity found none of them in the two
  samples.

## What it corrected in EPSq

The first run disagreed on 138 of Berlin's polygons; the last on none.

- **Folds that were not.** 131 flat surfaces were called folded because of a sliver under 2 mm wide
  in their triangulation. The triangulation now avoids slivers the polygon does not force, as
  val3dity's does.
- **Surfaces drawn from behind.** The winding of a triangulation was read from its first triangle.
  Where that was a sliver, the whole surface was turned, drawn from behind and sometimes called folded: 631 m² in Berlin.
- **Planes of narrow strips.** The distance of 203 was measured from a plane that turned with the
  rounding of one corner. It is now the plane that fits all corners best.
- **Small sound outlines.** Round handles 2 cm across were said to cross themselves, by a
  tolerance that was an area. It is now a distance.
- **Triangles on a line** had no finding, and now have 104.
