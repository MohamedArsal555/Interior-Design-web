from contextlib import asynccontextmanager
import mimetypes
import os

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import inspect

from app.database.core import Base, IS_SQLITE, Session, engine
from app.database.seed import bootstrap_admin, seed, upgrade_legacy_rolling_chairs
from app.routers import accounts, admin, catalog, projects
from app.services.media import UPLOADS

ORIGINS = {entry.strip() for entry in
           os.getenv("WEB_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173,"
                                    "http://localhost:4173,http://127.0.0.1:4173").split(",")
           if entry.strip()}


@asynccontextmanager
async def lifespan(_app):
    new_database = not inspect(engine).has_table("designs")
    Base.metadata.create_all(engine)
    with Session() as db:
        if IS_SQLITE and new_database:
            seed(db)
        upgrade_legacy_rolling_chairs(db)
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


for router in (accounts.router, catalog.router, projects.router, admin.router):
    app.include_router(router, prefix="/api")


@app.get("/api/health")
def health():
    return {"status": "ok"}


UPLOADS.mkdir(parents=True, exist_ok=True)
mimetypes.add_type("image/webp", ".webp")
app.mount("/uploads", StaticFiles(directory=UPLOADS), name="uploads")
