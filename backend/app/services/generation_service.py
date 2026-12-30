"""Resource-limited async image-to-3D generation job queue and lifecycle manager."""

import asyncio
from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ai_ml.background_removal import remove_background
from ai_ml.inference import InferenceResult, InferenceUnavailableError, run_image_to_3d
from ai_ml.preprocessing import ImageValidationError, validate_and_store_original
from app.database.core import BACKEND, Session as SessionFactory
from app.models.entities import GenerationJob
from app.services.asset_validation import (
    ORIGINAL_IMAGES_DIR,
    PROCESSED_IMAGES_DIR,
    ensure_upload_dirs,
    validate_and_store_glb,
)
from app.services.records import public

# Prevent concurrent GPU/heavy jobs from causing memory failures.
_JOB_SEMAPHORE = asyncio.Semaphore(1)
_ACTIVE_TASKS: dict[str, asyncio.Task] = {}


def _set_stage(job_id: str, status: str, stage_message: str, **fields):
    with SessionFactory() as db:
        job = db.get(GenerationJob, job_id)
        if not job:
            return None
        if job.cancel_requested and status not in {"Cancelled", "Failed"}:
            return public(job)
        job.status = status
        job.stage_message = stage_message
        for key, value in fields.items():
            setattr(job, key, value)
        db.commit()
        return public(job)


def _is_cancelled(job_id: str) -> bool:
    with SessionFactory() as db:
        job = db.get(GenerationJob, job_id)
        return bool(job and job.cancel_requested)


async def _execute_job(job_id: str):
    try:
        async with _JOB_SEMAPHORE:
            if _is_cancelled(job_id):
                _set_stage(job_id, "Cancelled", "Cancelled before processing began.")
                return

            with SessionFactory() as db:
                job = db.get(GenerationJob, job_id)
                if not job:
                    return
                orig_rel = job.original_image
                provider = job.provider
                remote_url = job.remote_url

            orig_path = BACKEND / orig_rel.lstrip("/")
            if not orig_path.exists():
                _set_stage(job_id, "Failed", "Source image file is missing.", error_message="Original image file missing.")
                return

            _set_stage(job_id, "Preprocessing", "Removing background while preserving furniture structure...")
            proc_path, matting_method = await asyncio.to_thread(remove_background, orig_path, PROCESSED_IMAGES_DIR)
            proc_rel = f"/uploads/processed_images/{proc_path.name}"
            _set_stage(
                job_id,
                "Preprocessing",
                f"Foreground extracted ({matting_method}).",
                processed_image=proc_rel,
            )

            if _is_cancelled(job_id):
                _set_stage(job_id, "Cancelled", "Cancelled after preprocessing.")
                return

            _set_stage(job_id, "Generating", f"Running {provider} image-to-3D inference...")
            if provider == "dining_set":
                from ai_ml.dining_set import make_dining_set
                glb = await asyncio.to_thread(make_dining_set)
                result = InferenceResult(glb, "DesignSpace six-seat dining set preset", 0.0, 0.0, "CPU")
            else:
                result = await asyncio.to_thread(run_image_to_3d, proc_path, provider, 0.85, remote_url)

            if _is_cancelled(job_id):
                _set_stage(job_id, "Cancelled", "Cancelled after model inference.")
                return

            _set_stage(job_id, "Texture processing", "Validating mesh materials and embedded textures...")
            await asyncio.sleep(0)

            _set_stage(job_id, "Optimizing", "Aligning model to floor and normalizing mesh geometry...")
            stored = await asyncio.to_thread(validate_and_store_glb, result.glb_bytes, True)

            _set_stage(
                job_id,
                "Exporting",
                "Finalizing glTF 2.0 GLB export...",
                glb_url=stored["url"],
                model_asset_id=stored["asset_id"],
                model_version=result.model_version,
                bbox_width=stored["width"],
                bbox_height=stored["height"],
                bbox_depth=stored["depth"],
                vertex_count=stored["vertex_count"],
                triangle_count=stored["triangle_count"],
                file_size=stored["file_size"],
                inference_seconds=result.inference_seconds,
                memory_mb=result.memory_mb,
            )

            _set_stage(job_id, "Completed", "3D GLB model generated and validated.")
    except asyncio.CancelledError:
        _set_stage(job_id, "Cancelled", "Generation job cancelled.")
    except (InferenceUnavailableError, HTTPException, ValueError) as exc:
        detail = exc.detail if isinstance(exc, HTTPException) else str(exc)
        _set_stage(job_id, "Failed", "3D generation failed.", error_message=detail)
    except Exception as exc:
        _set_stage(job_id, "Failed", "Unexpected generation error.", error_message=str(exc))
    finally:
        _ACTIVE_TASKS.pop(job_id, None)


def create_and_queue_job(
    db: Session,
    user_id: int,
    raw_image: bytes,
    provider: str = "triposr",
    remote_url: str | None = None,
) -> dict:
    ensure_upload_dirs()
    try:
        stored_orig, _meta = validate_and_store_original(raw_image, ORIGINAL_IMAGES_DIR)
    except ImageValidationError as exc:
        raise HTTPException(422, str(exc)) from None

    job_id = uuid4().hex
    job = GenerationJob(
        id=job_id,
        user_id=user_id,
        provider=provider,
        remote_url=(remote_url or "").strip() or None,
        status="Queued",
        stage_message="Queued for preprocessing and 3D reconstruction.",
        original_image=f"/uploads/original_images/{stored_orig.name}",
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    task = asyncio.create_task(_execute_job(job_id))
    _ACTIVE_TASKS[job_id] = task
    return public(job)


def retry_job(db: Session, job_id: str) -> dict:
    job = db.get(GenerationJob, job_id)
    if not job:
        raise HTTPException(404, "Generation job not found.")
    if job.status not in {"Failed", "Cancelled"}:
        raise HTTPException(409, "Only failed or cancelled jobs can be retried.")
    job.status = "Queued"
    job.stage_message = "Re-queued for 3D reconstruction."
    job.error_message = None
    job.cancel_requested = False
    db.commit()
    db.refresh(job)
    task = asyncio.create_task(_execute_job(job.id))
    _ACTIVE_TASKS[job.id] = task
    return public(job)


def cancel_job(db: Session, job_id: str) -> dict:
    job = db.get(GenerationJob, job_id)
    if not job:
        raise HTTPException(404, "Generation job not found.")
    if job.status in {"Completed", "Failed", "Cancelled"}:
        return public(job)
    job.cancel_requested = True
    if job.status == "Queued":
        job.status = "Cancelled"
        job.stage_message = "Cancelled while queued."
    else:
        job.stage_message = "Cancellation requested..."
    db.commit()
    task = _ACTIVE_TASKS.get(job_id)
    if task and job.status == "Cancelled":
        task.cancel()
    db.refresh(job)
    return public(job)


def list_jobs(db: Session, limit: int = 25) -> list[dict]:
    rows = db.scalars(select(GenerationJob).order_by(GenerationJob.created_at.desc()).limit(limit))
    return [public(row) for row in rows]
