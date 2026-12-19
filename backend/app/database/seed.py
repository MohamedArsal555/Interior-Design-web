import os

from sqlalchemy import func, select, update

from app.models.entities import Design, Designer, Furniture, User
from app.schemas.inputs import MODEL_DIMENSIONS
from app.services.auth import hasher

DESIGNS = [
    ("The Slow Living Room", "Living room", "Scandinavian", "A soft linen sofa, light oak and warm neutrals invite you to settle in.", "living"),
    ("A Quiet Morning", "Bedroom", "Minimalist", "Warm whites, walnut and layered linen make a restful retreat.", "bedroom"),
    ("Gather Around", "Kitchen", "Contemporary", "Textured stone and timber create a kitchen designed for gathering.", "kitchen"),
    ("Room to Think", "Home office", "Modern", "A sunlit workspace pairs thoughtful shelving with natural finishes.", "office"),
]
FURNITURE = [
    ("Linen Lounge Sofa", "Seating", 42900, "Low-slung proportions, rounded arms and an oatmeal finish.", "sofa"),
    ("Oak Reading Chair", "Seating", 16900, "An oak frame and olive cushions for a quiet corner.", "chair"),
    ("Pebble Coffee Table", "Tables", 12400, "A gently rounded wood table with a solid pedestal base.", "table"),
    ("Rest Platform Bed", "Beds", 37900, "A warm oak frame with a soft upholstered headboard.", "bed"),
    ("Studio Writing Desk", "Tables", 18900, "An understated desk with room to spread out.", "desk"),
    ("Olive Planter", "Decor", 3900, "A ceramic pot and a touch of green for your layout.", "plant"),
    ("Line Sideboard", "Storage", 21900, "Simple cabinetry with a walnut finish and raised feet.", "cabinet"),
]
DESIGNERS = [
    ("Mira Anand", "Warm minimalism", "Mira creates calm, layered spaces with natural materials and thoughtful proportions."),
    ("Dev Mehta", "Small-space planning", "Dev helps make everyday rooms more flexible, functional and comfortable."),
    ("Leena Rao", "Colour and materials", "Leena develops palettes that balance distinctive colour with warm, practical finishes."),
]


def seed(db):
    # Seed only when explicitly requested for MySQL. Local SQLite seeds once.
    for title, category, style, description, image in DESIGNS:
        if not db.scalar(select(Design.id).where(Design.title == title)):
            db.add(Design(title=title, category=category, style=style, description=description,
                          image=f"/images/{image}.webp"))
    for title, category, price, description, model in FURNITURE:
        if not db.scalar(select(Furniture.id).where(Furniture.title == title)):
            w, h, d = MODEL_DIMENSIONS.get(model, (1.0, 0.8, 1.0))
            db.add(Furniture(title=title, category=category, price=price, description=description,
                             model=model, model_source="template", width=w, height=h, depth=d,
                             image=f"/images/{model}.webp", original_image=f"/images/{model}.webp"))
    for name, specialty, bio in DESIGNERS:
        if not db.scalar(select(Designer.id).where(Designer.name == name)):
            db.add(Designer(name=name, specialty=specialty, bio=bio, image=""))
    db.commit()


def bootstrap_admin(db):
    email, password = os.getenv("ADMIN_EMAIL"), os.getenv("ADMIN_PASSWORD")
    if not email and not password:
        return
    if not email or not password or not 10 <= len(password) <= 128:
        raise RuntimeError("Set ADMIN_EMAIL and an ADMIN_PASSWORD of 10 to 128 characters.")
    email = email.strip().lower()
    user = db.scalar(select(User).where(User.email == email))
    if user and user.role != "admin":
        raise RuntimeError("ADMIN_EMAIL belongs to an existing regular account. Use a dedicated admin email.")
    if not user:
        db.add(User(name="Studio Admin", email=email, password_hash=hasher.hash(password), role="admin"))
        db.commit()


def upgrade_legacy_rolling_chairs(db):
    db.execute(update(Furniture).where(
        Furniture.model == "chair",
        func.lower(func.trim(Furniture.title)) == "rolling chair",
    ).values(model="rolling_chair"))
    db.execute(update(Furniture).where(
        Furniture.model == "table",
        func.lower(func.trim(Furniture.title)) == "mini table",
    ).values(model="mini_table"))
    db.commit()


if __name__ == "__main__":
    from app.database.core import Base, Session, engine

    Base.metadata.create_all(engine)
    with Session() as session:
        seed(session)
    print("DesignSpace sample catalog is ready.")
