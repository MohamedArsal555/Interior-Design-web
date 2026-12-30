from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError

from app.models.entities import Activity


def _activity_label(action: str) -> str:
    # Keep internal model source identifiers out of the activity feed.
    return action.replace(" (ai_generated)", "").replace("(ai_generated)", "").strip()


def public(row):
    data = {column.name: getattr(row, column.name) for column in row.__table__.columns
            if column.name not in {"password_hash", "session_version", "slot"}}
    if isinstance(row, Activity):
        data["action"] = _activity_label(data["action"])
    return data


def record(db, actor_id, action):
    db.add(Activity(actor_id=actor_id, action=_activity_label(action)))


def commit(db, conflict="This record conflicts with an existing record."):
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, conflict) from None


def require(db, model, item_id):
    item = db.get(model, item_id)
    if item is None:
        raise HTTPException(404, "Record not found.")
    return item
