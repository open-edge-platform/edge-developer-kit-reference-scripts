# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""Convert a Gaussian-splat USDZ into a 3D Gaussian Splatting PLY the Splat tab loads.

Supported: Omniverse NuRec volumes as written by NVIDIA 3DGRUT ``ply_to_usd`` (for example the
SAGE-3D InteriorGS USDZ scenes): a ``Volume`` prim with ``omni:nurec:isNuRecVolume`` whose
``OmniNuRecFieldAsset`` points at a gzip-compressed MessagePack ``.nurec`` payload holding the
Gaussians (positions, rotations, log scales, logit densities, SH colour).

The Gaussians are written in their own (local) frame, so nothing is resampled and view-dependent
colour stays exact; the Splat tab detects the up axis on load. Only a uniform scale (the prim's
transform and the stage's metersPerUnit) is applied, and the volume's crop box is honoured.
A USDZ that only holds meshes has no Gaussians to recover: import it under Assets instead.

The input is untrusted: payloads are only read from inside the package, decompression is
bounded, and the MessagePack reader accepts only the types the format uses.
"""

from __future__ import annotations

import argparse
import json
import math
import struct
import sys
import zlib
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

MAX_DECOMPRESSED_BYTES = 3 * 1024**3
MAX_GAUSSIANS = 16_000_000
MAX_MSGPACK_DEPTH = 32
SH_REST_COUNTS = {0: 0, 1: 9, 2: 24, 3: 45}


class UsdzSplatError(ValueError):
    """The file has no convertible Gaussian splat, or its splat data is malformed."""


@dataclass
class SplatConversion:
    ply: bytes
    gaussians: int
    sh_degree: int
    up_axis_hint: str | None
    source: str
    warnings: list[str] = field(default_factory=list)

    def info(self) -> dict:
        return {
            "gaussians": self.gaussians,
            "shDegree": self.sh_degree,
            "upAxisHint": self.up_axis_hint,
            "source": self.source,
            "warnings": self.warnings,
        }


# --- MessagePack (decode only; nil, bool, int, float, str, bin, array, map) -------------------


class _Reader:
    def __init__(self, data: bytes):
        self.data = memoryview(data)
        self.offset = 0

    def take(self, size: int) -> memoryview:
        end = self.offset + size
        if size < 0 or end > len(self.data):
            raise UsdzSplatError("The splat payload is truncated.")
        chunk = self.data[self.offset : end]
        self.offset = end
        return chunk

    def unpack(self, fmt: str):
        return struct.unpack(fmt, self.take(struct.calcsize(fmt)))[0]

    def value(self, depth: int = 0):
        if depth > MAX_MSGPACK_DEPTH:
            raise UsdzSplatError("The splat payload is nested too deeply.")
        tag = self.unpack(">B")
        if tag <= 0x7F:
            return tag
        if tag >= 0xE0:
            return tag - 0x100
        if 0x80 <= tag <= 0x8F:
            return self._map(tag & 0x0F, depth)
        if 0x90 <= tag <= 0x9F:
            return self._array(tag & 0x0F, depth)
        if 0xA0 <= tag <= 0xBF:
            return self._str(tag & 0x1F)
        simple = {0xC0: None, 0xC2: False, 0xC3: True}
        if tag in simple:
            return simple[tag]
        sized = {
            0xC4: (">B", "bin"), 0xC5: (">H", "bin"), 0xC6: (">I", "bin"),
            0xD9: (">B", "str"), 0xDA: (">H", "str"), 0xDB: (">I", "str"),
            0xDC: (">H", "array"), 0xDD: (">I", "array"),
            0xDE: (">H", "map"), 0xDF: (">I", "map"),
        }  # fmt: skip
        if tag in sized:
            fmt, kind = sized[tag]
            size = self.unpack(fmt)
            if kind == "bin":
                return bytes(self.take(size))
            if kind == "str":
                return self._str(size)
            if kind == "array":
                return self._array(size, depth)
            return self._map(size, depth)
        numbers = {
            0xCA: ">f", 0xCB: ">d", 0xCC: ">B", 0xCD: ">H", 0xCE: ">I", 0xCF: ">Q",
            0xD0: ">b", 0xD1: ">h", 0xD2: ">i", 0xD3: ">q",
        }  # fmt: skip
        if tag in numbers:
            return self.unpack(numbers[tag])
        raise UsdzSplatError(f"The splat payload uses an unsupported MessagePack type 0x{tag:02x}.")

    def _str(self, size: int) -> str:
        try:
            return bytes(self.take(size)).decode("utf-8")
        except UnicodeDecodeError as error:
            raise UsdzSplatError("The splat payload has invalid text.") from error

    def _array(self, size: int, depth: int) -> list:
        return [self.value(depth + 1) for _ in range(size)]

    def _map(self, size: int, depth: int) -> dict:
        result = {}
        for _ in range(size):
            key = self.value(depth + 1)
            if not isinstance(key, (str, int)):
                raise UsdzSplatError("The splat payload has an unsupported map key.")
            result[key] = self.value(depth + 1)
        return result


def unpack_msgpack(data: bytes):
    reader = _Reader(data)
    value = reader.value()
    if reader.offset != len(reader.data):
        raise UsdzSplatError("The splat payload has trailing data.")
    return value


def _decompress(data: bytes) -> bytes:
    if data[:2] != b"\x1f\x8b":
        return data
    inflater = zlib.decompressobj(16 + zlib.MAX_WBITS)
    out = inflater.decompress(data, MAX_DECOMPRESSED_BYTES + 1)
    if len(out) > MAX_DECOMPRESSED_BYTES or inflater.unconsumed_tail:
        raise UsdzSplatError("The splat payload is too large once decompressed.")
    if not inflater.eof:
        raise UsdzSplatError("The splat payload is truncated.")
    return out


# --- NuRec payload -----------------------------------------------------------------------------


@dataclass
class _Gaussians:
    positions: np.ndarray  # (N, 3) local frame
    rotations: np.ndarray  # (N, 4) w, x, y, z (unnormalised)
    log_scales: np.ndarray  # (N, 3)
    logit_opacity: np.ndarray  # (N,)
    sh_dc: np.ndarray  # (N, 3)
    sh_rest: np.ndarray  # (N, K, 3) coefficient-major


def decode_nurec(payload: bytes, warnings: list[str]) -> _Gaussians:
    root = unpack_msgpack(_decompress(payload))
    data = root.get("nre_data") if isinstance(root, dict) else None
    if not isinstance(data, dict) or not isinstance(data.get("state_dict"), dict):
        raise UsdzSplatError("The NuRec payload has no Gaussian state.")
    layer = (((data.get("config") or {}).get("layers") or {}).get("gaussians")) or {}
    expected = {
        "density_activation": "sigmoid",
        "scale_activation": "exp",
        "rotation_activation": "normalize",
    }
    for key, value in expected.items():
        if layer.get(key, value) != value:
            raise UsdzSplatError(f"Unsupported NuRec {key} '{layer.get(key)}' (expected '{value}').")
    kernel = (layer.get("particle") or {}).get("density_kernel_degree", 2)
    if kernel != 2:
        warnings.append(f"NuRec density kernel degree {kernel} is shown as a standard Gaussian.")
    precision = layer.get("precision", 32)
    dtype = {16: np.float16, 32: np.float32}.get(precision)
    if dtype is None:
        raise UsdzSplatError(f"Unsupported NuRec precision {precision}.")

    state = data["state_dict"]
    prefix = next(
        (key[: -len("positions")] for key in state if isinstance(key, str) and key.endswith(".gaussians.positions")),
        None,
    )
    if prefix is None:
        raise UsdzSplatError("The NuRec payload has no Gaussian positions.")

    def tensor(name: str, columns: int | None = None) -> np.ndarray:
        raw, shape = state.get(prefix + name), state.get(prefix + name + ".shape")
        if not isinstance(raw, bytes) or not isinstance(shape, list) or len(shape) != 2:
            raise UsdzSplatError(f"The NuRec payload is missing '{name}'.")
        rows, cols = (int(value) for value in shape)
        if columns is not None and cols != columns:
            raise UsdzSplatError(f"NuRec '{name}' has {cols} columns, expected {columns}.")
        if rows * cols * np.dtype(dtype).itemsize != len(raw):
            raise UsdzSplatError(f"NuRec '{name}' does not match its shape.")
        return np.frombuffer(raw, dtype=dtype).reshape(rows, cols).astype(np.float32)

    positions = tensor("positions", 3)
    count = len(positions)
    if not 0 < count <= MAX_GAUSSIANS:
        raise UsdzSplatError(f"The splat has {count:,} Gaussians; 1 to {MAX_GAUSSIANS:,} are supported.")
    rotations = tensor("rotations", 4)
    scales = tensor("scales", 3)
    densities = tensor("densities", 1)
    albedo = tensor("features_albedo", 3)
    specular = tensor("features_specular")
    degree = next((d for d, k in SH_REST_COUNTS.items() if k == specular.shape[1]), None)
    if degree is None:
        raise UsdzSplatError(f"NuRec SH has {specular.shape[1]} values; expected 0, 9, 24, or 45.")
    if any(len(array) != count for array in (rotations, scales, densities, albedo, specular)):
        raise UsdzSplatError("The NuRec Gaussian tensors have different lengths.")
    return _Gaussians(
        positions=positions,
        rotations=rotations,
        log_scales=scales,
        logit_opacity=densities[:, 0],
        sh_dc=albedo,
        # 3DGRUT stores higher-order SH coefficient-major: (c1 r g b, c2 r g b, ...).
        sh_rest=specular.reshape(count, specular.shape[1] // 3, 3),
    )


def write_ply(gaussians: _Gaussians) -> bytes:
    count, coefficients = gaussians.sh_rest.shape[:2]
    names = (
        ["x", "y", "z", "f_dc_0", "f_dc_1", "f_dc_2"]
        + [f"f_rest_{i}" for i in range(coefficients * 3)]
        + ["opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"]
    )
    # PLY f_rest is channel-major: all red coefficients, then green, then blue.
    rest = gaussians.sh_rest.transpose(0, 2, 1).reshape(count, coefficients * 3)
    columns = np.concatenate(
        [
            gaussians.positions,
            gaussians.sh_dc,
            rest,
            gaussians.logit_opacity[:, None],
            gaussians.log_scales,
            gaussians.rotations,
        ],
        axis=1,
    ).astype("<f4")
    header = "ply\nformat binary_little_endian 1.0\n" f"element vertex {count}\n"
    header += "".join(f"property float {name}\n" for name in names) + "end_header\n"
    return header.encode("ascii") + np.ascontiguousarray(columns).tobytes()


# --- USD side ----------------------------------------------------------------------------------


def _import_pxr():
    try:
        from pxr import Ar, Usd, UsdGeom
    except ImportError as error:  # pragma: no cover - depends on the optional extra
        raise UsdzSplatError(
            "USDZ splat import needs the optional 'usd' extra (usd-core). "
            "Install it with: uv sync --project integrations/python --extra usd"
        ) from error
    return Ar, Usd, UsdGeom


def _attr(prim, name: str):
    attr = prim.GetAttribute(name)
    return attr.Get() if attr and attr.HasAuthoredValue() else None


def _up_axis_hint(matrix: np.ndarray, stage_up: str) -> str | None:
    """Local axis that the volume's transform points along the stage's up axis, if axis-aligned."""
    up = np.array([0.0, 0.0, 1.0]) if stage_up == "Z" else np.array([0.0, 1.0, 0.0])
    rows = matrix[:3, :3]
    lengths = np.linalg.norm(rows, axis=1)
    if np.any(lengths < 1e-12):
        return None
    alignment = (rows / lengths[:, None]) @ up
    axis = int(np.argmax(np.abs(alignment)))
    if abs(alignment[axis]) < 0.99:
        return None
    return f"{'+' if alignment[axis] > 0 else '-'}{'xyz'[axis]}"


def convert_usdz_splat(source: str | Path) -> SplatConversion:
    Ar, Usd, UsdGeom = _import_pxr()
    path = Path(source)
    if path.suffix.lower() not in (".usdz", ".usd", ".usda", ".usdc") or not path.is_file():
        raise UsdzSplatError(f"Expected a .usdz file: {path.name}")
    try:
        stage = Usd.Stage.Open(str(path))
    except Exception as error:
        raise UsdzSplatError(f"Could not open the USD file: {error}") from error
    if stage is None:
        raise UsdzSplatError("Could not open the USD file.")
    root = path.resolve().parent
    warnings: list[str] = []
    xforms = UsdGeom.XformCache(Usd.TimeCode.Default())
    meshes = 0
    for prim in stage.Traverse():
        if prim.IsA(UsdGeom.Mesh):
            meshes += 1
        if not _attr(prim, "omni:nurec:isNuRecVolume"):
            continue
        payload = _read_field_payload(Ar, prim, root)
        gaussians = decode_nurec(payload, warnings)
        gaussians = _crop(gaussians, prim, warnings)
        matrix = np.array(xforms.GetLocalToWorldTransform(prim), dtype=np.float64)
        scale = abs(np.linalg.det(matrix[:3, :3])) ** (1.0 / 3.0)
        scale *= float(UsdGeom.GetStageMetersPerUnit(stage) or 1.0)
        if not math.isfinite(scale) or scale <= 0:
            raise UsdzSplatError("The splat volume has a degenerate transform.")
        if abs(scale - 1.0) > 1e-6:
            gaussians.positions *= scale
            gaussians.log_scales += math.log(scale)
        offset = _attr(prim, "omni:nurec:offset")
        if offset is not None and any(abs(float(value)) > 1e-9 for value in offset):
            warnings.append("The NuRec offset was ignored; place the backdrop in the Splat tab.")
        return SplatConversion(
            ply=write_ply(gaussians),
            gaussians=len(gaussians.positions),
            sh_degree=next(d for d, k in SH_REST_COUNTS.items() if k == gaussians.sh_rest.shape[1] * 3),
            up_axis_hint=_up_axis_hint(matrix, str(UsdGeom.GetStageUpAxis(stage))),
            source=str(prim.GetPath()),
            warnings=warnings,
        )
    if meshes:
        raise UsdzSplatError(
            "This USDZ holds meshes, not Gaussian splats. Import it under Build > Assets "
            "(Import USD) as an object instead."
        )
    raise UsdzSplatError("This USDZ has no Gaussian splat volume (Omniverse NuRec) to convert.")


def _read_field_payload(Ar, volume, root: Path) -> bytes:
    for relationship in volume.GetRelationships():
        if not relationship.GetName().startswith("field:"):
            continue
        for target in relationship.GetTargets():
            field_prim = volume.GetStage().GetPrimAtPath(target)
            attr = field_prim.GetAttribute("filePath") if field_prim else None
            value = attr.Get() if attr else None
            resolved = getattr(value, "resolvedPath", "") if value is not None else ""
            if not resolved:
                continue
            # Packaged assets resolve to "<package.usdz>[inner/path]"; stay inside the upload.
            outer = resolved.split("[", 1)[0]
            try:
                Path(outer).resolve().relative_to(root)
            except (ValueError, OSError):
                raise UsdzSplatError("The splat data points outside the uploaded file.") from None
            asset = Ar.GetResolver().OpenAsset(Ar.ResolvedPath(resolved))
            if asset is None:
                raise UsdzSplatError(f"The splat data could not be read: {value.path}")
            if asset.GetSize() > MAX_DECOMPRESSED_BYTES:
                raise UsdzSplatError("The splat data is too large.")
            return bytes(asset.GetBuffer())
    raise UsdzSplatError("The NuRec volume has no readable field asset.")


def _crop(gaussians: _Gaussians, prim, warnings: list[str]) -> _Gaussians:
    low = _attr(prim, "omni:nurec:crop:minBounds")
    high = _attr(prim, "omni:nurec:crop:maxBounds")
    if low is None or high is None:
        return gaussians
    low, high = np.array(low, dtype=np.float32), np.array(high, dtype=np.float32)
    if not (np.all(np.isfinite(low)) and np.all(np.isfinite(high)) and np.all(low <= high)):
        return gaussians
    # Half-precision positions can sit a hair outside bounds written at full precision.
    margin = 1e-3 * np.maximum(high - low, 1.0)
    low, high = low - margin, high + margin
    keep = np.all((gaussians.positions >= low) & (gaussians.positions <= high), axis=1)
    if keep.all():
        return gaussians
    if not keep.any():
        raise UsdzSplatError("The splat crop box leaves no Gaussians.")
    warnings.append(f"{int((~keep).sum()):,} Gaussians outside the crop box were left out.")
    return _Gaussians(*(getattr(gaussians, name)[keep] for name in _Gaussians.__dataclass_fields__))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Convert a Gaussian-splat USDZ to a 3DGS PLY.")
    parser.add_argument("input", help="Path to a .usdz file")
    parser.add_argument("output", help="Path of the PLY to write")
    args = parser.parse_args(argv)
    try:
        result = convert_usdz_splat(args.input)
    except UsdzSplatError as error:
        print(f"usdz-splat: {error}", file=sys.stderr)
        return 2
    Path(args.output).write_bytes(result.ply)
    print(json.dumps(result.info()))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
