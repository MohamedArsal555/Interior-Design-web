"""Binary glTF 2.0 (GLB) parsing, validation, bounds extraction, and export."""

import json
from pathlib import Path
import struct
from uuid import uuid4

import numpy as np

MAX_GLB_BYTES = 15 * 1024 * 1024
MAX_RECOMMENDED_TRIANGLES = 150_000


class GlbValidationError(ValueError):
    """Raised when a GLB file violates glTF 2.0, safety, or renderability constraints."""


def parse_glb(raw: bytes) -> tuple[dict, bytes]:
    """Parse GLB 2.0 bytes into (json_document, bin_chunk)."""
    if not raw or len(raw) > MAX_GLB_BYTES:
        raise GlbValidationError("Furniture GLB models must be 15 MB or smaller.")
    if len(raw) < 28:
        raise GlbValidationError("Invalid GLB header.")
    try:
        magic, version, total_len, json_len, json_type = struct.unpack_from("<4sIII4s", raw, 0)
        boundary = 20 + json_len
        if (
            magic != b"glTF"
            or version != 2
            or total_len != len(raw)
            or json_type != b"JSON"
            or boundary + 8 > total_len
            or json_len % 4 != 0
        ):
            raise GlbValidationError("Malformed GLB 2.0 container.")
        bin_len, bin_type = struct.unpack_from("<I4s", raw, boundary)
        if bin_type != b"BIN\x00" or boundary + 8 + bin_len != total_len:
            raise GlbValidationError("GLB binary buffer chunk is missing or misaligned.")
        document = json.loads(raw[20:boundary].decode("utf-8"))
        bin_chunk = raw[boundary + 8 :]
    except GlbValidationError:
        raise
    except (UnicodeDecodeError, json.JSONDecodeError, struct.error) as exc:
        raise GlbValidationError("Upload a static glTF 2.0 GLB with embedded geometry and PNG or JPEG textures.") from exc

    if not isinstance(document, dict) or not document.get("meshes"):
        raise GlbValidationError("GLB contains no renderable meshes.")
    return document, bin_chunk


def _accessor_layout(component_type: int, acc_type: str) -> tuple[np.dtype, int]:
    dtypes = {
        5120: np.int8,
        5121: np.uint8,
        5122: np.int16,
        5123: np.uint16,
        5125: np.uint32,
        5126: np.float32,
    }
    counts = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
    if component_type not in dtypes or acc_type not in counts:
        raise GlbValidationError("Unsupported glTF accessor component or element type.")
    return dtypes[component_type], counts[acc_type]


def read_accessor_array(document: dict, bin_chunk: bytes, accessor_index: int) -> np.ndarray:
    """Decode a glTF 2.0 accessor into a NumPy array."""
    accessors = document.get("accessors", [])
    buffer_views = document.get("bufferViews", [])
    if not 0 <= accessor_index < len(accessors):
        raise GlbValidationError("GLB accessor index out of range.")
    acc = accessors[accessor_index]
    bv_index = acc.get("bufferView")
    if bv_index is None or not 0 <= bv_index < len(buffer_views):
        raise GlbValidationError("GLB accessor is missing a valid bufferView.")
    bv = buffer_views[bv_index]
    dtype, n_comp = _accessor_layout(acc["componentType"], acc["type"])
    count = int(acc["count"])
    bv_offset = int(bv.get("byteOffset", 0))
    acc_offset = int(acc.get("byteOffset", 0))
    stride = int(bv.get("byteStride", 0))
    elem_size = np.dtype(dtype).itemsize * n_comp
    start = bv_offset + acc_offset

    if stride and stride != elem_size:
        end = bv_offset + count * stride
        if end > len(bin_chunk):
            raise GlbValidationError("GLB bufferView exceeds binary chunk length.")
        rows = [
            np.frombuffer(bin_chunk, dtype=dtype, count=n_comp, offset=start + i * stride)
            for i in range(count)
        ]
        return np.vstack(rows) if rows else np.empty((0, n_comp), dtype=dtype)

    total_bytes = count * elem_size
    if start + total_bytes > len(bin_chunk):
        raise GlbValidationError("GLB accessor exceeds binary chunk length.")
    arr = np.frombuffer(bin_chunk, dtype=dtype, count=count * n_comp, offset=start)
    return arr.reshape((count, n_comp)) if n_comp > 1 else arr


def validate_and_inspect_glb(raw: bytes) -> dict:
    """Validate GLB geometry, materials, textures, and extract bounding box & mesh metrics."""
    document, bin_chunk = parse_glb(raw)

    buffers = document.get("buffers", [])
    if len(buffers) != 1 or "uri" in buffers[0] or not 0 < int(buffers[0].get("byteLength", 0)) <= len(bin_chunk):
        raise GlbValidationError("GLB must contain a single embedded binary buffer with no external URIs.")

    for image in document.get("images", []):
        if "uri" in image or image.get("mimeType") not in {"image/png", "image/jpeg"}:
            raise GlbValidationError("GLB images must be embedded PNG or JPEG textures with no external URIs.")

    if document.get("extensionsRequired") or document.get("animations") or document.get("skins"):
        raise GlbValidationError("Only static glTF 2.0 furniture meshes are supported.")

    if document.get("lights") or document.get("cameras"):
        raise GlbValidationError("Furniture GLB models cannot embed lights or cameras.")

    total_vertices = 0
    total_triangles = 0
    min_bounds = np.array([np.inf, np.inf, np.inf], dtype=np.float64)
    max_bounds = np.array([-np.inf, -np.inf, -np.inf], dtype=np.float64)

    for mesh in document.get("meshes", []):
        for prim in mesh.get("primitives", []):
            attrs = prim.get("attributes", {})
            if "POSITION" not in attrs:
                raise GlbValidationError("GLB mesh primitive is missing POSITION attributes.")
            positions = read_accessor_array(document, bin_chunk, attrs["POSITION"])
            if positions.ndim != 2 or positions.shape[1] != 3 or len(positions) == 0:
                raise GlbValidationError("GLB mesh primitive has empty POSITION vertices.")
            if not np.all(np.isfinite(positions)):
                raise GlbValidationError("GLB mesh contains non-finite vertex coordinates.")

            total_vertices += len(positions)
            min_bounds = np.minimum(min_bounds, positions.min(axis=0))
            max_bounds = np.maximum(max_bounds, positions.max(axis=0))

            mode = prim.get("mode", 4)
            if mode != 4:
                raise GlbValidationError("Only triangle-list GLB primitives are supported.")
            if "indices" in prim:
                indices = read_accessor_array(document, bin_chunk, prim["indices"])
                if len(indices) % 3 != 0 or len(indices) == 0:
                    raise GlbValidationError("GLB primitive has invalid triangle index count.")
                if int(indices.max()) >= len(positions):
                    raise GlbValidationError("GLB triangle index exceeds vertex buffer size.")
                total_triangles += len(indices) // 3
            else:
                if len(positions) % 3 != 0:
                    raise GlbValidationError("Non-indexed GLB primitive vertex count is not divisible by 3.")
                total_triangles += len(positions) // 3

    if total_vertices == 0 or total_triangles == 0:
        raise GlbValidationError("GLB contains no valid triangles.")
    if total_triangles > MAX_RECOMMENDED_TRIANGLES:
        raise GlbValidationError(f"GLB polygon count ({total_triangles:,}) exceeds the {MAX_RECOMMENDED_TRIANGLES:,} triangle limit.")

    dims = max_bounds - min_bounds
    if not np.all(np.isfinite(dims)) or np.any(dims <= 1e-4):
        raise GlbValidationError("GLB geometry has degenerate zero-thickness bounding dimensions.")

    return {
        "vertex_count": int(total_vertices),
        "triangle_count": int(total_triangles),
        "file_size": len(raw),
        "mesh_count": len(document.get("meshes", [])),
        "material_count": len(document.get("materials", [])),
        "texture_count": len(document.get("images", [])),
        "min_bounds": [float(v) for v in min_bounds],
        "max_bounds": [float(v) for v in max_bounds],
        "width": round(float(dims[0]), 4),
        "height": round(float(dims[1]), 4),
        "depth": round(float(dims[2]), 4),
    }


def serialize_glb(document: dict, bin_chunk: bytes) -> bytes:
    """Serialize a glTF 2.0 JSON document + BIN buffer into aligned GLB 2.0 bytes."""
    json_bytes = json.dumps(document, separators=(",", ":")).encode("utf-8")
    json_pad = (4 - (len(json_bytes) % 4)) % 4
    json_bytes += b" " * json_pad

    bin_pad = (4 - (len(bin_chunk) % 4)) % 4
    bin_bytes = bin_chunk + (b"\x00" * bin_pad)

    document["buffers"] = [{"byteLength": len(bin_bytes)}]
    # Re-encode if buffer byteLength changed padding/digits.
    json_bytes = json.dumps(document, separators=(",", ":")).encode("utf-8")
    json_pad = (4 - (len(json_bytes) % 4)) % 4
    json_bytes += b" " * json_pad

    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
    header = struct.pack("<4sII", b"glTF", 2, total_len)
    json_header = struct.pack("<I4s", len(json_bytes), b"JSON")
    bin_header = struct.pack("<I4s", len(bin_bytes), b"BIN\x00")
    return header + json_header + json_bytes + bin_header + bin_bytes


def export_glb_bytes(raw: bytes, output_dir: Path) -> tuple[Path, dict]:
    """Validate and save GLB bytes to output_dir, returning path and inspection metadata."""
    metrics = validate_and_inspect_glb(raw)
    output_dir.mkdir(parents=True, exist_ok=True)
    target = output_dir / f"{uuid4().hex}.glb"
    target.write_bytes(raw)
    return target, metrics
