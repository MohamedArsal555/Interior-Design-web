from datetime import date, datetime
import math
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, EmailStr, Field, StringConstraints, field_validator, model_validator

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=100)]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=120)]
Password = Annotated[str, StringConstraints(min_length=10, max_length=128)]
Description = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=3000)]
Category = Literal["Living room", "Bedroom", "Kitchen", "Home office"]
Style = Literal["Modern", "Scandinavian", "Minimalist", "Contemporary"]
Model = Literal["sofa", "chair", "table", "bed", "desk", "plant", "cabinet", "rolling_chair", "mini_table", "king_sofa"]
ModelSource = Literal["template", "uploaded_glb", "ai_generated"]
MaterialPreset = Literal["default", "matte", "satin", "wood", "fabric"]
MODELS = {
    "sofa": (2.15, .92),
    "chair": (.76, .78),
    "table": (1.1, .64),
    "bed": (1.62, 2.05),
    "desk": (1.35, .64),
    "plant": (.46, .46),
    "cabinet": (1.4, .48),
    "rolling_chair": (.76, .78),
    "mini_table": (.9, .9),
    "king_sofa": (2.15, .92),
}
MODEL_DIMENSIONS = {
    "sofa": (2.15, .78, .92),
    "chair": (.76, .80, .78),
    "table": (1.1, .47, .64),
    "bed": (1.62, .93, 2.05),
    "desk": (1.35, 1.05, .64),
    "plant": (.46, .86, .46),
    "cabinet": (1.4, .68, .48),
    "rolling_chair": (.76, 1.05, .78),
    "mini_table": (.9, .36, .9),
    "king_sofa": (2.15, .82, .92),
}
SLOTS = ("09:00", "10:00", "11:00", "14:00", "15:00", "16:00")
BOOKING_TZ = ZoneInfo("Asia/Kolkata")


def obb_corners(x: float, z: float, width: float, depth: float, rotation_deg: float) -> list[tuple[float, float]]:
    """Return 4 world-space XZ corners for a furniture oriented bounding box."""
    rad = math.radians(rotation_deg)
    cos_a = math.cos(rad)
    sin_a = math.sin(rad)
    hw = width / 2.0
    hd = depth / 2.0
    local = ((-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd))
    return [(x + lx * cos_a - lz * sin_a, z + lx * sin_a + lz * cos_a) for lx, lz in local]


def obb_overlaps(a: tuple[float, float, float, float, float], b: tuple[float, float, float, float, float], eps: float = 1e-4) -> bool:
    """Separating Axis Theorem (SAT) test for two 2D oriented bounding boxes."""
    corners_a = obb_corners(*a)
    corners_b = obb_corners(*b)
    axes = []
    for corners in (corners_a, corners_b):
        for idx in range(2):
            dx = corners[idx + 1][0] - corners[idx][0]
            dz = corners[idx + 1][1] - corners[idx][1]
            length = math.hypot(dx, dz)
            if length > 1e-9:
                axes.append((dx / length, dz / length))

    for ax, az in axes:
        proj_a = [px * ax + pz * az for px, pz in corners_a]
        proj_b = [px * ax + pz * az for px, pz in corners_b]
        if max(proj_a) <= min(proj_b) + eps or max(proj_b) <= min(proj_a) + eps:
            return False
    return True


class ImageRecord(BaseModel):
    image: str = Field(default="", max_length=1000)

    @field_validator("image")
    @classmethod
    def safe_image(cls, value):
        if value and not (value.startswith(("https://", "/images/", "/uploads/")) and
                          all(char not in value for char in ("\\", "\n", "\r"))):
            raise ValueError("Use an HTTPS image URL or a local image path")
        return value


class Credentials(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class Registration(Credentials):
    name: Name
    role: Literal["user", "admin"] = "user"
    password: Password


class Profile(BaseModel):
    name: Name


class PasswordChange(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: Password


class DesignInput(ImageRecord):
    title: Title
    category: Category
    style: Style
    description: Description


class FurnitureAsset(BaseModel):
    asset_id: str | None = Field(default=None, max_length=64)
    url: str = Field(pattern=r"^/uploads/(?:generated_models/)?[a-f0-9]{32}\.glb$")
    width: float = Field(ge=.05, le=8)
    depth: float = Field(ge=.05, le=8)
    height: float = Field(ge=.05, le=2.38)


class FurnitureInput(ImageRecord):
    title: Title
    category: Literal["Seating", "Tables", "Beds", "Storage", "Decor"]
    price: int = Field(ge=0, le=10000000)
    description: Description
    model: Model = "chair"
    model_asset: FurnitureAsset | None = None
    model_asset_id: str | None = Field(default=None, max_length=64)
    original_image: str | None = Field(default=None, max_length=1000)
    processed_image: str | None = Field(default=None, max_length=1000)
    model_source: ModelSource | None = None
    model_version: str | None = Field(default=None, max_length=64)
    width: float | None = Field(default=None, ge=.05, le=8)
    height: float | None = Field(default=None, ge=.05, le=2.38)
    depth: float | None = Field(default=None, ge=.05, le=8)
    generation_job_id: str | None = Field(default=None, max_length=64)

    @field_validator("original_image", "processed_image")
    @classmethod
    def safe_local_upload(cls, value):
        if value and not (value.startswith(("/images/", "/uploads/", "https://")) and
                          all(char not in value for char in ("\\", "\n", "\r"))):
            raise ValueError("Invalid stored image path")
        return value


class DesignerInput(ImageRecord):
    name: Name
    specialty: Title
    bio: Description
    active: bool = True


class PlacedFurniture(BaseModel):
    key: str = Field(pattern=r"^[a-zA-Z0-9-]{1,64}$")
    furniture_id: int | None = Field(default=None, gt=0)
    label: Title
    model: Model = "chair"
    model_source: ModelSource = "template"
    model_asset: FurnitureAsset | None = None
    width: float | None = Field(default=None, ge=.05, le=8)
    depth: float | None = Field(default=None, ge=.05, le=8)
    height: float | None = Field(default=None, ge=.05, le=2.38)
    scale: float = Field(default=1.0, ge=.25, le=4.0)
    x: float = Field(ge=-4, le=4)
    z: float = Field(ge=-4, le=4)
    rotation: float = Field(default=0.0, ge=0, lt=360)
    color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    material: MaterialPreset = "default"
    locked: bool = False


class RoomInput(BaseModel):
    name: Name
    category: Category
    wall: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    floor: Literal["oak", "walnut", "stone", "terrazzo"]
    width: float = Field(ge=3, le=8)
    depth: float = Field(ge=3, le=8)
    furniture: list[PlacedFurniture] = Field(max_length=24)

    @model_validator(mode="after")
    def valid_placement(self):
        keys = {item.key for item in self.furniture}
        if len(keys) != len(self.furniture):
            raise ValueError("Each furniture piece needs a unique identifier")
        placed = []
        for item in self.furniture:
            base_w, base_d = (
                (item.width, item.depth)
                if item.width is not None and item.depth is not None
                else (item.model_asset.width, item.model_asset.depth)
                if item.model_asset
                else MODELS[item.model]
            )
            eff_w = min(8.0, base_w * item.scale)
            eff_d = min(8.0, base_d * item.scale)
            corners = obb_corners(item.x, item.z, eff_w, eff_d, item.rotation)
            for cx, cz in corners:
                if abs(cx) > self.width / 2 + 1e-4 or abs(cz) > self.depth / 2 + 1e-4:
                    raise ValueError(f"{item.label} extends outside the room")

            box = (item.x, item.z, eff_w, eff_d, item.rotation)
            for other_label, other_box in placed:
                if obb_overlaps(box, other_box):
                    raise ValueError(f"{item.label} overlaps {other_label}")
            placed.append((item.label, box))
        return self


class BookingInput(BaseModel):
    designer_id: int = Field(gt=0)
    day: date
    time: Literal["09:00", "10:00", "11:00", "14:00", "15:00", "16:00"]
    message: str = Field(default="", max_length=1200)

    @model_validator(mode="after")
    def future_appointment(self):
        requested = datetime.fromisoformat(f"{self.day}T{self.time}").replace(tzinfo=BOOKING_TZ)
        if requested <= datetime.now(BOOKING_TZ):
            raise ValueError("Choose a future consultation time")
        return self


class BookingStatus(BaseModel):
    status: Literal["pending", "confirmed", "cancelled", "completed"]


class UserRole(BaseModel):
    role: Literal["user", "admin"]
