from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.core import get_db
from app.models.entities import Booking, Design, Designer, Furniture
from app.schemas.inputs import BOOKING_TZ, SLOTS, Category, Style
from app.services.records import public, require

router = APIRouter(tags=["Catalog"])


@router.get("/designs")
def designs(q: str = Query("", max_length=120), category: Category | None = None,
            style: Style | None = None, db: Session = Depends(get_db)):
    query = select(Design).order_by(Design.id)
    if q.strip():
        query = query.where(Design.title.icontains(q.strip(), autoescape=True) |
                            Design.description.icontains(q.strip(), autoescape=True))
    if category:
        query = query.where(Design.category == category)
    if style:
        query = query.where(Design.style == style)
    return [public(item) for item in db.scalars(query)]


@router.get("/furniture")
def furniture(q: str = Query("", max_length=120), category: str = Query("", max_length=40),
              max_price: int | None = Query(None, ge=0), db: Session = Depends(get_db)):
    query = select(Furniture).order_by(Furniture.id)
    if q.strip():
        query = query.where(Furniture.title.icontains(q.strip(), autoescape=True) |
                            Furniture.description.icontains(q.strip(), autoescape=True))
    if category:
        query = query.where(Furniture.category == category)
    if max_price is not None:
        query = query.where(Furniture.price <= max_price)
    return [public(item) for item in db.scalars(query)]


@router.get("/designers")
def designers(db: Session = Depends(get_db)):
    return [public(item) for item in db.scalars(select(Designer).where(Designer.active.is_(True))
                                                .order_by(Designer.id))]


@router.get("/designers/{designer_id}/availability")
def availability(designer_id: int, day: date, db: Session = Depends(get_db)):
    if not require(db, Designer, designer_id).active:
        raise HTTPException(404, "Designer is unavailable.")
    taken = set(db.scalars(select(Booking.slot).where(Booking.designer_id == designer_id,
                                                      Booking.day == day, Booking.slot.is_not(None))))
    now = datetime.now(BOOKING_TZ)
    return [slot for slot in SLOTS if slot not in taken and
            datetime.fromisoformat(f"{day}T{slot}").replace(tzinfo=BOOKING_TZ) > now]
