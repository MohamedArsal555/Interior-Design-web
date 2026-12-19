"""Backend unit, migration, OBB collision, GLB validation, and API integration tests."""

from io import BytesIO
import json
from pathlib import Path
import struct

from fastapi.testclient import TestClient
import numpy as np
from PIL import Image, ImageDraw
import pytest
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import sessionmaker

from ai_ml.background_removal import remove_background
from ai_ml.glb_exporter import GlbValidationError, serialize_glb, validate_and_inspect_glb
from ai_ml.mesh_optimizer import normalize_and_optimize_glb
from ai_ml.preprocessing import ImageValidationError, validate_and_store_original
from app.database.core import Base
from app.database.migrations import run_migrations
from app.models.entities import Furniture, Room, User
from app.schemas.inputs import RoomInput, obb_overlaps
from app.services.auth import hasher


def build_test_glb(min_xyz=(0.0, 0.5, 0.0), max_xyz=(1.0, 1.5, 1.0), embed_light=False) -> bytes:
    """Create a minimal valid glTF 2.0 binary box mesh for testing."""
    x0, y0, z0 = min_xyz
    x1, y1, z1 = max_xyz
    positions = np.array([
        [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
        [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
    ], dtype=np.float32)
    indices = np.array([
        0, 1, 2, 0, 2, 3,
        4, 6, 5, 4, 7, 6,
        0, 4, 5, 0, 5, 1,
        3, 2, 6, 3, 6, 7,
        0, 3, 7, 0, 7, 4,
        1, 5, 6, 1, 6, 2,
    ], dtype=np.uint16)
    pos_bytes = positions.tobytes()
    idx_bytes = indices.tobytes()
    bin_chunk = pos_bytes + idx_bytes
    doc = {
        "asset": {"version": "2.0"},
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0}],
        "meshes": [{
            "primitives": [{"attributes": {"POSITION": 0}, "indices": 1, "mode": 4}],
        }],
        "buffers": [{"byteLength": len(bin_chunk)}],
        "bufferViews": [
            {"buffer": 0, "byteOffset": 0, "byteLength": len(pos_bytes)},
            {"buffer": 0, "byteOffset": len(pos_bytes), "byteLength": len(idx_bytes)},
        ],
        "accessors": [
            {
                "bufferView": 0,
                "componentType": 5126,
                "count": 8,
                "type": "VEC3",
                "min": [x0, y0, z0],
                "max": [x1, y1, z1],
            },
            {"bufferView": 1, "componentType": 5123, "count": 36, "type": "SCALAR"},
        ],
    }
    if embed_light:
        doc["lights"] = [{"type": "point"}]
    return serialize_glb(doc, bin_chunk)


def make_test_furniture_png() -> bytes:
    img = Image.new("RGB", (256, 256), (242, 240, 235))
    draw = ImageDraw.Draw(img)
    # Chair seat + thin legs
    draw.rectangle([70, 110, 186, 140], fill=(130, 86, 52))
    draw.rectangle([75, 50, 181, 112], fill=(150, 102, 64))
    draw.rectangle([78, 140, 88, 220], fill=(90, 58, 34))
    draw.rectangle([168, 140, 178, 220], fill=(90, 58, 34))
    buf = BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_image_validation_and_background_removal(tmp_path):
    raw = make_test_furniture_png()
    orig_path, meta = validate_and_store_original(raw, tmp_path / "orig")
    assert orig_path.exists()
    assert meta["format"] == "PNG"

    proc_path, method = remove_background(orig_path, tmp_path / "proc")
    assert proc_path.exists()
    assert method in {"rembg", "edge_aware_matting"}
    with Image.open(proc_path) as out:
        assert out.mode == "RGBA"
        alpha = np.asarray(out.getchannel("A"))
        # Outer corners removed, center chair body retained
        assert alpha[5, 5] < 128
        assert alpha[125, 128] > 200
        # Thin leg pixel retained
        assert alpha[185, 83] > 180

    with pytest.raises(ImageValidationError):
        validate_and_store_original(b"not-an-image", tmp_path / "orig")


def test_glb_validation_and_floor_alignment():
    raw_glb = build_test_glb(min_xyz=(2.0, 0.5, -3.0), max_xyz=(3.0, 1.7, -1.5))
    metrics = validate_and_inspect_glb(raw_glb)
    assert metrics["vertex_count"] == 8
    assert metrics["triangle_count"] == 12
    assert metrics["width"] == pytest.approx(1.0, abs=1e-3)
    assert metrics["height"] == pytest.approx(1.2, abs=1e-3)
    assert metrics["depth"] == pytest.approx(1.5, abs=1e-3)

    aligned, aligned_metrics = normalize_and_optimize_glb(raw_glb)
    # Centered on X/Z, aligned to floor min.y == 0
    assert aligned_metrics["min_bounds"][1] == pytest.approx(0.0, abs=1e-4)
    assert aligned_metrics["min_bounds"][0] == pytest.approx(-0.5, abs=1e-4)
    assert aligned_metrics["max_bounds"][0] == pytest.approx(0.5, abs=1e-4)

    bad_glb = build_test_glb(embed_light=True)
    with pytest.raises(GlbValidationError):
        validate_and_inspect_glb(bad_glb)


def test_obb_rotation_collision_and_boundary():
    # Two 2.0x0.8 sofas rotated 45 deg separated along perpendicular axis (-1, 1) do not overlap
    assert not obb_overlaps((0.0, 0.0, 2.0, 0.8, 45.0), (0.7, -0.7, 2.0, 0.8, 45.0))
    # Overlapping rotated boxes
    assert obb_overlaps((0.0, 0.0, 2.0, 0.8, 30.0), (0.5, 0.3, 2.0, 0.8, 60.0))

    # Corner boundary check catches rotated protrusion
    with pytest.raises(ValueError, match="outside the room"):
        RoomInput(
            name="Test room",
            category="Living room",
            wall="#f0e7d9",
            floor="oak",
            width=4.0,
            depth=4.0,
            furniture=[{
                "key": "p1",
                "label": "Sofa",
                "model": "sofa",
                "width": 2.0,
                "depth": 1.0,
                "height": 0.8,
                "x": 1.4,
                "z": 1.4,
                "rotation": 45,
            }],
        )


def test_non_destructive_legacy_migration(tmp_path):
    db_file = tmp_path / "legacy.sqlite3"
    engine = create_engine(f"sqlite:///{db_file}", connect_args={"check_same_thread": False})
    with engine.begin() as conn:
        conn.execute(text("""
            CREATE TABLE users (id INTEGER PRIMARY KEY, name VARCHAR(100), email VARCHAR(254) UNIQUE,
                password_hash VARCHAR(255), role VARCHAR(12), session_version INTEGER, created_at DATETIME)
        """))
        conn.execute(text("""
            CREATE TABLE furniture (id INTEGER PRIMARY KEY, title VARCHAR(120) UNIQUE, category VARCHAR(40),
                price INTEGER, description TEXT, image VARCHAR(1000), model VARCHAR(24))
        """))
        conn.execute(text("""
            CREATE TABLE rooms (id INTEGER PRIMARY KEY, user_id INTEGER, name VARCHAR(100), category VARCHAR(40),
                wall VARCHAR(7), floor VARCHAR(16), width FLOAT, depth FLOAT, furniture JSON, updated_at DATETIME)
        """))
        conn.execute(text("""
            INSERT INTO users VALUES (1, 'Admin', 'admin@example.com', 'hash', 'admin', 0, '2026-01-01')
        """))
        conn.execute(text("""
            INSERT INTO furniture VALUES (1, 'Rolling Chair', 'Seating', 15000, 'Swivel chair', '/images/chair.webp', 'chair')
        """))
        conn.execute(
            text("INSERT INTO rooms VALUES (1, 1, 'Office', 'Home office', '#f0e7d9', 'oak', 5.0, 4.5, :furn, '2026-01-01')"),
            {"furn": json.dumps([{"key": "k1", "label": "Rolling Chair", "model": "chair", "x": 0, "z": 0, "rotation": 0}])},
        )

    Session = sessionmaker(bind=engine, expire_on_commit=False)
    with Session() as db:
        run_migrations(engine, db)
        cols = {c["name"] for c in inspect(engine).get_columns("furniture")}
        assert {"model_source", "width", "height", "depth", "model_asset_id"}.issubset(cols)
        migrated_item = db.get(Furniture, 1)
        assert migrated_item.model == "rolling_chair"
        assert migrated_item.width is not None
        migrated_room = db.get(Room, 1)
        assert migrated_room.furniture[0]["model"] == "rolling_chair"
        assert migrated_room.furniture[0]["width"] is not None


def test_end_to_end_api_and_catalog_deletion_safety(tmp_path, monkeypatch):
    db_file = tmp_path / "integration.sqlite3"
    engine = create_engine(f"sqlite:///{db_file}", connect_args={"check_same_thread": False})
    TestingSession = sessionmaker(bind=engine, expire_on_commit=False)
    Base.metadata.create_all(engine)

    with TestingSession() as db:
        db.add(User(name="Studio Admin", email="admin@example.com", password_hash=hasher.hash("StrongPass123!"), role="admin"))
        db.commit()

    import app.database.core as core_mod
    import app.services.asset_validation as av_mod
    import app.services.generation_service as gen_mod

    uploads = tmp_path / "uploads"
    monkeypatch.setattr(core_mod, "engine", engine)
    monkeypatch.setattr(core_mod, "Session", TestingSession)
    monkeypatch.setattr(gen_mod, "SessionFactory", TestingSession)
    monkeypatch.setattr(av_mod, "UPLOADS", uploads)
    monkeypatch.setattr(av_mod, "GENERATED_MODELS_DIR", uploads / "generated_models")
    monkeypatch.setattr(av_mod, "ORIGINAL_IMAGES_DIR", uploads / "original_images")
    monkeypatch.setattr(av_mod, "PROCESSED_IMAGES_DIR", uploads / "processed_images")
    monkeypatch.setattr(gen_mod, "ORIGINAL_IMAGES_DIR", uploads / "original_images")
    monkeypatch.setattr(gen_mod, "PROCESSED_IMAGES_DIR", uploads / "processed_images")
    monkeypatch.setattr(core_mod, "BACKEND", tmp_path)
    monkeypatch.setattr(gen_mod, "BACKEND", tmp_path)

    def override_db():
        with TestingSession() as db:
            yield db

    from app.main import app
    app.dependency_overrides[core_mod.get_db] = override_db

    try:
        with TestClient(app) as client:
            login = client.post("/api/auth/login", json={"email": "admin@example.com", "password": "StrongPass123!"})
            assert login.status_code == 200

            hw = client.get("/api/admin/ai/hardware")
            assert hw.status_code == 200
            assert "cuda_available" in hw.json()

            # Upload valid GLB
            glb = build_test_glb(min_xyz=(-0.4, 0.2, -0.4), max_xyz=(0.4, 1.0, 0.4))
            up = client.post("/api/admin/furniture-models", files={"file": ("chair.glb", glb, "model/gltf-binary")})
            assert up.status_code == 201
            asset = up.json()
            assert asset["url"].startswith("/uploads/")
            assert asset["triangle_count"] == 12

            # Create catalog item referencing GLB
            created = client.post("/api/admin/furniture", json={
                "title": "Oak Accent Chair",
                "category": "Seating",
                "price": 14500,
                "description": "Test chair with uploaded GLB",
                "image": "/images/chair.webp",
                "model": "chair",
                "model_source": "uploaded_glb",
                "width": 0.85,
                "height": 0.82,
                "depth": 0.85,
                "model_asset": {"asset_id": asset["asset_id"], "url": asset["url"], "width": 0.85, "height": 0.82, "depth": 0.85},
            })
            assert created.status_code == 201
            furn = created.json()

            # Rename item: rendered model & asset must remain unchanged!
            renamed = client.put(f"/api/admin/furniture/{furn['id']}", json={
                "title": "Renamed Lounge Seat",
                "category": "Seating",
                "price": 14500,
                "description": "Renamed chair preserves asset",
                "image": "/images/chair.webp",
                "model": furn["model"],
                "model_source": "uploaded_glb",
                "width": 0.85,
                "height": 0.82,
                "depth": 0.85,
                "model_asset": furn["model_asset"],
            })
            assert renamed.status_code == 200
            assert renamed.json()["model_asset"]["url"] == asset["url"]

            # Save room with rotated + scaled piece
            room_resp = client.post("/api/rooms", json={
                "name": "Living Studio",
                "category": "Living room",
                "wall": "#f0e7d9",
                "floor": "oak",
                "width": 5.0,
                "depth": 4.5,
                "furniture": [{
                    "key": "item-1",
                    "furniture_id": furn["id"],
                    "label": renamed.json()["title"],
                    "model": "chair",
                    "model_source": "uploaded_glb",
                    "model_asset": furn["model_asset"],
                    "width": 0.85,
                    "height": 0.82,
                    "depth": 0.85,
                    "scale": 1.1,
                    "x": 0.5,
                    "z": -0.3,
                    "rotation": 37,
                    "color": "#72806c",
                    "material": "matte",
                    "locked": True,
                }],
            })
            assert room_resp.status_code == 201
            room_id = room_resp.json()["id"]

            # Delete catalog item -> saved room still retains its snapshot & GLB reference!
            deleted = client.delete(f"/api/admin/furniture/{furn['id']}")
            assert deleted.status_code == 204

            fetched_room = client.get(f"/api/rooms/{room_id}")
            assert fetched_room.status_code == 200
            placed = fetched_room.json()["furniture"][0]
            assert placed["model_asset"]["url"] == asset["url"]
            assert placed["rotation"] == 37
            assert placed["locked"] is True

            # Trigger generation job on CPU-only host -> honest Failed status (no fake template fallback!)
            job_resp = client.post(
                "/api/admin/generation-jobs",
                files={"file": ("chair.png", make_test_furniture_png(), "image/png")},
                data={"provider": "triposr"},
            )
            assert job_resp.status_code == 202
            job_id = job_resp.json()["id"]

            import time
            status = None
            for _ in range(30):
                poll = client.get(f"/api/admin/generation-jobs/{job_id}").json()
                status = poll["status"]
                if status in {"Completed", "Failed", "Cancelled"}:
                    break
                time.sleep(0.1)
            assert status == "Failed"
            assert poll["processed_image"] is not None
            assert poll["glb_url"] is None
            assert "GPU" in (poll["error_message"] or "") or "TripoSR" in (poll["error_message"] or "")

            # Reject insecure non-localhost remote GPU worker URL cleanly
            bad_remote = client.post(
                "/api/admin/generation-jobs",
                files={"file": ("chair.png", make_test_furniture_png(), "image/png")},
                data={"provider": "triposr", "remote_url": "http://169.254.169.254/latest"},
            )
            assert bad_remote.status_code == 202
            bad_id = bad_remote.json()["id"]
            for _ in range(20):
                bad_poll = client.get(f"/api/admin/generation-jobs/{bad_id}").json()
                if bad_poll["status"] in {"Completed", "Failed", "Cancelled"}:
                    break
                time.sleep(0.1)
            assert bad_poll["status"] == "Failed"
            assert "https://" in (bad_poll["error_message"] or "") or "Metadata" in (bad_poll["error_message"] or "")

            # Health/availability endpoint reports honest CPU-only unavailable state
            st = client.get("/api/admin/ai/status?provider=triposr")
            assert st.status_code == 200
            st_data = st.json()
            assert st_data["available"] is False
            assert st_data["mode"] == "unavailable"
            assert "CUDA=False" in st_data["message"]

            # Metadata IP rejected cleanly by status endpoint
            bad_st = client.get("/api/admin/ai/status?provider=triposr&remote_url=http://169.254.169.254")
            assert bad_st.status_code == 200
            assert bad_st.json()["available"] is False
            assert bad_st.json()["remote"]["status"] == "invalid_url"

            # Verify full remote GPU worker integration flow using mocked /health & /reconstruct HTTP responses
            import httpx
            import ai_ml.inference as inf_mod

            fake_glb = build_test_glb(min_xyz=(-0.4, 0.2, -0.35), max_xyz=(0.4, 1.0, 0.35))
            def mock_handler(request: httpx.Request) -> httpx.Response:
                if request.url.path == "/health":
                    return httpx.Response(200, json={
                        "status": "ok", "cuda": True, "gpu": "Mock T4 16GB",
                        "vram_total_gb": 16.0, "vram_free_gb": 14.5, "providers": ["triposr"],
                    })
                if request.url.path == "/reconstruct":
                    return httpx.Response(
                        200,
                        content=fake_glb,
                        headers={
                            "Content-Type": "model/gltf-binary",
                            "X-Inference-Seconds": "1.25",
                            "X-Memory-MB": "3450.5",
                            "X-Model-Version": "stabilityai/TripoSR",
                            "X-Device": "Mock T4 16GB",
                        },
                    )
                return httpx.Response(404)

            orig_client = httpx.Client
            monkeypatch.setattr(inf_mod.httpx, "Client", lambda *a, **kw: orig_client(transport=httpx.MockTransport(mock_handler), **kw))

            ok_st = client.get("/api/admin/ai/status?provider=triposr&remote_url=https://worker.example.com")
            assert ok_st.status_code == 200
            assert ok_st.json()["available"] is True
            assert ok_st.json()["mode"] == "remote_gpu"

            ok_job = client.post(
                "/api/admin/generation-jobs",
                files={"file": ("chair.png", make_test_furniture_png(), "image/png")},
                data={"provider": "triposr", "remote_url": "https://worker.example.com"},
            )
            assert ok_job.status_code == 202
            ok_id = ok_job.json()["id"]
            for _ in range(30):
                ok_poll = client.get(f"/api/admin/generation-jobs/{ok_id}").json()
                if ok_poll["status"] in {"Completed", "Failed", "Cancelled"}:
                    break
                time.sleep(0.1)
            assert ok_poll["status"] == "Completed"
            assert ok_poll["glb_url"].startswith("/uploads/generated_models/")
            assert ok_poll["triangle_count"] == 12
            assert ok_poll["vertex_count"] == 8
            assert ok_poll["inference_seconds"] == pytest.approx(1.25)
            assert ok_poll["memory_mb"] == pytest.approx(3450.5)
    finally:
        app.dependency_overrides.clear()
