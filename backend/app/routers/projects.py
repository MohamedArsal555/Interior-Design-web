from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database.core import get_db
from app.models.entities import Booking, Design, Designer, Favorite, Room, User
from app.schemas.inputs import BookingInput, RoomInput
from app.services.auth import current_user
from app.services.records import commit, public, record, require

router = APIRouter(tags=["My workspace"])


def owned(db, model, item_id, user):
    item = require(db, model, item_id)
    if item.user_id != user.id:
        raise HTTPException(404, "Record not found.")
    return item


def booking_view(booking, designer):
    return {**public(booking), "designer": designer}


@router.get("/favorites")
def favorites(user: User = Depends(current_user), db: Session = Depends(get_db)):
    query = select(Design).join(Favorite).where(Favorite.user_id == user.id).order_by(Design.id)
    return [public(item) for item in db.scalars(query)]


@router.put("/favorites/{design_id}", status_code=204)
def add_favorite(design_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    require(db, Design, design_id)
    if not db.get(Favorite, (user.id, design_id)):
        db.add(Favorite(user_id=user.id, design_id=design_id))
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            if not db.get(Favorite, (user.id, design_id)):
                raise HTTPException(404, "Design no longer exists.") from None


@router.delete("/favorites/{design_id}", status_code=204)
def remove_favorite(design_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.execute(delete(Favorite).where(Favorite.user_id == user.id, Favorite.design_id == design_id))
    commit(db)


@router.get("/rooms")
def rooms(user: User = Depends(current_user), db: Session = Depends(get_db)):
    query = select(Room).where(Room.user_id == user.id).order_by(Room.updated_at.desc(), Room.id.desc())
    return [public(item) for item in db.scalars(query)]


@router.get("/rooms/{room_id}")
def room(room_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return public(owned(db, Room, room_id, user))


@router.post("/rooms", status_code=201)
def create_room(data: RoomInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
    room = Room(user_id=user.id, **data.model_dump())
    db.add(room)
    record(db, user.id, "Saved a room")
    commit(db)
    return public(room)


@router.put("/rooms/{room_id}")
def update_room(room_id: int, data: RoomInput, user: User = Depends(current_user),
                db: Session = Depends(get_db)):
    room = owned(db, Room, room_id, user)
    for key, value in data.model_dump().items():
        setattr(room, key, value)
    commit(db)
    return public(room)


@router.delete("/rooms/{room_id}", status_code=204)
def delete_room(room_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.delete(owned(db, Room, room_id, user))
    commit(db)


@router.get("/bookings")
def bookings(user: User = Depends(current_user), db: Session = Depends(get_db)):
    query = select(Booking, Designer.name).join(Designer).where(Booking.user_id == user.id)
    return [booking_view(booking, name) for booking, name in db.execute(query.order_by(Booking.day.desc()))]


@router.post("/bookings", status_code=201)
def create_booking(data: BookingInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
    designer = require(db, Designer, data.designer_id)
    if not designer.active:
        raise HTTPException(409, "This designer is unavailable.")
    booking = Booking(user_id=user.id, slot=data.time, **data.model_dump())
    db.add(booking)
    record(db, user.id, "Requested a consultation")
    commit(db, "That appointment was taken. Choose another time.")
    return booking_view(booking, designer.name)


@router.patch("/bookings/{booking_id}/cancel")
def cancel_booking(booking_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    booking = owned(db, Booking, booking_id, user)
    if booking.status == "completed":
        raise HTTPException(409, "Completed appointments cannot be cancelled.")
    if booking.status == "cancelled":
        return booking_view(booking, require(db, Designer, booking.designer_id).name)
    result = db.execute(update(Booking).where(Booking.id == booking_id, Booking.user_id == user.id,
                                               Booking.status.in_(("pending", "confirmed")))
                        .values(status="cancelled", slot=None))
    if result.rowcount != 1:
        raise HTTPException(409, "This consultation changed. Refresh before trying again.")
    record(db, user.id, "Cancelled a consultation")
    commit(db)
    return booking_view(booking, require(db, Designer, booking.designer_id).name)
