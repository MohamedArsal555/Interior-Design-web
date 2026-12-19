from io import BytesIO
import json
import os
from pathlib import Path
import struct
import time
from urllib.parse import unquote, urlsplit
from uuid import uuid4
import hashlib

import httpx
from fastapi import HTTPException, UploadFile
from PIL import Image, ImageOps, UnidentifiedImageError

from app.database.core import BACKEND
from app.services.asset_validation import UPLOADS, save_validated_glb_upload

LIMIT = 8 * 1024 * 1024


async def save_furniture_model(file: UploadFile):
    return await save_validated_glb_upload(file)


async def save_image(file: UploadFile):
    raw = await file.read(LIMIT + 1)
    if len(raw) > LIMIT:
        raise HTTPException(413, "Images must be 8 MB or smaller.")
    try:
        with Image.open(BytesIO(raw), formats=["JPEG", "PNG", "WEBP"]) as image:
            if image.width * image.height > 24_000_000:
                raise HTTPException(422, "Image dimensions are too large.")
            resized = ImageOps.exif_transpose(image).convert("RGB")
            resized.thumbnail((1800, 1800))
            buffer = BytesIO()
            resized.save(buffer, "WEBP", quality=88)
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
        raise HTTPException(422, "Upload a valid JPEG, PNG or WebP image.") from None

    name = f"{uuid4().hex}.webp"
    config = os.getenv("CLOUDINARY_URL")
    if config:
        parts = urlsplit(config)
        if parts.scheme != "cloudinary" or not parts.username or not parts.password or not parts.hostname:
            raise HTTPException(503, "Image storage is misconfigured.")
        timestamp = str(int(time.time()))
        signature = hashlib.sha256(f"timestamp={timestamp}{unquote(parts.password)}".encode()).hexdigest()
        try:
            async with httpx.AsyncClient(timeout=20) as client:
                response = await client.post(
                    f"https://api.cloudinary.com/v1_1/{parts.hostname}/image/upload",
                    data={"api_key": unquote(parts.username), "timestamp": timestamp, "signature": signature},
                    files={"file": (name, buffer.getvalue(), "image/webp")})
                response.raise_for_status()
                return response.json()["secure_url"]
        except (httpx.HTTPError, ValueError, KeyError):
            raise HTTPException(502, "Image storage is unavailable. Try again.") from None

    (UPLOADS / name).write_bytes(buffer.getvalue())
    return f"/uploads/{name}"
