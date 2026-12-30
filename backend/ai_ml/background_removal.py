"""Foreground extraction preserving thin furniture structures (legs, armrests, handles, wheels)."""

from io import BytesIO
from pathlib import Path
from uuid import uuid4

import numpy as np
from PIL import Image, ImageOps
from scipy import ndimage


def _remove_with_rembg(image: Image.Image) -> Image.Image | None:
    try:
        from rembg import remove  # type: ignore
    except Exception:
        return None
    buf = BytesIO()
    image.convert("RGBA").save(buf, format="PNG")
    try:
        out_bytes = remove(buf.getvalue())
        with Image.open(BytesIO(out_bytes)) as result:
            return result.convert("RGBA")
    except Exception:
        return None


def _edge_aware_border_segmentation(image: Image.Image) -> Image.Image:
    """Segment foreground without external downloads while preserving thin legs and rails.

    Uses border color modeling, Sobel edge energy, and morphological closing/hole-filling
    with a small-component filter calibrated to keep slender furniture supports intact.
    """
    rgba = ImageOps.exif_transpose(image).convert("RGBA")
    arr = np.asarray(rgba, dtype=np.float32)

    alpha_channel = arr[:, :, 3]
    if np.any(alpha_channel < 250) and np.mean(alpha_channel < 128) > 0.05:
        return rgba

    rgb = arr[:, :, :3]
    h, w = rgb.shape[:2]

    border = max(4, min(h, w) // 24)
    top = rgb[:border, :, :].reshape(-1, 3)
    bottom = rgb[-border:, :, :].reshape(-1, 3)
    left = rgb[:, :border, :].reshape(-1, 3)
    right = rgb[:, -border:, :].reshape(-1, 3)
    border_pixels = np.concatenate([top, bottom, left, right], axis=0)
    bg_median = np.median(border_pixels, axis=0)
    bg_mad = np.median(np.abs(border_pixels - bg_median), axis=0)
    scale = np.maximum(bg_mad * 1.4826, 8.0)

    color_dist = np.sqrt(np.sum(((rgb - bg_median) / scale) ** 2, axis=2))

    gray = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    gx = ndimage.sobel(gray, axis=1)
    gy = ndimage.sobel(gray, axis=0)
    grad = np.hypot(gx, gy)
    grad_norm = grad / (np.percentile(grad, 95) + 1e-5)

    score = color_dist + 2.2 * np.clip(grad_norm, 0.0, 2.0)
    fg_raw = score > 2.8

    bg_seed = np.zeros((h, w), dtype=bool)
    bg_seed[0, :] = ~fg_raw[0, :]
    bg_seed[-1, :] = ~fg_raw[-1, :]
    bg_seed[:, 0] = ~fg_raw[:, 0]
    bg_seed[:, -1] = ~fg_raw[:, -1]
    bg_connected = ndimage.binary_propagation(bg_seed, mask=~fg_raw)
    fg_mask = ~bg_connected

    fg_mask = ndimage.binary_closing(fg_mask, structure=np.ones((3, 3), dtype=bool))
    fg_mask = ndimage.binary_fill_holes(fg_mask)

    labeled, count = ndimage.label(fg_mask)
    if count > 0:
        sizes = ndimage.sum(fg_mask, labeled, range(1, count + 1))
        min_keep = max(32, int(0.0005 * h * w))
        keep = np.zeros(count + 1, dtype=bool)
        for idx, sz in enumerate(sizes, start=1):
            if sz >= min_keep:
                keep[idx] = True
        fg_mask = keep[labeled]

    soft_alpha = ndimage.gaussian_filter(fg_mask.astype(np.float32), sigma=0.8)
    alpha_out = np.where(
        fg_mask,
        np.clip(soft_alpha * 255.0 + 40.0, 180.0, 255.0),
        np.clip(soft_alpha * 180.0, 0.0, 120.0),
    )
    alpha_out = np.where(ndimage.binary_erosion(fg_mask, iterations=1), 255.0, alpha_out)

    out = arr.copy()
    out[:, :, 3] = np.clip(alpha_out, 0, 255)
    return Image.fromarray(out.astype(np.uint8), mode="RGBA")


def remove_background(original_path: Path, processed_dir: Path) -> tuple[Path, str]:
    """Remove image background and persist RGBA PNG to processed_images/."""
    with Image.open(original_path) as src:
        transposed = ImageOps.exif_transpose(src)
        rgba = transposed.convert("RGBA")
        alpha = np.asarray(rgba.getchannel("A"))
        rembg_result = rgba if np.mean(alpha < 128) > 0.05 else _remove_with_rembg(transposed)
        if rembg_result is not None:
            result = rembg_result
            method = "original_alpha" if rembg_result is rgba else "rembg"
        else:
            result = _edge_aware_border_segmentation(transposed)
            method = "edge_aware_matting"

    processed_dir.mkdir(parents=True, exist_ok=True)
    out_path = processed_dir / f"{uuid4().hex}.png"
    result.save(out_path, format="PNG")
    return out_path, method
