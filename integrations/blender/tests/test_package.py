"""The package writer, outside Blender. Run: python3 -m unittest discover integrations/blender/tests"""

import json
import os
import struct
import sys
import tempfile
import unittest
import zipfile

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "gromatica_export"))
import package  # noqa: E402


def glb(nodes: list[dict]) -> bytes:
    text = json.dumps({"asset": {"version": "2.0"}, "nodes": nodes}).encode()
    text += b" " * (-len(text) % 4)
    return (
        struct.pack("<III", 0x46546C67, 2, 20 + len(text))
        + struct.pack("<II", len(text), 0x4E4F534A)
        + text
    )


SOURCE = {
    "title": "Flight 2026-10",
    "kind": "import",
    "capturedAt": "2026-10-14",
    "license": "",
}


class ManifestTest(unittest.TestCase):
    def test_lists_mesh_nodes_with_hints(self):
        data = glb(
            [
                {"name": "Empty"},
                {"name": "House", "mesh": 0},
                {"name": "Balcony", "mesh": 1},
            ]
        )
        result = package.manifest(
            crs="epsg:25833",
            origin=(1, 2, 3),
            source=SOURCE,
            glb=data,
            hints={"Balcony": "BuildingInstallation"},
        )
        self.assertEqual(result["format"], "gromatica-import-package")
        self.assertEqual(result["crs"], "EPSG:25833")
        self.assertEqual(result["origin"], [1.0, 2.0, 3.0])
        self.assertNotIn("license", result["source"])
        self.assertEqual(
            result["objects"],
            [
                {"name": "House", "node": 1},
                {
                    "name": "Balcony",
                    "node": 2,
                    "hint": {"class": "BuildingInstallation"},
                },
            ],
        )

    def test_refuses_a_source_without_title_or_a_crs_that_is_not_epsg(self):
        data = glb([])
        with self.assertRaises(ValueError):
            package.manifest(
                crs="EPSG:25833",
                origin=(0, 0, 0),
                source={"title": " "},
                glb=data,
                hints={},
            )
        with self.assertRaises(ValueError):
            package.manifest(
                crs="UTM33", origin=(0, 0, 0), source=SOURCE, glb=data, hints={}
            )

    def test_refuses_what_is_not_glb(self):
        with self.assertRaises(ValueError):
            package.glb_mesh_nodes(b"\0" * 40)

    def test_writes_the_two_files(self):
        data = glb([{"name": "House", "mesh": 0}])
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "p.zip")
            package.write_package(path, {"format": package.FORMAT}, data)
            with zipfile.ZipFile(path) as archive:
                self.assertEqual(archive.namelist(), ["manifest.json", "geometry.glb"])
                self.assertEqual(archive.read("geometry.glb"), data)


if __name__ == "__main__":
    unittest.main()
