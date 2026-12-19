"""Image validation, original archival, and square foreground preprocessing."""

from io import BytesIO
from pathlib import Path
from uuid import uuid4

from PIL import Image, ImageOps, UnidentifiedImageError

MAX_IMAGE_BYTES = 8 * 1024 * 1024
MAX_PIXELS = 24_000_000
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}


class ImageValidationError(ValueError):
    """Raised when an uploaded image fails format, size, or safety checks."""


def validate_and_store_original(raw: bytes, original_dir: Path) -> tuple[Path, dict]:
    """Validate JPEG/PNG/WebP bytes, preserve orientation, and store original image."""
    if not raw or len(raw) > MAX_IMAGE_BYTES:
        raise ImageValidationError("Upload a JPEG, PNG, or WebP image of 8 MB or smaller.")

    try:
        with Image.open(BytesIO(raw), formats=list(ALLOWED_FORMATS)) as opened:
            fmt = (opened.format or "").upper()
            if fmt not in ALLOWED_FORMATS:
                raise ImageValidationError("Only JPEG, PNG, and WebP images are supported.")
            if opened.width * opened.height > MAX_PIXELS:
                raise ImageValidationError("Image pixel dimensions are too large.")
            image = ImageOps.exif_transpose(opened)
            width, height = image.size
            if width < 64 or height < 64:
                raise ImageValidationError("Image must be at least 64x64 pixels for 3D reconstruction.")
            ext = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp"}[fmt]
            original_dir.mkdir(parents=True, exist_ok=True)
            filename = f"{uuid4().hex}{ext}"
            target = original_dir / filename
            target.write_bytes(raw)
    except ImageValidationError:
        raise
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise ImageValidationError("Upload a valid JPEG, PNG, or WebP furniture photograph.") from exc

    return target, {"width": width, "height": height, "format": fmt, "bytes": len(raw)}


def prepare_for_model(rgba_image: Image.Image, target_size: int = 512, foreground_ratio: float = 0.85) -> Image.Image:
    """Crop tightly around the non-transparent foreground and center on a square RGBA canvas."""
    if rgba_image.mode != "RGBA":
        rgba_image = rgba_image.convert("RGBA")

    alpha = rgba_image.getchannel("A")
    bbox = alpha.getbbox()
    if bbox is None:
        bbox = (0, 0, rgba_image.width, rgba_image.height)

    cropped = rgba_image.crop(bbox)
    cw, ch = cropped.size
    max_dim = max(cw, ch, 1)
    scale = (target_size * foreground_ratio) / max_dim
    new_w = max(1, int(round(cw * scale)))
    new_h = max(1, int(round(ch * scale)))
    resized = cropped.resize((new_w, new_h), Image.Resampling.LANCZOS)

    canvas = Image.new("RGBA", (target_size, target_size), (0, 0, 0, 0))
    offset_x = (target_size - new_w) // 2
    offset_y = (target_size - new_h) // 2
    canvas.paste(resized, (offset_x, offset_y), resized)
    return canvas
