"""Admin endpoints for AI hardware diagnostics, health checks, and image-to-3D generation jobs."""

from typing import Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from sqlalchemy.orm import Session

from ai_ml.inference import check_inference_availability, inspect_hardware
from app.database.core import get_db
from app.models.entities import GenerationJob
from app.services.auth import admin_user
from app.services.generation_service import cancel_job, create_and_queue_job, list_jobs, retry_job
from app.services.records import public

router = APIRouter(prefix="/admin", tags=["AI 3D Generation"], dependencies=[Depends(admin_user)])


@router.get("/ai/hardware")
def hardware_status():
    return inspect_hardware()


@router.get("/ai/status")
def engine_status(
    provider: Literal["triposr", "sf3d", "dining_set"] = Query("triposr"),
    remote_url: str = Query("", max_length=500),
):
    if provider == "dining_set":
        return {"available": True, "mode": "structured", "provider": provider, "message": "Six-seat dining set preset. Geometry and colors are predefined."}
    return check_inference_availability(provider=provider, remote_url=remote_url or None)


@router.get("/generation-jobs")
def generation_history(db: Session = Depends(get_db)):
    return list_jobs(db)


@router.post("/generation-jobs", status_code=202)
async def start_generation_job(
    file: UploadFile = File(...),
    provider: Literal["triposr", "sf3d", "dining_set"] = Form("triposr"),
    remote_url: str = Form(""),
    admin=Depends(admin_user),
    db: Session = Depends(get_db),
):
    raw = await file.read(8 * 1024 * 1024 + 1)
    if len(raw) > 8 * 1024 * 1024:
        raise HTTPException(413, "Images must be 8 MB or smaller.")
    return create_and_queue_job(db, admin.id, raw, provider=provider, remote_url=remote_url or None)


@router.get("/generation-jobs/{job_id}")
def get_generation_job(job_id: str, db: Session = Depends(get_db)):
    job = db.get(GenerationJob, job_id)
    if not job:
        raise HTTPException(404, "Generation job not found.")
    return public(job)


@router.post("/generation-jobs/{job_id}/cancel")
def cancel_generation_job(job_id: str, db: Session = Depends(get_db)):
    return cancel_job(db, job_id)


@router.post("/generation-jobs/{job_id}/retry")
def retry_generation_job(job_id: str, db: Session = Depends(get_db)):
    return retry_job(db, job_id)
