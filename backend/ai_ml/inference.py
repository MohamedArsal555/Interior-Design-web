"""Pretrained Image-to-3D inference router (Remote GPU service or local TripoSR / Stable Fast 3D)."""

from dataclasses import dataclass
import gc
import importlib.util
import os
from pathlib import Path
import platform
import shutil
import time
from urllib.parse import urlsplit

import httpx
from PIL import Image

from ai_ml.preprocessing import prepare_for_model

WEIGHTS_DIR = Path(__file__).resolve().parent / "weights"
SUPPORTED_PROVIDERS = ("triposr", "sf3d")


class InferenceUnavailableError(RuntimeError):
    """Raised when neither a local GPU model runtime nor a remote GPU endpoint is available."""


@dataclass
class InferenceResult:
    glb_bytes: bytes
    model_version: str
    inference_seconds: float
    memory_mb: float
    device: str


def _safe_float(raw: str | None, default: float = 0.0) -> float:
    try:
        return float(raw) if raw is not None else default
    except (TypeError, ValueError):
        return default


def inspect_hardware() -> dict:
    """Return actual host hardware and AI runtime capabilities."""
    disk = shutil.disk_usage(Path(__file__).resolve().anchor or ".")
    info = {
        "os": platform.platform(),
        "machine": platform.machine(),
        "cpu_cores": os.cpu_count() or 0,
        "disk_free_gb": round(disk.free / (1024**3), 2),
        "ram_total_gb": None,
        "ram_avail_gb": None,
        "torch_version": None,
        "cuda_available": False,
        "gpu_name": None,
        "gpu_vram_gb": None,
        "local_tsr_installed": importlib.util.find_spec("tsr") is not None,
        "local_sf3d_installed": importlib.util.find_spec("sf3d") is not None,
        "remote_endpoint_configured": bool(os.getenv("AI_INFERENCE_URL", "").strip()),
    }
    try:
        import ctypes

        class MEMORYSTATUSEX(ctypes.Structure):
            _fields_ = [
                ("dwLength", ctypes.c_ulong),
                ("dwMemoryLoad", ctypes.c_ulong),
                ("ullTotalPhys", ctypes.c_ulonglong),
                ("ullAvailPhys", ctypes.c_ulonglong),
                ("ullTotalPageFile", ctypes.c_ulonglong),
                ("ullAvailPageFile", ctypes.c_ulonglong),
                ("ullTotalVirtual", ctypes.c_ulonglong),
                ("ullAvailVirtual", ctypes.c_ulonglong),
                ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
            ]

        if hasattr(ctypes, "windll"):
            mem = MEMORYSTATUSEX()
            mem.dwLength = ctypes.sizeof(mem)
            ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(mem))
            info["ram_total_gb"] = round(mem.ullTotalPhys / (1024**3), 2)
            info["ram_avail_gb"] = round(mem.ullAvailPhys / (1024**3), 2)
    except Exception:
        pass

    try:
        import torch  # type: ignore

        info["torch_version"] = torch.__version__
        info["cuda_available"] = bool(torch.cuda.is_available())
        if info["cuda_available"]:
            props = torch.cuda.get_device_properties(0)
            info["gpu_name"] = props.name
            info["gpu_vram_gb"] = round(props.total_memory / (1024**3), 2)
    except Exception:
        pass

    return info


def _validate_remote_url(url: str) -> str:
    cleaned = url.strip().rstrip("/")
    parts = urlsplit(cleaned)
    if parts.scheme not in {"https", "http"} or not parts.netloc:
        raise InferenceUnavailableError("Enter a valid https:// (or http://localhost) GPU worker URL.")
    host = (parts.hostname or "").lower()
    if parts.scheme == "http" and host not in {"127.0.0.1", "localhost"}:
        raise InferenceUnavailableError("Remote GPU worker URLs must use https:// (except localhost).")
    if host.startswith("169.254.") or host == "metadata.google.internal":
        raise InferenceUnavailableError("Metadata IP addresses are not permitted.")
    return cleaned


def _auth_headers() -> dict[str, str]:
    token = os.getenv("AI_INFERENCE_TOKEN", "").strip()
    return {"Authorization": f"Bearer {token}"} if token else {}


def check_remote_health(remote_url: str) -> dict:
    """Probe a remote GPU inference worker's /health endpoint."""
    try:
        endpoint = _validate_remote_url(remote_url)
    except InferenceUnavailableError as exc:
        return {"reachable": False, "status": "invalid_url", "error": str(exc)}

    try:
        with httpx.Client(timeout=httpx.Timeout(6.0, connect=4.0)) as client:
            resp = client.get(f"{endpoint}/health", headers=_auth_headers())
        if resp.status_code >= 400:
            return {
                "reachable": False,
                "status": "error",
                "endpoint": endpoint,
                "error": f"Worker returned HTTP {resp.status_code}.",
            }
        data = resp.json()
        cuda = bool(data.get("cuda"))
        return {
            "reachable": True,
            "status": "connected" if cuda else "no_cuda",
            "endpoint": endpoint,
            "cuda": cuda,
            "gpu": data.get("gpu"),
            "vram_total_gb": data.get("vram_total_gb"),
            "vram_free_gb": data.get("vram_free_gb"),
            "providers": data.get("providers", ["triposr"]),
            "loaded_models": data.get("loaded_models", []),
        }
    except httpx.HTTPError as exc:
        return {"reachable": False, "status": "unreachable", "endpoint": endpoint, "error": str(exc)}
    except ValueError:
        return {
            "reachable": False,
            "status": "error",
            "endpoint": endpoint,
            "error": "Worker /health endpoint did not return valid JSON.",
        }


def check_inference_availability(provider: str = "triposr", remote_url: str | None = None) -> dict:
    """Report real availability of local GPU or remote GPU inference before starting a job."""
    if provider not in SUPPORTED_PROVIDERS:
        return {
            "available": False,
            "mode": "unavailable",
            "provider": provider,
            "message": f"Unsupported provider: {provider}",
        }

    hw = inspect_hardware()
    configured_url = (remote_url or os.getenv("AI_INFERENCE_URL", "")).strip()

    if configured_url:
        probe = check_remote_health(configured_url)
        if probe["reachable"] and probe.get("cuda"):
            providers = probe.get("providers") or ["triposr"]
            if provider in providers:
                return {
                    "available": True,
                    "mode": "remote_gpu",
                    "provider": provider,
                    "hardware": hw,
                    "remote": probe,
                    "message": f"Connected to remote GPU worker ({probe.get('gpu') or 'CUDA GPU'}).",
                }
            return {
                "available": False,
                "mode": "unavailable",
                "provider": provider,
                "hardware": hw,
                "remote": probe,
                "message": f"Remote GPU worker does not advertise '{provider}' support.",
            }
        return {
            "available": False,
            "mode": "unavailable",
            "provider": provider,
            "hardware": hw,
            "remote": probe,
            "message": probe.get("error") or "Remote GPU worker is unreachable or has no CUDA GPU.",
        }

    # No remote URL configured — check local GPU compatibility honestly.
    local_pkg = hw["local_tsr_installed"] if provider == "triposr" else hw["local_sf3d_installed"]
    if hw["cuda_available"] and local_pkg:
        return {
            "available": True,
            "mode": "local_gpu",
            "provider": provider,
            "hardware": hw,
            "remote": {"status": "unconfigured"},
            "message": f"Local CUDA GPU ready ({hw['gpu_name']}).",
        }

    reasons = []
    if not hw["cuda_available"]:
        reasons.append("CUDA=False (no NVIDIA GPU)")
    if not local_pkg:
        pkg = "tsr" if provider == "triposr" else "sf3d"
        reasons.append(f"local '{pkg}' runtime is not installed")
    nb = "TripoSR_Furniture_Generation.ipynb" if provider == "triposr" else "StableFast3D_Furniture_Generation.ipynb"
    return {
        "available": False,
        "mode": "unavailable",
        "provider": provider,
        "hardware": hw,
        "remote": {"status": "unconfigured"},
        "message": (
            f"AI 3D engine unavailable locally ({', '.join(reasons)}; "
            f"RAM={hw['ram_total_gb']} GB, FreeDisk={hw['disk_free_gb']} GB). "
            f"Run backend/ai_ml/notebooks/{nb} on Kaggle or Google Colab GPU and paste its worker URL, "
            "or set AI_INFERENCE_URL in backend/.env."
        ),
    }


def _run_remote_gpu(
    processed_path: Path,
    provider: str,
    foreground_ratio: float,
    remote_url: str | None = None,
) -> InferenceResult:
    endpoint = _validate_remote_url(remote_url or os.getenv("AI_INFERENCE_URL", ""))
    headers = _auth_headers()

    started = time.perf_counter()
    with processed_path.open("rb") as fh:
        files = {"file": (processed_path.name, fh, "image/png")}
        data = {"provider": provider, "foreground_ratio": str(foreground_ratio)}
        try:
            with httpx.Client(timeout=httpx.Timeout(180.0, connect=15.0)) as client:
                response = client.post(f"{endpoint}/reconstruct", files=files, data=data, headers=headers)
        except httpx.HTTPError as exc:
            raise InferenceUnavailableError(
                f"Remote GPU inference server at {endpoint} could not be reached: {exc}"
            ) from exc

    if response.status_code >= 400:
        detail = response.text[:300]
        raise InferenceUnavailableError(f"Remote GPU inference failed ({response.status_code}): {detail}")

    if response.content[:4] != b"glTF":
        raise InferenceUnavailableError("Remote GPU worker did not return a valid binary GLB (glTF 2.0) payload.")

    elapsed = _safe_float(response.headers.get("X-Inference-Seconds"), time.perf_counter() - started)
    memory_mb = _safe_float(response.headers.get("X-Memory-MB"), 0.0)
    model_version = response.headers.get("X-Model-Version", f"{provider}-remote")
    device = response.headers.get("X-Device", "remote-gpu")
    return InferenceResult(
        glb_bytes=response.content,
        model_version=model_version,
        inference_seconds=round(elapsed, 3),
        memory_mb=round(memory_mb, 2),
        device=device,
    )


def _run_local_triposr(processed_path: Path, foreground_ratio: float) -> InferenceResult:
    try:
        import torch  # type: ignore
        from tsr.system import TSR  # type: ignore
    except Exception as exc:
        raise InferenceUnavailableError(
            "Local TripoSR runtime (`tsr`) is not installed in this environment."
        ) from exc

    if not torch.cuda.is_available() and os.getenv("ALLOW_CPU_3D") != "1":
        raise InferenceUnavailableError(
            "Local TripoSR requires a CUDA GPU (set AI_INFERENCE_URL to your Kaggle/Colab GPU worker or set ALLOW_CPU_3D=1 on a high-RAM host)."
        )

    device = "cuda:0" if torch.cuda.is_available() else "cpu"
    model_source = str(WEIGHTS_DIR / "TripoSR") if (WEIGHTS_DIR / "TripoSR").exists() else "stabilityai/TripoSR"
    started = time.perf_counter()
    model = None
    try:
        model = TSR.from_pretrained(model_source, config_name="config.yaml", weight_name="model.ckpt")
        model.renderer.set_chunk_size(8192)
        model.to(device)
        with Image.open(processed_path) as rgba:
            prepared = prepare_for_model(rgba, target_size=512, foreground_ratio=foreground_ratio)
            bg = Image.new("RGB", prepared.size, (127, 127, 127))
            bg.paste(prepared.convert("RGB"), mask=prepared.getchannel("A"))
        with torch.no_grad():
            codes = model([bg], device=device)
            meshes = model.extract_mesh(codes, has_vertex_color=True)
        import io

        buf = io.BytesIO()
        meshes[0].export(buf, file_type="glb")
        mem_mb = (
            torch.cuda.max_memory_allocated(device) / (1024**2)
            if torch.cuda.is_available()
            else 0.0
        )
        return InferenceResult(
            glb_bytes=buf.getvalue(),
            model_version="stabilityai/TripoSR",
            inference_seconds=round(time.perf_counter() - started, 3),
            memory_mb=round(float(mem_mb), 2),
            device=device,
        )
    finally:
        del model
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()


def run_image_to_3d(
    processed_path: Path,
    provider: str = "triposr",
    foreground_ratio: float = 0.85,
    remote_url: str | None = None,
) -> InferenceResult:
    """Execute genuine pretrained image-to-3D reconstruction or fail explicitly."""
    if provider not in SUPPORTED_PROVIDERS:
        raise ValueError(f"Unsupported model provider: {provider}")

    configured_url = (remote_url or os.getenv("AI_INFERENCE_URL", "")).strip()
    if configured_url:
        return _run_remote_gpu(processed_path, provider, foreground_ratio, remote_url=configured_url)

    if provider == "triposr":
        try:
            return _run_local_triposr(processed_path, foreground_ratio)
        except InferenceUnavailableError as exc:
            hw = inspect_hardware()
            raise InferenceUnavailableError(
                f"{exc} Host check: CUDA={hw['cuda_available']}, RAM={hw['ram_total_gb']} GB, "
                f"FreeDisk={hw['disk_free_gb']} GB. Run backend/ai_ml/notebooks/TripoSR_Furniture_Generation.ipynb "
                "on Kaggle/Colab GPU (or start ai_ml/gpu_server.py and set AI_INFERENCE_URL), or upload the generated GLB."
            ) from exc

    hw = inspect_hardware()
    raise InferenceUnavailableError(
        f"Stable Fast 3D local inference requires CUDA GPU + gated model weights. "
        f"Host check: CUDA={hw['cuda_available']}, RAM={hw['ram_total_gb']} GB, FreeDisk={hw['disk_free_gb']} GB. "
        "Run backend/ai_ml/notebooks/StableFast3D_Furniture_Generation.ipynb on Kaggle/Colab GPU or set AI_INFERENCE_URL."
    )
