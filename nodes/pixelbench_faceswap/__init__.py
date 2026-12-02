"""Pixelbench face swap: a slim ComfyUI node on ONNX Runtime, without the insightface package."""

import os
import re

import comfy.model_management as model_management
import folder_paths
import numpy as np
import torch

from . import faces as engine
from . import restore as restorer


def _hook_unload():
    """Releases cached ONNX Runtime and face-restore models when ComfyUI unloads all models (e.g. via /free)."""
    unload_all = getattr(model_management, "unload_all_models", None)
    if unload_all is None or getattr(unload_all, "_pixelbench_faceswap_hooked", False):
        return

    def wrapped_unload(*args, **kwargs):
        engine.unload()
        restorer.unload()
        return unload_all(*args, **kwargs)

    wrapped_unload._pixelbench_faceswap_hooked = True
    model_management.unload_all_models = wrapped_unload


_hook_unload()

# Swap, detection and recognition models share one folder category. Pixelbench maps it to the
# insightface and faceswap folders of the user's ComfyUI through its extra model paths.
CATEGORY = "faceswap"
RESTORE_CATEGORY = "face_restore"
DEFAULTS = {
    CATEGORY: (["insightface", "faceswap"], {".onnx"}),
    RESTORE_CATEGORY: (
        ["facerestore_models", "GFPGAN", "CodeFormer"],
        {".pth", ".safetensors", ".onnx"},
    ),
}
for name, (folders, extensions) in DEFAULTS.items():
    if name in folder_paths.folder_names_and_paths:
        paths = folder_paths.folder_names_and_paths[name][0]
    else:
        paths = [os.path.join(folder_paths.models_dir, folder) for folder in folders]
    folder_paths.folder_names_and_paths[name] = (paths, extensions)

# Restore folders also hold helper weights such as facexlib's detector. Only these architectures are offered.
RESTORE_FILE = re.compile(r"gfpgan|codeformer|restoreformer|gpen", re.IGNORECASE)
NO_RESTORE = "none"
GENDERS = ["no", "female", "male"]
# Gender detection uses genderage.onnx from the folder of the recognition model, as in insightface's buffalo_l.
GENDER_MODEL = "genderage.onnx"


def restore_files():
    files = folder_paths.get_filename_list(RESTORE_CATEGORY)
    return [NO_RESTORE] + [
        name for name in files if RESTORE_FILE.search(os.path.basename(name))
    ]


def to_array(image):
    return (image.cpu().numpy().clip(0, 1) * 255).round().astype(np.uint8)


class PixelbenchFaceSwap:
    @classmethod
    def INPUT_TYPES(cls):
        files = folder_paths.get_filename_list(CATEGORY)
        return {
            "required": {
                "image": ("IMAGE",),
                "source_image": ("IMAGE",),
                "swap_model": (files,),
                "detection_model": (files,),
                "recognition_model": (files,),
                "faces": (["largest", "all"], {"default": "largest"}),
                "source_gender": (GENDERS, {"default": "no"}),
                "target_gender": (GENDERS, {"default": "no"}),
                "strength": (
                    "FLOAT",
                    {"default": 1.0, "min": 0.0, "max": 1.0, "step": 0.05},
                ),
                "detection_threshold": (
                    "FLOAT",
                    {"default": 0.5, "min": 0.1, "max": 0.95, "step": 0.05},
                ),
                "mask_grow": ("INT", {"default": 0, "min": -64, "max": 64, "step": 1}),
                "mask_feather": (
                    "INT",
                    {"default": 16, "min": 0, "max": 64, "step": 1},
                ),
                "restore_model": (restore_files(), {"default": NO_RESTORE}),
                "restore_visibility": (
                    "FLOAT",
                    {"default": 1.0, "min": 0.0, "max": 1.0, "step": 0.05},
                ),
                "codeformer_fidelity": (
                    "FLOAT",
                    {"default": 0.5, "min": 0.0, "max": 1.0, "step": 0.05},
                ),
            }
        }

    RETURN_TYPES = ("IMAGE",)
    FUNCTION = "swap"
    CATEGORY = "Pixelbench"

    def swap(
        self,
        image,
        source_image,
        swap_model,
        detection_model,
        recognition_model,
        faces,
        source_gender,
        target_gender,
        strength,
        detection_threshold,
        mask_grow,
        mask_feather,
        restore_model,
        restore_visibility,
        codeformer_fidelity,
    ):
        path = lambda category, name: folder_paths.get_full_path_or_raise(
            category, name
        )
        detector = engine.Detector(path(CATEGORY, detection_model))
        recognizer = engine.Recognizer(path(CATEGORY, recognition_model))
        swapper = engine.Swapper(path(CATEGORY, swap_model))
        restore_path = (
            None
            if restore_model == NO_RESTORE
            else path(RESTORE_CATEGORY, restore_model)
        )

        gender = None
        if source_gender != "no" or target_gender != "no":
            gender_path = os.path.join(
                os.path.dirname(path(CATEGORY, recognition_model)), GENDER_MODEL
            )
            if not os.path.isfile(gender_path):
                raise RuntimeError(
                    "Gender detection needs genderage.onnx next to the recognition model."
                )
            gender = engine.Gender(gender_path)

        source = to_array(source_image[0][..., :3])
        found = engine.by_gender(
            detector.detect(source, detection_threshold), source, gender, source_gender
        )
        if not found:
            raise RuntimeError("No matching face found in the face image.")
        embedding = recognizer.embed(source, found[0][2])

        results = []
        for frame in image:
            target = to_array(frame[..., :3])
            targets = engine.by_gender(
                detector.detect(target, detection_threshold),
                target,
                gender,
                target_gender,
            )
            if not targets:
                raise RuntimeError("No matching face found in the image.")
            for _, _, landmarks in targets if faces == "all" else targets[:1]:
                swapped, alpha = swapper.swap(
                    target, landmarks, embedding, mask_grow, mask_feather
                )
                if restore_path and restore_visibility > 0:
                    swapped = restorer.restore(
                        restore_path,
                        swapped,
                        landmarks,
                        alpha,
                        restore_visibility,
                        codeformer_fidelity,
                    )
                # Strength blends the finished face over the original, restore included.
                target = engine.paste_back(
                    target, swapped, np.eye(2, 3, dtype=np.float32), alpha * strength
                )
            results.append(torch.from_numpy(target.astype(np.float32) / 255.0))
        return (torch.stack(results),)


NODE_CLASS_MAPPINGS = {"PixelbenchFaceSwap": PixelbenchFaceSwap}
NODE_DISPLAY_NAME_MAPPINGS = {"PixelbenchFaceSwap": "Face Swap (Pixelbench)"}
