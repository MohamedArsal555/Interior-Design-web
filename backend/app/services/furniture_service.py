"""Furniture catalog creation, update, and asset metadata management."""

from sqlalchemy.orm import Session

from app.models.entities import Furniture
from app.schemas.inputs import MODEL_DIMENSIONS, FurnitureInput
from app.services.records import commit, public, record, require


def _populate_furniture_fields(item: Furniture, data: FurnitureInput):
    payload = data.model_dump()
    asset = payload.get("model_asset")
    if asset:
        asset_url = asset.get("url", "")
        asset_id = asset.get("asset_id") or asset_url.rsplit("/", 1)[-1].split(".")[0] or None
        asset["asset_id"] = asset_id
        payload["model_asset_id"] = payload.get("model_asset_id") or asset_id
        if not payload.get("model_source") or payload["model_source"] == "template":
            payload["model_source"] = "ai_generated" if payload.get("generation_job_id") else "uploaded_glb"
        payload["width"] = payload.get("width") or asset["width"]
        payload["height"] = payload.get("height") or asset["height"]
        payload["depth"] = payload.get("depth") or asset["depth"]
        # Keep model_asset dimensions synchronized with confirmed real-world furniture dimensions.
        asset["width"] = payload["width"]
        asset["height"] = payload["height"]
        asset["depth"] = payload["depth"]
    else:
        payload["model_source"] = "template"
        payload["model_asset_id"] = None
        w, h, d = MODEL_DIMENSIONS.get(payload["model"], (1.0, 0.8, 1.0))
        payload["width"] = payload.get("width") or w
        payload["height"] = payload.get("height") or h
        payload["depth"] = payload.get("depth") or d

    if not payload.get("original_image") and payload.get("image"):
        payload["original_image"] = payload["image"]

    for key, value in payload.items():
        setattr(item, key, value)


def create_furniture_entry(db: Session, admin_id: int, data: FurnitureInput) -> dict:
    item = Furniture()
    _populate_furniture_fields(item, data)
    db.add(item)
    record(db, admin_id, f"Created furniture entry ({item.model_source})")
    commit(db)
    return public(item)


def update_furniture_entry(db: Session, admin_id: int, item_id: int, data: FurnitureInput) -> dict:
    item = require(db, Furniture, item_id)
    _populate_furniture_fields(item, data)
    record(db, admin_id, f"Updated furniture entry ({item.model_source})")
    commit(db)
    return public(item)
