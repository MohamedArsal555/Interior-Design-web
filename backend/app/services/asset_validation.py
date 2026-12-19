"""GLB validation, normalization, and storage service."""

from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException, UploadFile

from ai_ml.glb_exporter import GlbValidationError, validate_and_inspect_glb
from ai_ml.mesh_optimizer import normalize_and_optimize_glb
from app.database.core import BACKEND

UPLOADS = BACKEND / "uploads"
GENERATED_MODELS_DIR = UPLOADS / "generated_models"
ORIGINAL_IMAGES_DIR = UPLOADS / "original_images"
PROCESSED_IMAGES_DIR = UPLOADS / "processed_images"


def ensure_upload_dirs():
    for folder in (UPLOADS, GENERATED_MODELS_DIR, ORIGINAL_IMAGES_DIR, PROCESSED_IMAGES_DIR):
        folder.mkdir(parents=True, exist_ok=True)


def validate_and_store_glb(raw: bytes, generated: bool = False) -> dict:
    """Validate, floor-align, optimize, and store GLB bytes returning metadata & URL."""
    ensure_upload_dirs()
    try:
        optimized, metrics = normalize_and_optimize_glb(raw)
        metrics = validate_and_inspect_glb(optimized)
    except GlbValidationError as exc:
        raise HTTPException(422, str(exc)) from None

    asset_id = uuid4().hex
    if generated:
        target = GENERATED_MODELS_DIR / f"{asset_id}.glb"
        url = f"/uploads/generated_models/{asset_id}.glb"
    else:
        target = UPLOADS / f"{asset_id}.glb"
        url = f"/uploads/{asset_id}.glb"

    target.write_bytes(optimized)
    return {
        "asset_id": asset_id,
        "url": url,
        "width": metrics["width"],
        "height": metrics["height"],
        "depth": metrics["depth"],
        "vertex_count": metrics["vertex_count"],
        "triangle_count": metrics["triangle_count"],
        "file_size": metrics["file_size"],
        "material_count": metrics["material_count"],
        "texture_count": metrics["texture_count"],
    }


async def save_validated_glb_upload(file: UploadFile) -> dict:
    raw = await file.read(15 * 1024 * 1024 + 1)
    if len(raw) > 15 * 1024 * 1024:
        raise HTTPException(413, "Furniture models must be 15 MB or smaller.")
    return validate_and_store_glb(raw, generated=False)
