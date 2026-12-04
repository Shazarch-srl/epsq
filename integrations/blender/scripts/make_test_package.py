"""Build a photogrammetry-like house in Blender and export it with the add-on.

    Blender --background --factory-startup --python make_test_package.py -- OUT_DIR [X Y Z]

The house is gabled with overhanging eaves, finely triangulated, every vertex jittered by up
to 3 cm (seeded) and without a bottom, like a mesh from a photogrammetry flight. The add-on
is registered from this repository, not installed. Writes OUT_DIR/house.blend and
OUT_DIR/house.zip.
"""

import os
import random
import sys

import bmesh
import bpy

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import gromatica_export  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1 :]
out = os.path.abspath(args[0])
origin = (
    [float(a) for a in args[1:4]] if len(args) >= 4 else [393150.0, 5819700.0, 36.0]
)
os.makedirs(out, exist_ok=True)

w, d, e, r, o = 10.0, 8.0, 6.0, 9.0, 0.6
h = d / 2
drop = (r - e) / h * o
verts = [
    (0, 0, 0), (w, 0, 0), (w, d, 0), (0, d, 0),
    (0, 0, e), (w, 0, e), (w, d, e), (0, d, e),
    (0, h, r), (w, h, r),
    (-o, -o, e - drop), (w + o, -o, e - drop), (w + o, d + o, e - drop), (-o, d + o, e - drop),
    (-o, h, r), (w + o, h, r),
    (-o, 0, e), (w + o, 0, e), (w + o, d, e), (-o, d, e),
]  # fmt: skip
faces = [
    (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7),  # walls
    (5, 6, 9), (7, 4, 8),  # gables
    (10, 11, 15, 14), (12, 13, 14, 15),  # roof slopes
    (10, 16, 17, 11), (12, 18, 19, 13),  # eaves undersides
]  # fmt: skip

bpy.ops.wm.read_factory_settings(use_empty=True)
mesh = bpy.data.meshes.new("House.001")
mesh.from_pydata(verts, [], faces)
bm = bmesh.new()
bm.from_mesh(mesh)
bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=12, use_grid_fill=True)
bmesh.ops.triangulate(bm, faces=bm.faces[:])
rng = random.Random(7)
for v in bm.verts:
    v.co.x += rng.uniform(-0.03, 0.03)
    v.co.y += rng.uniform(-0.03, 0.03)
    v.co.z += rng.uniform(-0.03, 0.03)
bm.to_mesh(mesh)
bm.free()
house = bpy.data.objects.new("House.001", mesh)
house["gromatica_class"] = "Building"
bpy.context.scene.collection.objects.link(house)
house.select_set(True)
bpy.context.view_layer.objects.active = house

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, "house.blend"))
gromatica_export.register()
result = bpy.ops.export_scene.gromatica_package(
    filepath=os.path.join(out, "house.zip"),
    source_title="Synthetic photogrammetry house (Blender test)",
    source_kind="import",
    captured_at="2026-12-04",
    accuracy=0.03,
    crs="EPSG:25833",
    origin_x=origin[0],
    origin_y=origin[1],
    origin_z=origin[2],
)
print("gromatica export:", result, len(mesh.polygons), "triangles")
