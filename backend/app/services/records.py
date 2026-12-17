from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError

from app.models.entities import Activity


def public(row):
    return {column.name: getattr(row, column.name) for column in row.__table__.columns
            if column.name not in {"password_hash", "session_version", "slot"}}


def record(db, actor_id, action):
    db.add(Activity(actor_id=actor_id, action=action))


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
