"""Construct an editable, dimensioned six-seat dining set as a static GLB.

This is a structured approximation for studio product images. It does not
train a model or infer unseen geometry from a photograph.
"""
import math
import numpy as np

from ai_ml.glb_exporter import serialize_glb, validate_and_inspect_glb


def make_dining_set() -> bytes:
    materials = [
        {"name": "Warm beige upholstery", "pbrMetallicRoughness": {
            "baseColorFactor": [0.46, 0.36, 0.29, 1], "metallicFactor": 0, "roughnessFactor": 0.84}},
        {"name": "Charcoal frame", "pbrMetallicRoughness": {
            "baseColorFactor": [0.035, 0.029, 0.025, 1], "metallicFactor": 0.18, "roughnessFactor": 0.48}},
        {"name": "Ivory tabletop", "pbrMetallicRoughness": {
            "baseColorFactor": [0.78, 0.75, 0.69, 1], "metallicFactor": 0, "roughnessFactor": 0.32}},
        {"name": "Brass feet", "pbrMetallicRoughness": {
            "baseColorFactor": [0.63, 0.39, 0.13, 1], "metallicFactor": 0.75, "roughnessFactor": 0.3}},
    ]
    parts = [[] for _ in materials]

    def add(vertices, faces, material, rotation=None, offset=(0, 0, 0)):
        v = np.asarray(vertices, dtype=np.float64)
        if rotation is not None:
            v = v @ np.asarray(rotation).T
        v += np.asarray(offset)
        parts[material].append((v.astype(np.float32), np.asarray(faces, dtype=np.uint32)))

    def rounded_slab(width, depth, height, radius, bevel, material, rotation=None, offset=(0, 0, 0)):
        # Four circular corners and four inset rings give the slab a soft edge.
        vertices, faces = [], []
        for y, inset in ((-height/2, bevel), (-height/2+bevel, 0),
                         (height/2-bevel, 0), (height/2, bevel)):
            w, d, r = width/2-inset, depth/2-inset, max(radius-inset, 0.001)
            for cx, cz, start in ((w-r, d-r, 0), (-w+r, d-r, 90),
                                  (-w+r, -d+r, 180), (w-r, -d+r, 270)):
                for angle in np.linspace(start, start+90, 9):
                    t = math.radians(angle)
                    vertices.append((cx+r*math.cos(t), y, cz+r*math.sin(t)))
        n = 36
        for ring in range(3):
            for i in range(n):
                a, b = ring*n+i, ring*n+(i+1)%n
                faces.extend(((a, a+n, b), (b, a+n, b+n)))
        for i in range(1, n-1):
            faces.extend(((0, i, i+1), (3*n, 3*n+i+1, 3*n+i)))
        add(vertices, faces, material, rotation, offset)

    def leg(bottom, top, r0, r1, material, transform, origin):
        vertices, faces = [], []
        for point, radius in ((bottom, r0), (top, r1)):
            for i in range(12):
                a = 2*math.pi*i/12
                vertices.append((point[0]+radius*math.cos(a), point[1], point[2]+radius*math.sin(a)))
        for i in range(12):
            j = (i+1)%12
            faces.extend(((i, i+12, j), (j, i+12, j+12)))
        for i in range(1, 11):
            faces.extend(((0, i, i+1), (12, 12+i+1, 12+i)))
        add(vertices, faces, material, transform, origin)

    def yaw(a):
        c, s = math.cos(a), math.sin(a)
        return np.array(((c, 0, s), (0, 1, 0), (-s, 0, c)))

    rounded_slab(1.65, .88, .045, .055, .009, 2, offset=(0, .7475, 0))
    rounded_slab(1.48, .70, .055, .035, .006, 1, offset=(0, .700, 0))
    for x in (-.68, .68):
        for z in (-.32, .32):
            leg((x*1.05, 0, z*1.08), (x, .70, z), .019, .029, 1, None, (0, 0, 0))

    # Local +Z points toward each chair's back.
    positions = [(-.42, .69, 0), (.42, .69, 0), (-.42, -.69, math.pi),
                 (.42, -.69, math.pi), (-1.07, 0, -math.pi/2), (1.07, 0, math.pi/2)]
    tilt = math.radians(9)
    rx = np.array(((1, 0, 0), (0, math.cos(tilt), -math.sin(tilt)),
                   (0, math.sin(tilt), math.cos(tilt))))
    # Turn a horizontal rounded slab upright, then lean its top backward.
    upright = rx @ np.array(((1, 0, 0), (0, 0, -1), (0, 1, 0)))
    for x, z, angle in positions:
        rot, origin = yaw(angle), np.array((x, 0, z))
        def placed(point):
            return tuple(origin + rot @ np.asarray(point))
        rounded_slab(.46, .45, .075, .085, .022, 0, rot, placed((0, .445, 0)))
        rounded_slab(.42, .41, .035, .045, .008, 1, rot, placed((0, .393, 0)))
        rounded_slab(.45, .43, .070, .075, .018, 0, rot @ upright, placed((0, .685, .192)))
        for lx in (-.17, .17):
            for lz in (-.155, .155):
                bottom = (lx*1.23, 0, lz*1.27)
                tip = (lx*1.20, .065, lz*1.23)
                leg(bottom, tip, .013, .015, 3, rot, origin)
                leg(tip, (lx, .399, lz), .015, .022, 1, rot, origin)

    blob = bytearray()
    views, accessors, primitives = [], [], []
    def accessor(array, component, kind, target, bounds=False):
        while len(blob) % 4:
            blob.append(0)
        offset = len(blob)
        data = array.tobytes()
        blob.extend(data)
        views.append({"buffer": 0, "byteOffset": offset, "byteLength": len(data), "target": target})
        item = {"bufferView": len(views)-1, "componentType": component, "count": len(array), "type": kind}
        if bounds:
            item.update(min=array.min(axis=0).tolist(), max=array.max(axis=0).tolist())
        accessors.append(item)
        return len(accessors)-1

    for material, group in enumerate(parts):
        vertices, faces, count = [], [], 0
        for v, f in group:
            vertices.append(v)
            faces.append(f+count)
            count += len(v)
        v = np.concatenate(vertices).astype("<f4")
        f = np.concatenate(faces).astype("<u4")
        normals = np.zeros_like(v)
        cross = np.cross(v[f[:, 1]]-v[f[:, 0]], v[f[:, 2]]-v[f[:, 0]])
        for col in range(3):
            np.add.at(normals, f[:, col], cross)
        normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-12)
        pos = accessor(v, 5126, "VEC3", 34962, True)
        norm = accessor(normals.astype("<f4"), 5126, "VEC3", 34962)
        idx = accessor(f.reshape(-1), 5125, "SCALAR", 34963)
        primitives.append({"attributes": {"POSITION": pos, "NORMAL": norm}, "indices": idx, "material": material})
    document = {"asset": {"version": "2.0", "generator": "DesignSpace structured dining set"},
                "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0}],
                "meshes": [{"primitives": primitives}], "materials": materials,
                "buffers": [{"byteLength": len(blob)}], "bufferViews": views, "accessors": accessors}
    raw = serialize_glb(document, bytes(blob))
    validate_and_inspect_glb(raw)
    return raw
