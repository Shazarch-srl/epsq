# SPDX-FileCopyrightText: 2026 Shazarch s.r.l. and the EPSq contributors
# SPDX-License-Identifier: GPL-3.0-or-later

"""The EPSq import package (docs/architecture/imports.md), without Blender.

A ZIP holding manifest.json and geometry.glb. Kept free of bpy so it is tested with plain
Python; the operator in __init__.py only gathers what Blender knows.
"""

import hashlib
import json
import struct
import zipfile

FORMAT = "epsq-import-package"
VERSION = 1
SOURCE_KINDS = ("import", "survey", "dataset", "derived", "manual")


def glb_mesh_nodes(glb: bytes) -> list[tuple[int, str]]:
    """Index and name of every node with a mesh in a GLB file."""
    magic, version, _ = struct.unpack_from("<III", glb, 0)
    if magic != 0x46546C67 or version != 2:
        raise ValueError("not a glTF 2.0 binary file")
    length, kind = struct.unpack_from("<II", glb, 12)
    if kind != 0x4E4F534A:
        raise ValueError("the GLB file does not start with its JSON chunk")
    gltf = json.loads(glb[20 : 20 + length])
    return [
        (i, node.get("name", f"node {i}"))
        for i, node in enumerate(gltf.get("nodes", []))
        if "mesh" in node
    ]


def manifest(
    *,
    crs: str,
    origin: tuple[float, float, float],
    source: dict,
    glb: bytes,
    hints: dict[str, str],
) -> dict:
    """The manifest for `glb`, with a class hint for objects named in `hints`."""
    if not source.get("title", "").strip():
        raise ValueError(
            "the source needs a title: say what the geometry was made from"
        )
    if source.get("kind", "import") not in SOURCE_KINDS:
        raise ValueError(f"the source kind is one of {', '.join(SOURCE_KINDS)}")
    if not crs.upper().startswith("EPSG:"):
        raise ValueError("the CRS is an EPSG code such as EPSG:25833")
    objects = []
    for node, name in glb_mesh_nodes(glb):
        entry = {"name": name, "node": node}
        if name in hints:
            entry["hint"] = {"class": hints[name]}
        objects.append(entry)
    return {
        "format": FORMAT,
        "version": VERSION,
        "crs": crs.upper(),
        "origin": [float(c) for c in origin],
        "units": "m",
        "source": {k: v for k, v in source.items() if v not in (None, "")},
        "objects": objects,
    }


def write_package(path: str, manifest_: dict, glb: bytes) -> None:
    """Write the package ZIP to `path`."""
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("manifest.json", json.dumps(manifest_, indent=2))
        archive.writestr("geometry.glb", glb)


def sha256_file(path: str) -> str:
    """Hex SHA-256 of a file."""
    digest = hashlib.sha256()
    with open(path, "rb") as file:
        for block in iter(lambda: file.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()
