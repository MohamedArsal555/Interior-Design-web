from contextlib import asynccontextmanager
import mimetypes
import os
import socket
import subprocess
import sys

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import inspect

from app.database.core import BACKEND, Base, IS_SQLITE, Session, engine
from app.database.migrations import run_migrations
from app.database.seed import bootstrap_admin, seed
from app.routers import accounts, admin, catalog, furniture_generation, projects
from app.services.asset_validation import ensure_upload_dirs
from app.services.media import UPLOADS

ORIGINS = {entry.strip() for entry in
           os.getenv("WEB_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173,"
                                    "http://localhost:4173,http://127.0.0.1:4173").split(",")
           if entry.strip()}


def ensure_local_gpu_relay():
    """Start the loopback GPU relay when the paired local backend launches."""
    if os.getenv("AI_INFERENCE_URL", "").rstrip("/") != "http://127.0.0.1:8091":
        return
    script = BACKEND / "gpu_relay.py"
    if not script.is_file() or not (BACKEND / ".gpu-relay.json").is_file():
        return
    try:
        with socket.create_connection(("127.0.0.1", 8091), timeout=0.5):
            return
    except OSError:
        pass
    kwargs = {"creationflags": subprocess.CREATE_NO_WINDOW} if sys.platform == "win32" else {}
    try:
        subprocess.Popen(
            [sys.executable, str(script)], cwd=BACKEND,
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            **kwargs,
        )
    except OSError:
        # The app remains available, including local and manual worker modes.
        pass


@asynccontextmanager
async def lifespan(_app):
    ensure_local_gpu_relay()
    new_database = not inspect(engine).has_table("designs")
    ensure_upload_dirs()
    Base.metadata.create_all(engine)
    with Session() as db:
        if IS_SQLITE and new_database:
            seed(db)
        run_migrations(engine, db)
        bootstrap_admin(db)
    yield


app = FastAPI(title="DesignSpace API", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=sorted(ORIGINS), allow_credentials=True,
                   allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
                   allow_headers=["Content-Type"])


@app.middleware("http")
async def protect_cookie_requests(request: Request, call_next):
    if request.url.path.startswith("/api/") and request.method in {"POST", "PUT", "PATCH", "DELETE"}:
        origin = request.headers.get("origin")
        if origin and origin not in ORIGINS:
            return JSONResponse({"detail": "This request origin is not allowed."}, status_code=403)
    return await call_next(request)


for router in (accounts.router, catalog.router, projects.router, admin.router, furniture_generation.router):
    app.include_router(router, prefix="/api")


@app.get("/api/health")
def health():
    return {"status": "ok"}


UPLOADS.mkdir(parents=True, exist_ok=True)
mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("model/gltf-binary", ".glb")
app.mount("/uploads", StaticFiles(directory=UPLOADS), name="uploads")
