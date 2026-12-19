"""Non-destructive database migrations preserving existing furniture and saved rooms."""

from sqlalchemy import inspect, select, text

from app.database.core import Base
from app.models.entities import Furniture, Room
from app.schemas.inputs import MODEL_DIMENSIONS

FURNITURE_MIGRATION_COLUMNS = {
    "model_asset": "JSON",
    "model_asset_id": "VARCHAR(64)",
    "original_image": "VARCHAR(1000)",
    "processed_image": "VARCHAR(1000)",
    "model_source": "VARCHAR(24) DEFAULT 'template'",
    "model_version": "VARCHAR(64)",
    "width": "FLOAT",
    "height": "FLOAT",
    "depth": "FLOAT",
    "generation_job_id": "VARCHAR(64)",
}

LEGACY_NAME_MODELS = {
    ("chair", "rolling chair"): "rolling_chair",
    ("table", "mini table"): "mini_table",
    ("sofa", "king sofa"): "king_sofa",
}


def ensure_columns(engine):
    """Add any newly introduced columns to existing tables without dropping records."""
    inspector = inspect(engine)
    with engine.begin() as conn:
        if inspector.has_table("furniture"):
            existing = {col["name"] for col in inspector.get_columns("furniture")}
            for col_name, col_type in FURNITURE_MIGRATION_COLUMNS.items():
                if col_name not in existing:
                    conn.execute(text(f"ALTER TABLE furniture ADD COLUMN {col_name} {col_type}"))
        if inspector.has_table("generation_jobs"):
            job_cols = {col["name"] for col in inspector.get_columns("generation_jobs")}
            if "remote_url" not in job_cols:
                conn.execute(text("ALTER TABLE generation_jobs ADD COLUMN remote_url VARCHAR(500)"))


def migrate_legacy_furniture_and_rooms(db):
    """Backfill dimensions, model sources, and explicit models for legacy records."""
    changed = False
    for item in db.scalars(select(Furniture)):
        title_key = (item.title or "").strip().lower()
        legacy_target = LEGACY_NAME_MODELS.get((item.model, title_key))
        if legacy_target:
            item.model = legacy_target
            changed = True

        if item.model_asset:
            if not item.model_source or item.model_source == "template":
                item.model_source = "uploaded_glb"
                changed = True
            if not item.model_asset_id:
                asset_url = item.model_asset.get("url", "")
                item.model_asset_id = item.model_asset.get("asset_id") or asset_url.rsplit("/", 1)[-1].split(".")[0] or None
                changed = True
            for dim in ("width", "height", "depth"):
                if getattr(item, dim) is None and item.model_asset.get(dim) is not None:
                    setattr(item, dim, float(item.model_asset[dim]))
                    changed = True
        else:
            if not item.model_source:
                item.model_source = "template"
                changed = True
            w, h, d = MODEL_DIMENSIONS.get(item.model, (1.0, 0.8, 1.0))
            if item.width is None:
                item.width = w
                changed = True
            if item.height is None:
                item.height = h
                changed = True
            if item.depth is None:
                item.depth = d
                changed = True
        if not item.original_image and item.image:
            item.original_image = item.image
            changed = True

    for room in db.scalars(select(Room)):
        if not isinstance(room.furniture, list):
            continue
        updated_items = []
        room_changed = False
        for entry in room.furniture:
            if not isinstance(entry, dict):
                updated_items.append(entry)
                continue
            item = dict(entry)
            label_key = str(item.get("label") or "").strip().lower()
            legacy_target = LEGACY_NAME_MODELS.get((item.get("model"), label_key))
            if legacy_target:
                item["model"] = legacy_target
                room_changed = True
            if item.get("width") is None or item.get("depth") is None or item.get("height") is None:
                asset = item.get("model_asset")
                if isinstance(asset, dict):
                    item.setdefault("width", asset.get("width"))
                    item.setdefault("depth", asset.get("depth"))
                    item.setdefault("height", asset.get("height"))
                    item.setdefault("model_source", "uploaded_glb")
                else:
                    w, h, d = MODEL_DIMENSIONS.get(item.get("model"), (1.0, 0.8, 1.0))
                    item.setdefault("width", w)
                    item.setdefault("height", h)
                    item.setdefault("depth", d)
                    item.setdefault("model_source", "template")
                room_changed = True
            updated_items.append(item)
        if room_changed:
            room.furniture = updated_items
            changed = True

    if changed:
        db.commit()


def run_migrations(engine, db):
    """Create new tables, add missing columns non-destructively, and backfill legacy rows."""
    Base.metadata.create_all(engine)
    ensure_columns(engine)
    migrate_legacy_furniture_and_rooms(db)
