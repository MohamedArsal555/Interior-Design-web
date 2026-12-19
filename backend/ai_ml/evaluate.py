"""Genuine evaluation script for furniture image preprocessing and image-to-3D GLB reconstruction."""

import argparse
import csv
import json
from pathlib import Path
import time

from ai_ml.background_removal import remove_background
from ai_ml.glb_exporter import validate_and_inspect_glb
from ai_ml.inference import InferenceUnavailableError, inspect_hardware, run_image_to_3d
from ai_ml.mesh_optimizer import normalize_and_optimize_glb
from ai_ml.preprocessing import ImageValidationError, validate_and_store_original


def evaluate_directory(image_dir: Path, work_dir: Path, provider: str = "triposr") -> dict:
    """Run real preprocessing, matting, inference (if available), and GLB checks on a folder of images."""
    work_dir.mkdir(parents=True, exist_ok=True)
    orig_dir = work_dir / "original_images"
    proc_dir = work_dir / "processed_images"
    out_dir = work_dir / "generated_models"
    out_dir.mkdir(parents=True, exist_ok=True)

    candidates = sorted(
        p for p in image_dir.iterdir()
        if p.is_file() and p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}
    )
    results = []
    for img_path in candidates:
        entry = {
            "source_image": img_path.name,
            "provider": provider,
            "matting_method": None,
            "status": "pending",
            "inference_seconds": None,
            "memory_mb": None,
            "glb_bytes": None,
            "vertex_count": None,
            "triangle_count": None,
            "bbox_width": None,
            "bbox_height": None,
            "bbox_depth": None,
            "error": None,
        }
        try:
            stored_orig, _ = validate_and_store_original(img_path.read_bytes(), orig_dir)
            t0 = time.perf_counter()
            proc_path, method = remove_background(stored_orig, proc_dir)
            entry["matting_method"] = method
            inf = run_image_to_3d(proc_path, provider=provider)
            opt_bytes, metrics = normalize_and_optimize_glb(inf.glb_bytes)
            validate_and_inspect_glb(opt_bytes)
            glb_out = out_dir / f"{img_path.stem}_{provider}.glb"
            glb_out.write_bytes(opt_bytes)
            entry.update({
                "status": "completed",
                "inference_seconds": inf.inference_seconds,
                "memory_mb": inf.memory_mb,
                "glb_bytes": metrics["file_size"],
                "vertex_count": metrics["vertex_count"],
                "triangle_count": metrics["triangle_count"],
                "bbox_width": metrics["width"],
                "bbox_height": metrics["height"],
                "bbox_depth": metrics["depth"],
                "total_seconds": round(time.perf_counter() - t0, 3),
            })
        except (ImageValidationError, InferenceUnavailableError, ValueError) as exc:
            entry["status"] = "failed"
            entry["error"] = str(exc)
        results.append(entry)

    completed = [r for r in results if r["status"] == "completed"]
    summary = {
        "hardware": inspect_hardware(),
        "total_images": len(results),
        "completed": len(completed),
        "failed": len(results) - len(completed),
        "success_rate": round(len(completed) / len(results), 4) if results else 0.0,
        "avg_inference_seconds": round(sum(r["inference_seconds"] for r in completed) / len(completed), 3) if completed else None,
        "results": results,
    }
    (work_dir / "evaluation_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    if results:
        with (work_dir / "evaluation_summary.csv").open("w", newline="", encoding="utf-8") as fh:
            writer = csv.DictWriter(fh, fieldnames=list(results[0].keys()))
            writer.writeheader()
            writer.writerows(results)
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Evaluate image-to-3D furniture generation.")
    parser.add_argument("--images", type=Path, required=True)
    parser.add_argument("--work-dir", type=Path, default=Path("ai_ml/eval_output"))
    parser.add_argument("--provider", choices=["triposr", "sf3d"], default="triposr")
    args = parser.parse_args()
    report = evaluate_directory(args.images, args.work_dir, args.provider)
    print(json.dumps(report, indent=2))
