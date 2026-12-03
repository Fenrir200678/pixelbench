"""Live per-model VRAM inspection helpers for Pixelbench's managed ComfyUI worker."""
import re

TAE_THRESHOLD_BYTES = 16 * 1024 * 1024


def classify_model(inner, base_model_cls=None) -> str:
    """Classify an inner ComfyUI model instance into a user-facing VRAM role."""
    if base_model_cls is not None and isinstance(inner, base_model_cls):
        return "diffusion"

    model_type = type(inner)
    class_name = model_type.__name__.rstrip("_")
    module_name = getattr(model_type, "__module__", "") or ""
    module_lower = module_name.lower()

    if (
        module_name.startswith("comfy.text_encoders.")
        or module_name in ("comfy.sd1_clip", "comfy.sd2_clip", "comfy.sdxl_clip")
        or re.search(r"TEModel|Clip|T5|Llama|Qwen.*VL|Mistral|Gemma|Bert|ByT5|UmT5", class_name, re.I)
    ):
        return "text_encoder"

    if (
        "autoencoder" in module_lower
        or ".vae" in module_lower
        or "taesd" in module_lower
        or re.search(r"Autoencod|VAE|TAESD", class_name, re.I)
    ):
        return "vae"

    if "controlnet" in module_lower or re.search(r"ControlNet|ControlLora|T2IAdapter", class_name, re.I):
        return "controlnet"

    if (
        "spandrel" in module_lower
        or "kandinsky" in module_lower
        or re.search(r"RRDB|ESRGAN|SwinIR|HAT|OmniSR|DAT|SPAN|ImageSR", class_name, re.I)
    ):
        return "upscaler"

    return "other"


def same_device(entry_device, target_device) -> bool:
    """Return True if entry_device is a non-CPU device matching target_device."""
    if entry_device is None or target_device is None:
        return False
    entry_type = getattr(entry_device, "type", None)
    target_type = getattr(target_device, "type", None)
    if not entry_type or entry_type == "cpu" or entry_type != target_type:
        return False
    entry_index = getattr(entry_device, "index", None)
    target_index = getattr(target_device, "index", None)
    if entry_index is not None and target_index is not None:
        return entry_index == target_index
    return True


def collect_models(entries, device, base_model_cls=None) -> list[dict]:
    """Collect deduplicated VRAM model entries currently loaded on the target device."""
    by_inner_id: dict[int, dict] = {}
    for entry in list(entries):
        try:
            patcher = entry.model
            if patcher is None:
                continue
            entry_device = getattr(entry, "device", None)
            if entry_device is None and hasattr(patcher, "current_loaded_device"):
                entry_device = patcher.current_loaded_device()
            if not same_device(entry_device, device):
                continue

            loaded = int(patcher.loaded_size() or 0)
            if loaded <= 0:
                continue

            size_attr = getattr(patcher, "size", 0)
            total = int(size_attr if size_attr and size_attr > 0 else (patcher.model_size() or loaded))
            total = max(total, loaded)

            inner = getattr(patcher, "model", None)
            if inner is None:
                continue

            name = type(inner).__name__.rstrip("_")
            if re.match(r"^TAE", name, re.I) and loaded < TAE_THRESHOLD_BYTES:
                continue

            inner_id = id(inner)
            existing = by_inner_id.get(inner_id)
            if existing is not None and existing["loaded"] >= loaded:
                continue

            by_inner_id[inner_id] = {
                "kind": classify_model(inner, base_model_cls),
                "name": name,
                "loaded": loaded,
                "total": total,
            }
        except Exception:
            continue

    return sorted(by_inner_id.values(), key=lambda item: (-item["loaded"], item["name"]))


async def handle_vram(_request):
    """Return primary device stats and per-model VRAM breakdown as JSON."""
    from aiohttp import web
    import comfy.model_management as mm

    try:
        from comfy.model_base import BaseModel
    except Exception:
        BaseModel = None

    device = mm.get_torch_device()
    vram_total, torch_vram_total = mm.get_total_memory(device, torch_total_too=True)
    vram_free, torch_vram_free = mm.get_free_memory(device, torch_free_too=True)
    models = [] if device.type == "cpu" else collect_models(mm.current_loaded_models, device, BaseModel)

    return web.json_response(
        {
            "device": {
                "name": mm.get_torch_device_name(device),
                "type": device.type,
                "vram_total": vram_total,
                "vram_free": vram_free,
                "torch_vram_total": torch_vram_total,
                "torch_vram_free": torch_vram_free,
            },
            "models": models,
        }
    )
