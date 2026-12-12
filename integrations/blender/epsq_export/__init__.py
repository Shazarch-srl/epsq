# SPDX-FileCopyrightText: 2026 Shazarch s.r.l. and the EPSq contributors
# SPDX-License-Identifier: GPL-3.0-or-later

"""Export selected Blender objects as an EPSq import package (ADR-0008).

Blender prepares the geometry; EPSq classifies, validates and sources it. This add-on
only writes the package: File > Export > EPSq import package (.zip).
"""

import os
import tempfile

import bpy
from bpy.props import EnumProperty, FloatProperty, StringProperty
from bpy_extras.io_utils import ExportHelper

from . import package


class EXPORT_OT_epsq_package(bpy.types.Operator, ExportHelper):
    """Write the selected meshes and a description of their source for EPSq"""

    bl_idname = "export_scene.epsq_package"
    bl_label = "Export EPSq import package"
    bl_options = {"PRESET"}

    filename_ext = ".zip"
    filter_glob: StringProperty(default="*.zip", options={"HIDDEN"})

    source_title: StringProperty(
        name="Source",
        description="What the geometry was made from, e.g. a flight or survey",
    )
    source_kind: EnumProperty(
        name="Kind",
        items=[(k, k.capitalize(), "") for k in package.SOURCE_KINDS],
        default="import",
    )
    captured_at: StringProperty(
        name="Captured on", description="Date of capture, YYYY-MM-DD"
    )
    accuracy: FloatProperty(name="Accuracy (m)", min=0.0, default=0.0, precision=3)
    license: StringProperty(name="Licence")
    crs: StringProperty(
        name="CRS", description="EPSG code of the scene", default="EPSG:25833"
    )
    origin_x: FloatProperty(
        name="Origin X", precision=3, description="CRS easting of Blender's 0"
    )
    origin_y: FloatProperty(
        name="Origin Y", precision=3, description="CRS northing of Blender's 0"
    )
    origin_z: FloatProperty(
        name="Origin Z", precision=3, description="Height of Blender's 0"
    )

    def invoke(self, context, event):
        # BlenderGIS keeps the georeference in scene properties; use it when present.
        scene = context.scene
        if "SRID" in scene:
            self.crs = str(scene["SRID"])
        if "crs x" in scene and "crs y" in scene:
            self.origin_x, self.origin_y = float(scene["crs x"]), float(scene["crs y"])
        return ExportHelper.invoke(self, context, event)

    def execute(self, context):
        meshes = [o for o in context.selected_objects if o.type == "MESH"]
        if not meshes:
            self.report({"ERROR"}, "Select the mesh objects to export.")
            return {"CANCELLED"}
        with tempfile.TemporaryDirectory() as folder:
            glb_path = os.path.join(folder, "geometry.glb")
            bpy.ops.export_scene.gltf(
                filepath=glb_path,
                export_format="GLB",
                use_selection=True,
                export_apply=True,
                export_yup=True,
                export_materials="NONE",
                export_texcoords=False,
                export_normals=False,
                export_cameras=False,
                export_lights=False,
            )
            with open(glb_path, "rb") as file:
                glb = file.read()
        source = {
            "title": self.source_title.strip(),
            "kind": self.source_kind,
            "capturedAt": self.captured_at.strip(),
            "license": self.license.strip(),
        }
        if self.accuracy > 0:
            source["accuracyMeters"] = round(self.accuracy, 4)
        if bpy.data.filepath:
            source["blenderFile"] = {
                "name": os.path.basename(bpy.data.filepath),
                "sha256": package.sha256_file(bpy.data.filepath),
            }
        hints = {
            o.name: str(o["epsq_class"]) for o in meshes if "epsq_class" in o
        }
        try:
            manifest = package.manifest(
                crs=self.crs,
                origin=(self.origin_x, self.origin_y, self.origin_z),
                source=source,
                glb=glb,
                hints=hints,
            )
        except ValueError as problem:
            self.report({"ERROR"}, str(problem).capitalize() + ".")
            return {"CANCELLED"}
        package.write_package(self.filepath, manifest, glb)
        self.report(
            {"INFO"}, f"Wrote {len(manifest['objects'])} objects to {self.filepath}"
        )
        return {"FINISHED"}


def menu(self, context):
    self.layout.operator(
        EXPORT_OT_epsq_package.bl_idname, text="EPSq import package (.zip)"
    )


def register():
    bpy.utils.register_class(EXPORT_OT_epsq_package)
    bpy.types.TOPBAR_MT_file_export.append(menu)


def unregister():
    bpy.types.TOPBAR_MT_file_export.remove(menu)
    bpy.utils.unregister_class(EXPORT_OT_epsq_package)
