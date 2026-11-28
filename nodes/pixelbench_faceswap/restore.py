"""Face restoration: GFPGAN, CodeFormer or RestoreFormer (.pth) through spandrel, GPEN (.onnx) through ONNX Runtime."""

import threading

import cv2
import numpy as np
import torch

import comfy.model_management as model_management
import comfy.utils
from spandrel import MAIN_REGISTRY, ModelLoader

try:  # CodeFormer lives in the non-commercial extra architectures. ComfyUI may have registered them already.
    from spandrel_extra_arches import EXTRA_REGISTRY

    MAIN_REGISTRY.add(*EXTRA_REGISTRY)
except Exception:
    pass

from .faces import paste_back, session, similarity_transform

# The FFHQ five-point template of a 512 px face crop, as facexlib uses it for GFPGAN and CodeFormer.
FFHQ_POINTS = np.array(
    [[192.98138, 239.94708], [318.90277, 240.1936], [256.63416, 314.01935], [201.26117, 371.41043], [313.08905, 371.15118]],
    dtype=np.float32,
)

_models = {}
_lock = threading.Lock()


def load(path):
    with _lock:
        if path not in _models:
            descriptor = ModelLoader().load_from_state_dict(comfy.utils.load_torch_file(path, safe_load=True))
            if descriptor.purpose != "FaceSR":
                raise RuntimeError("Not a face restoration model: " + path)
            _models.clear()
            _models[path] = descriptor.model.eval()
        return _models[path]


def unload():
    with _lock:
        _models.clear()


def _run_torch(path, crop, fidelity):
    model = load(path)
    device = model_management.get_torch_device()
    model.to(device)
    tensor = torch.from_numpy(crop).permute(2, 0, 1)[None].float().div(255).to(device)
    with torch.no_grad():
        # The architectures expect and return the range -1 to 1.
        tensor = tensor * 2 - 1
        if type(model).__name__ == "CodeFormer":
            output = model(tensor, weight=fidelity)[0]
        else:
            output = model(tensor)[0]
        output = ((output + 1) / 2).clamp(0, 1)
    model.to(model_management.unet_offload_device())
    return (output[0].permute(1, 2, 0).cpu().numpy() * 255).round().astype(np.uint8)


def _run_onnx(path, crop):
    """GPEN-BFR: one RGB input in the range -1 to 1, at the model's own size (512, 1024 or 2048 px)."""
    model = session(path)
    name = model.get_inputs()[0].name
    blob = ((crop.astype(np.float32) / 255.0 - 0.5) / 0.5).transpose(2, 0, 1)[None]
    output = model.run(None, {name: blob})[0][0]
    return ((output.transpose(1, 2, 0).clip(-1, 1) + 1) / 2 * 255).round().astype(np.uint8)


def crop_size(path):
    if path.lower().endswith(".onnx"):
        side = session(path).get_inputs()[0].shape[2]
        return side if isinstance(side, int) else 512
    return 512


def restore(path, image, landmarks, alpha, visibility, fidelity):
    """Restores one face of an RGB uint8 image. alpha: the swap's blend mask, so only the swapped area changes."""
    size = crop_size(path)
    matrix = similarity_transform(landmarks.astype(np.float32), FFHQ_POINTS * (size / 512))
    crop = cv2.warpAffine(image, matrix, (size, size), borderMode=cv2.BORDER_REFLECT_101)
    restored = _run_onnx(path, crop) if path.lower().endswith(".onnx") else _run_torch(path, crop, fidelity)
    # The restore crop is larger than the swap crop, so the swap mask also stays inside it.
    return paste_back(image, restored, matrix, alpha * visibility)
