"""Serve the published site and API from one loopback-only Uvicorn process."""

from contextlib import ExitStack
import argparse
import socket
import sys

from starlette.exceptions import HTTPException
from starlette.staticfiles import StaticFiles
import uvicorn

from app.database.core import BACKEND
from app.main import app


DIST = BACKEND.parent / "frontend" / "dist"


class FrontendFiles(StaticFiles):
    async def get_response(self, path, scope):
        try:
            return await super().get_response(path, scope)
        except HTTPException as error:
            reserved = {"api", "assets", "images", "uploads"}
            first_part = path.replace("\\", "/").split("/", 1)[0]
            accept = dict(scope["headers"]).get(b"accept", b"")
            if error.status_code != 404 or first_part in reserved or b"text/html" not in accept:
                raise
        response = await super().get_response("index.html", scope)
        response.headers["Cache-Control"] = "no-cache"
        return response


# Mount last so the existing API, uploads and documentation keep priority.
app.mount("/", FrontendFiles(directory=DIST, html=True), name="frontend")


def serve(ports=(5173, 8000)):
    with ExitStack() as stack:
        listeners = []
        for port in ports:
            listener = stack.enter_context(socket.socket())
            if sys.platform == "win32":
                listener.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            else:
                listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                listener.bind(("127.0.0.1", port))
            except OSError as error:
                raise SystemExit(f"Could not open DesignSpace on port {port}. {error}") from None
            listeners.append(listener)
        print("DesignSpace: " + ", ".join(f"http://127.0.0.1:{port}/" for port in ports), flush=True)
        uvicorn.Server(uvicorn.Config(app)).run(sockets=listeners)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--site-only", action="store_true", help="Leave an existing API-only server on port 8000 in place.")
    serve((5173,) if parser.parse_args().site_only else (5173, 8000))
