from datetime import date, datetime
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, EmailStr, Field, StringConstraints, field_validator, model_validator

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=100)]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=120)]
Password = Annotated[str, StringConstraints(min_length=10, max_length=128)]
Description = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=3000)]
Category = Literal["Living room", "Bedroom", "Kitchen", "Home office"]
Style = Literal["Modern", "Scandinavian", "Minimalist", "Contemporary"]
Model = Literal["sofa", "chair", "table", "bed", "desk", "plant", "cabinet", "rolling_chair"]
MODELS = {"sofa": (2.15, .92), "chair": (.76, .78), "table": (1.1, .64),
          "bed": (1.62, 2.05), "desk": (1.35, .64), "plant": (.46, .46), "cabinet": (1.4, .48),
          "rolling_chair": (.76, .78)}
SLOTS = ("09:00", "10:00", "11:00", "14:00", "15:00", "16:00")
BOOKING_TZ = ZoneInfo("Asia/Kolkata")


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


class FurnitureInput(ImageRecord):
    title: Title
    category: Literal["Seating", "Tables", "Beds", "Storage", "Decor"]
    price: int = Field(ge=0, le=10000000)
    description: Description
    model: Model


class DesignerInput(ImageRecord):
    name: Name
    specialty: Title
    bio: Description
    active: bool = True


class PlacedFurniture(BaseModel):
    key: str = Field(pattern=r"^[a-zA-Z0-9-]{1,64}$")
    label: Title
    model: Model
    x: float = Field(ge=-4, le=4)
    z: float = Field(ge=-4, le=4)
    rotation: Literal[0, 90, 180, 270] = 0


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
            width, depth = MODELS[item.model]
            if item.rotation % 180:
                width, depth = depth, width
            if (abs(item.x) + width / 2 > self.width / 2 + .00001 or
                    abs(item.z) + depth / 2 > self.depth / 2 + .00001):
                raise ValueError(f"{item.label} extends outside the room")
            for other, other_width, other_depth in placed:
                if (abs(item.x - other.x) < (width + other_width) / 2 - .00001 and
                        abs(item.z - other.z) < (depth + other_depth) / 2 - .00001):
                    raise ValueError(f"{item.label} overlaps {other.label}")
            placed.append((item, width, depth))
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
