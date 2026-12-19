from datetime import date, datetime, timezone

from sqlalchemy import JSON, Date, DateTime, Float, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database.core import Base


def now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    email: Mapped[str] = mapped_column(String(254), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(12), default="user")
    session_version: Mapped[int] = mapped_column(default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class Design(Base):
    __tablename__ = "designs"
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(120), unique=True)
    category: Mapped[str] = mapped_column(String(40))
    style: Mapped[str] = mapped_column(String(40))
    description: Mapped[str] = mapped_column(Text)
    image: Mapped[str] = mapped_column(String(1000))


class Furniture(Base):
    __tablename__ = "furniture"
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(120), unique=True)
    category: Mapped[str] = mapped_column(String(40))
    price: Mapped[int]
    description: Mapped[str] = mapped_column(Text)
    image: Mapped[str] = mapped_column(String(1000))
    model: Mapped[str] = mapped_column(String(24))
    model_asset: Mapped[dict | None] = mapped_column(JSON(none_as_null=True), nullable=True)
    model_asset_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    original_image: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    processed_image: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    model_source: Mapped[str] = mapped_column(String(24), default="template")
    model_version: Mapped[str | None] = mapped_column(String(64), nullable=True)
    width: Mapped[float | None] = mapped_column(Float, nullable=True)
    height: Mapped[float | None] = mapped_column(Float, nullable=True)
    depth: Mapped[float | None] = mapped_column(Float, nullable=True)
    generation_job_id: Mapped[str | None] = mapped_column(String(64), nullable=True)


class GenerationJob(Base):
    __tablename__ = "generation_jobs"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    furniture_id: Mapped[int | None] = mapped_column(ForeignKey("furniture.id", ondelete="SET NULL"), nullable=True)
    provider: Mapped[str] = mapped_column(String(24), default="triposr")
    remote_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    status: Mapped[str] = mapped_column(String(24), default="Queued")
    stage_message: Mapped[str] = mapped_column(String(300), default="Queued for processing.")
    original_image: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    processed_image: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    glb_url: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    model_asset_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    model_version: Mapped[str | None] = mapped_column(String(64), nullable=True)
    bbox_width: Mapped[float | None] = mapped_column(Float, nullable=True)
    bbox_height: Mapped[float | None] = mapped_column(Float, nullable=True)
    bbox_depth: Mapped[float | None] = mapped_column(Float, nullable=True)
    triangle_count: Mapped[int | None] = mapped_column(nullable=True)
    vertex_count: Mapped[int | None] = mapped_column(nullable=True)
    file_size: Mapped[int | None] = mapped_column(nullable=True)
    inference_seconds: Mapped[float | None] = mapped_column(Float, nullable=True)
    memory_mb: Mapped[float | None] = mapped_column(Float, nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    cancel_requested: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=now, onupdate=now)


class Designer(Base):
    __tablename__ = "designers"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100), unique=True)
    specialty: Mapped[str] = mapped_column(String(120))
    bio: Mapped[str] = mapped_column(Text)
    image: Mapped[str] = mapped_column(String(1000))
    active: Mapped[bool] = mapped_column(default=True)


class Room(Base):
    __tablename__ = "rooms"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    category: Mapped[str] = mapped_column(String(40))
    wall: Mapped[str] = mapped_column(String(7))
    floor: Mapped[str] = mapped_column(String(16))
    width: Mapped[float]
    depth: Mapped[float]
    furniture: Mapped[list] = mapped_column(JSON)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=now, onupdate=now)


class Favorite(Base):
    __tablename__ = "favorites"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    design_id: Mapped[int] = mapped_column(ForeignKey("designs.id", ondelete="CASCADE"), primary_key=True)


class Booking(Base):
    __tablename__ = "bookings"
    __table_args__ = (UniqueConstraint("designer_id", "day", "slot", name="uq_designer_day_slot"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    designer_id: Mapped[int] = mapped_column(ForeignKey("designers.id"))
    day: Mapped[date] = mapped_column(Date)
    time: Mapped[str] = mapped_column(String(5))
    slot: Mapped[str | None] = mapped_column(String(5), nullable=True)
    message: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(16), default="pending")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class Activity(Base):
    __tablename__ = "activity"
    id: Mapped[int] = mapped_column(primary_key=True)
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    action: Mapped[str] = mapped_column(String(120))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)
