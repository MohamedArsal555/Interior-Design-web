"""Stable loopback proxy for the temporary DesignSpace Colab GPU endpoint."""
import json
import re
import time
from pathlib import Path
from threading import Lock

from cryptography.fernet import Fernet, InvalidToken
from fastapi import FastAPI, HTTPException, Request, Response
import httpx
import uvicorn

CONFIG = Path(__file__).with_name(".gpu-relay.json")
config = json.loads(CONFIG.read_text(encoding="utf-8"))
REGISTRY = "https://ntfy.sh/" + config["topic"]
cipher = Fernet(config["key"].encode("ascii"))
WORKER = re.compile(r"https://[a-z0-9-]+\.trycloudflare\.com/ds-[A-Za-z0-9_-]{32}")
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
guard = Lock()
cached_url = None
cached_at = 0.0


def discover():
    """Accept only a recent encrypted announcement from the paired notebook."""
    global cached_url, cached_at
    with guard:
        try:
            response = httpx.get(REGISTRY + "/json", params={"poll": "1", "since": "latest"}, timeout=2.5)
            response.raise_for_status()
            messages = [json.loads(line) for line in response.text.splitlines() if line.strip()]
            for item in reversed(messages):
                if item.get("event") != "message":
                    continue
                try:
                    plaintext = cipher.decrypt(item["message"].encode("ascii"), ttl=900)
                    announcement = json.loads(plaintext)
                    url = announcement["url"]
                    stamp = float(announcement["issued_at"])
                    if WORKER.fullmatch(url) and -60 <= time.time() - stamp <= 900:
                        cached_url, cached_at = url, stamp
                        break
                except (InvalidToken, KeyError, ValueError, TypeError):
                    continue
        except (httpx.HTTPError, ValueError):
            pass
        if cached_url and time.time() - cached_at <= 900:
            return cached_url
    raise HTTPException(503, "Colab worker offline. Start the paired GPU notebook and run its live worker cell.")


@app.get("/health")
def health():
    endpoint = discover()
    try:
        response = httpx.get(endpoint + "/health", timeout=3.0)
        response.raise_for_status()
        result = response.json()
        if result.get("cuda") is not True:
            raise ValueError("CUDA not available")
        return result
    except (httpx.HTTPError, ValueError):
        raise HTTPException(503, "Paired Colab runtime is not reachable. Wait for its next startup announcement.") from None


@app.post("/reconstruct")
async def reconstruct(request: Request):
    endpoint = discover()
    content_type = request.headers.get("content-type", "")
    if not content_type.startswith("multipart/form-data"):
        raise HTTPException(415, "Expected multipart furniture image")
    chunks = bytearray()
    async for chunk in request.stream():
        chunks.extend(chunk)
        if len(chunks) > 9*1024*1024:
            raise HTTPException(413, "Image request exceeds 9 MB")
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(180, connect=10)) as client:
            result = await client.post(endpoint + "/reconstruct", content=bytes(chunks),
                                       headers={"content-type": content_type})
    except httpx.HTTPError:
        raise HTTPException(502, "Colab worker disconnected during generation. Recheck connection before retrying.") from None
    headers = {key: value for key, value in result.headers.items()
               if key.lower() in {"x-inference-seconds", "x-memory-mb", "x-model-version", "x-device"}}
    return Response(result.content, status_code=result.status_code,
                    media_type=result.headers.get("content-type", "application/octet-stream"),
                    headers=headers)


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8091, log_level="warning", access_log=False)
