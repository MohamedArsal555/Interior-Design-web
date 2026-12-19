"""Mesh normalization, floor alignment, and optional polygon optimization for GLB furniture assets."""

import numpy as np

from ai_ml.glb_exporter import parse_glb, read_accessor_array, serialize_glb, validate_and_inspect_glb


def _optimize_with_trimesh(raw: bytes, target_triangles: int) -> bytes | None:
    try:
        import io
        import trimesh  # type: ignore
    except Exception:
        return None
    try:
        loaded = trimesh.load(io.BytesIO(raw), file_type="glb", force="scene")
        scene = loaded if isinstance(loaded, trimesh.Scene) else trimesh.Scene(loaded)
        bounds = scene.bounds
        if bounds is None:
            return None
        min_b, max_b = bounds[0], bounds[1]
        center_x = (min_b[0] + max_b[0]) / 2.0
        center_z = (min_b[2] + max_b[2]) / 2.0
        shift = np.array([-center_x, -min_b[1], -center_z])
        for geom in scene.geometry.values():
            if hasattr(geom, "apply_translation"):
                geom.apply_translation(shift)
            if target_triangles > 0 and hasattr(geom, "faces") and len(geom.faces) > target_triangles:
                try:
                    geom = geom.simplify_quadric_decimation(target_triangles)
                except Exception:
                    pass
        exported = scene.export(file_type="glb")
        return bytes(exported)
    except Exception:
        return None


def normalize_and_optimize_glb(raw: bytes, target_triangles: int = 60_000) -> tuple[bytes, dict]:
    """Validate GLB, center horizontally on X/Z, align min.y=0 to floor, and simplify if oversized."""
    metrics = validate_and_inspect_glb(raw)
    if metrics["triangle_count"] > target_triangles:
        decimated = _optimize_with_trimesh(raw, target_triangles)
        if decimated is not None:
            raw = decimated
            metrics = validate_and_inspect_glb(raw)

    # Center X/Z and align min Y = 0 directly in POSITION buffers when non-zero offset exists.
    min_b = metrics["min_bounds"]
    max_b = metrics["max_bounds"]
    cx = (min_b[0] + max_b[0]) / 2.0
    cz = (min_b[2] + max_b[2]) / 2.0
    min_y = min_b[1]

    if abs(cx) > 1e-4 or abs(cz) > 1e-4 or abs(min_y) > 1e-4:
        document, bin_chunk = parse_glb(raw)
        mutable_bin = bytearray(bin_chunk)
        shift = np.array([-cx, -min_y, -cz], dtype=np.float32)

        # Only shift non-interleaved float32 POSITION accessors safely; otherwise leave for runtime mount.
        touched_accessors = set()
        can_shift_in_place = True
        for mesh in document.get("meshes", []):
            for prim in mesh.get("primitives", []):
                acc_idx = prim.get("attributes", {}).get("POSITION")
                if acc_idx is None:
                    continue
                acc = document["accessors"][acc_idx]
                bv = document["bufferViews"][acc["bufferView"]]
                if acc.get("componentType") != 5126 or acc.get("type") != "VEC3" or bv.get("byteStride", 0) not in (0, 12):
                    can_shift_in_place = False
                    break
                touched_accessors.add(acc_idx)
            if not can_shift_in_place:
                break

        if can_shift_in_place and touched_accessors:
            for acc_idx in touched_accessors:
                acc = document["accessors"][acc_idx]
                bv = document["bufferViews"][acc["bufferView"]]
                offset = int(bv.get("byteOffset", 0)) + int(acc.get("byteOffset", 0))
                positions = read_accessor_array(document, bin_chunk, acc_idx).astype(np.float32) + shift
                raw_pos = positions.tobytes()
                mutable_bin[offset : offset + len(raw_pos)] = raw_pos
                acc["min"] = [float(v) for v in positions.min(axis=0)]
                acc["max"] = [float(v) for v in positions.max(axis=0)]
            raw = serialize_glb(document, bytes(mutable_bin))
            metrics = validate_and_inspect_glb(raw)

    return raw, metrics
