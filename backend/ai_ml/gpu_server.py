"""Standalone GPU inference microservice for Kaggle, Google Colab, or dedicated GPU servers.

Run on a CUDA GPU machine after installing TripoSR / Stable Fast 3D dependencies:
    uvicorn ai_ml.gpu_server:app --host 0.0.0.0 --port 8090
Then expose via tunnel or private network and set AI_INFERENCE_URL in DesignSpace backend/.env.
"""

import gc
import io
import os
import tempfile
import time
from pathlib import Path

from fastapi import FastAPI, File, Form, Header, HTTPException, Response, UploadFile
from PIL import Image

from ai_ml.mesh_optimizer import normalize_and_optimize_glb
from ai_ml.preprocessing import prepare_for_model

app = FastAPI(title="DesignSpace GPU Inference Worker")
_MODELS: dict[str, object] = {}


def _check_auth(authorization: str | None):
    expected = os.getenv("AI_INFERENCE_TOKEN", "").strip()
    if expected and authorization != f"Bearer {expected}":
        raise HTTPException(401, "Invalid inference token.")


def _get_triposr(device: str):
    if "triposr" not in _MODELS:
        from tsr.system import TSR  # type: ignore

        model = TSR.from_pretrained("stabilityai/TripoSR", config_name="config.yaml", weight_name="model.ckpt")
        model.renderer.set_chunk_size(8192)
        model.to(device)
        _MODELS["triposr"] = model
    return _MODELS["triposr"]


def _get_sf3d(device: str):
    if "sf3d" not in _MODELS:
        from sf3d.system import SF3D  # type: ignore

        model = SF3D.from_pretrained("stabilityai/stable-fast-3d", config_name="config.yaml", weight_name="model.safetensors")
        model.to(device)
        model.eval()
        _MODELS["sf3d"] = model
    return _MODELS["sf3d"]


@app.get("/health")
def health():
    import torch  # type: ignore

    cuda = bool(torch.cuda.is_available())
    gpu_name = torch.cuda.get_device_name(0) if cuda else None
    vram_total = None
    vram_free = None
    if cuda:
        free_b, total_b = torch.cuda.mem_get_info(0)
        vram_free = round(free_b / (1024**3), 2)
        vram_total = round(total_b / (1024**3), 2)
    return {
        "status": "ok",
        "cuda": cuda,
        "gpu": gpu_name,
        "vram_total_gb": vram_total,
        "vram_free_gb": vram_free,
        "providers": ["triposr", "sf3d"],
        "loaded_models": list(_MODELS.keys()),
    }


@app.post("/reconstruct")
async def reconstruct(
    file: UploadFile = File(...),
    provider: str = Form("triposr"),
    foreground_ratio: float = Form(0.85),
    authorization: str | None = Header(default=None),
):
    _check_auth(authorization)
    import torch  # type: ignore

    if not torch.cuda.is_available():
        raise HTTPException(503, "GPU inference worker requires CUDA.")
    if provider not in {"triposr", "sf3d"}:
        raise HTTPException(400, f"Unsupported provider on this worker: {provider}")

    raw = await file.read()
    with tempfile.NamedTemporaryFile(suffix=".png", delete=True) as tmp:
        Path(tmp.name).write_bytes(raw)
        with Image.open(tmp.name) as rgba:
            prepared = prepare_for_model(rgba, target_size=512, foreground_ratio=foreground_ratio)
            bg = Image.new("RGB", prepared.size, (127, 127, 127))
            bg.paste(prepared.convert("RGB"), mask=prepared.getchannel("A"))

    device = "cuda:0"
    torch.cuda.reset_peak_memory_stats(device)
    started = time.perf_counter()
    try:
        buf = io.BytesIO()
        if provider == "triposr":
            model = _get_triposr(device)
            with torch.no_grad():
                codes = model([bg], device=device)
                meshes = model.extract_mesh(codes, has_vertex_color=True)
            meshes[0].export(buf, file_type="glb")
            model_version = "stabilityai/TripoSR"
        else:
            model = _get_sf3d(device)
            with torch.no_grad():
                mesh, _ = model.run_image(prepared, bake_resolution=1024, remesh="none")
            mesh.export(buf, file_type="glb")
            model_version = "stabilityai/stable-fast-3d"
        raw_glb = buf.getvalue()
        if raw_glb[:4] != b"glTF":
            raise HTTPException(500, "Model export did not produce a valid binary glTF (GLB).")
        glb_bytes, _metrics = normalize_and_optimize_glb(raw_glb)
        elapsed = time.perf_counter() - started
        mem_mb = torch.cuda.max_memory_allocated(device) / (1024**2)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(500, f"GPU reconstruction error: {exc}") from exc
    finally:
        gc.collect()
        torch.cuda.empty_cache()

    return Response(
        content=glb_bytes,
        media_type="model/gltf-binary",
        headers={
            "X-Inference-Seconds": f"{elapsed:.3f}",
            "X-Memory-MB": f"{mem_mb:.2f}",
            "X-Model-Version": model_version,
            "X-Device": torch.cuda.get_device_name(0),
        },
    )
