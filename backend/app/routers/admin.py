from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.database.core import get_db
from app.models.entities import Activity, Booking, Design, Designer, Furniture, Room, User
from app.schemas.inputs import BookingStatus, DesignInput, DesignerInput, FurnitureInput, UserRole
from app.services.auth import admin_user
from app.services.furniture_service import create_furniture_entry, update_furniture_entry
from app.services.media import save_furniture_model, save_image
from app.services.records import commit, public, record, require

router = APIRouter(prefix="/admin", tags=["Administration"], dependencies=[Depends(admin_user)])
CATALOGS = (("designs", Design, DesignInput), ("furniture", Furniture, FurnitureInput),
            ("designers", Designer, DesignerInput))


def catalog_routes(group, model, schema):
    @router.get(f"/{group}", name=f"list_{group}")
    def listing(db: Session = Depends(get_db)):
        return [public(item) for item in db.scalars(select(model).order_by(model.id))]

    @router.post(f"/{group}", status_code=201, name=f"create_{group}")
    def create(data: schema, admin: User = Depends(admin_user), db: Session = Depends(get_db)):
        if model is Furniture:
            return create_furniture_entry(db, admin.id, data)
        item = model(**data.model_dump())
        db.add(item)
        record(db, admin.id, f"Created {group} entry")
        commit(db)
        return public(item)

    @router.put(f"/{group}/{{item_id}}", name=f"update_{group}")
    def update(item_id: int, data: schema, admin: User = Depends(admin_user),
               db: Session = Depends(get_db)):
        if model is Furniture:
            return update_furniture_entry(db, admin.id, item_id, data)
        item = require(db, model, item_id)
        for key, value in data.model_dump().items():
            setattr(item, key, value)
        record(db, admin.id, f"Updated {group} entry")
        commit(db)
        return public(item)

    @router.delete(f"/{group}/{{item_id}}", status_code=204, name=f"delete_{group}")
    def remove(item_id: int, admin: User = Depends(admin_user), db: Session = Depends(get_db)):
        item = require(db, model, item_id)
        if model is Designer:
            if not item.active:
                return
            item.active = False
        else:
            db.delete(item)
        record(db, admin.id, f"Removed {group} entry")
        commit(db)


for catalog in CATALOGS:
    catalog_routes(*catalog)


@router.get("/overview")
def overview(db: Session = Depends(get_db)):
    counts = {model.__tablename__: db.scalar(select(func.count()).select_from(model))
              for model in (User, Room, Design, Furniture, Designer, Booking)}
    recent = [public(item) for item in db.scalars(select(Activity).order_by(Activity.id.desc()).limit(25))]
    return {"counts": counts, "activity": recent}


@router.get("/users")
def users(db: Session = Depends(get_db)):
    return [public(item) for item in db.scalars(select(User).order_by(User.id))]


@router.patch("/users/{user_id}")
def change_role(user_id: int, data: UserRole, admin: User = Depends(admin_user),
                db: Session = Depends(get_db)):
    if user_id == admin.id:
        raise HTTPException(409, "You cannot change your own role.")
    user = require(db, User, user_id)
    user.role = data.role
    record(db, admin.id, "Updated a user role")
    commit(db)
    return public(user)


@router.get("/bookings")
def all_bookings(db: Session = Depends(get_db)):
    query = (select(Booking, Designer.name, User.email).join(Designer).join(User)
             .order_by(Booking.day.desc(), Booking.time))
    return [{**public(item), "designer": name, "email": email}
            for item, name, email in db.execute(query)]


@router.patch("/bookings/{booking_id}")
def change_booking(booking_id: int, data: BookingStatus, admin: User = Depends(admin_user),
                   db: Session = Depends(get_db)):
    booking = require(db, Booking, booking_id)
    transitions = {"pending": {"confirmed", "cancelled"}, "confirmed": {"completed", "cancelled"},
                   "cancelled": set(), "completed": set()}
    if data.status != booking.status and data.status not in transitions[booking.status]:
        raise HTTPException(409, "That status is unavailable for this booking.")
    if data.status == booking.status:
        return public(booking)
    result = db.execute(update(Booking).where(Booking.id == booking_id, Booking.status == booking.status)
                        .values(status=data.status, slot=None if data.status == "cancelled" else booking.time))
    if result.rowcount != 1:
        raise HTTPException(409, "This consultation changed. Refresh before trying again.")
    record(db, admin.id, "Updated a consultation")
    commit(db)
    return public(booking)


@router.post("/images", status_code=201)
async def upload(file: UploadFile = File(...)):
    return {"image": await save_image(file)}


@router.post("/furniture-models", status_code=201)
async def upload_furniture_model(file: UploadFile = File(...)):
    return await save_furniture_model(file)
