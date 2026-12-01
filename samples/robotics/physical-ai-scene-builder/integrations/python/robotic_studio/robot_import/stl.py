# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""Binary STL output and vertex-clustering simplification for robot meshes."""

from __future__ import annotations

import numpy as np

_STL_DTYPE = np.dtype([("normal", "<f4", 3), ("vertices", "<f4", (3, 3)), ("attributes", "<u2")])


def write_binary_stl(vertices: np.ndarray, triangles: np.ndarray) -> bytes:
    """Serialize an indexed triangle mesh as binary STL (metres, counter-clockwise outward)."""
    corners = np.asarray(vertices, dtype=np.float64)[np.asarray(triangles, dtype=np.int64)]
    normals = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
    lengths = np.linalg.norm(normals, axis=1, keepdims=True)
    normals = np.divide(normals, lengths, out=np.zeros_like(normals), where=lengths > 0)
    records = np.zeros(len(corners), dtype=_STL_DTYPE)
    records["normal"] = normals
    records["vertices"] = corners
    return b"\0" * 80 + np.uint32(len(records)).tobytes() + records.tobytes()


def cluster_simplify(
    vertices: np.ndarray, triangles: np.ndarray, max_triangles: int
) -> tuple[np.ndarray, np.ndarray]:
    """Reduce a mesh to at most ``max_triangles`` by snapping vertices to a grid.

    Each occupied cell keeps its original vertex farthest from the mesh centroid, so the convex
    hull (what MuJoCo collides) shrinks as little as possible. Degenerate and repeated triangles
    are dropped.
    """
    if len(triangles) <= max_triangles:
        return vertices, triangles
    lower = vertices.min(axis=0)
    extent = max(float((vertices.max(axis=0) - lower).max()), 1e-9)
    reach = np.linalg.norm(vertices - vertices.mean(axis=0), axis=1)
    order = np.argsort(reach)

    def collapse(cells: int) -> tuple[np.ndarray, np.ndarray]:
        keys = np.minimum(((vertices - lower) / extent * cells).astype(np.int64), cells - 1)
        _, cluster = np.unique(keys, axis=0, return_inverse=True)
        cluster = cluster.reshape(-1)
        keep = np.zeros(int(cluster.max()) + 1, dtype=np.int64)
        keep[cluster[order]] = order  # the last write per cell is the farthest vertex
        mapped = cluster[triangles]
        valid = (
            (mapped[:, 0] != mapped[:, 1])
            & (mapped[:, 1] != mapped[:, 2])
            & (mapped[:, 0] != mapped[:, 2])
        )
        mapped = np.unique(mapped[valid], axis=0)
        return vertices[keep], mapped

    best = collapse(2)
    low, high = 2, 1024
    while low < high:
        middle = (low + high + 1) // 2
        candidate = collapse(middle)
        if len(candidate[1]) <= max_triangles:
            best, low = candidate, middle
        else:
            high = middle - 1
    return best
