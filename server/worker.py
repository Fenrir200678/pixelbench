"""Run or sweep Pixelbench's private ComfyUI instances (Windows and macOS)."""
import os
from pathlib import Path
import re
import shutil
import stat
import sys
import threading

if os.name == "nt":
    import msvcrt

    def lock(lease):
        msvcrt.locking(lease.fileno(), msvcrt.LK_NBLCK, 1)

    def is_link(directory):
        return bool(directory.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT)

else:
    import fcntl

    def lock(lease):
        # Raises BlockingIOError (an OSError) while a running worker holds the lease.
        fcntl.flock(lease.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)

    def is_link(directory):
        return stat.S_ISLNK(directory.lstat().st_mode)


def sweep(root, current):
    for directory in Path(root).glob("worker-*"):
        if directory == Path(current):
            continue
        if not re.fullmatch(r"worker-[0-9a-f-]{36}", directory.name):
            continue
        if is_link(directory):
            continue
        try:
            marker = directory / ".pixelbench"
            signature = b"Pixelbench worker v1"
            with marker.open("r+b") as lease:
                lock(lease)
                if lease.read() != signature:
                    continue
            # This directory is never reused by a future worker.
            shutil.rmtree(directory)
        except (FileNotFoundError, PermissionError, OSError):
            continue


if sys.argv[1] == "sweep":
    sweep(sys.argv[2], sys.argv[3])
    sys.exit(0)

source, root = map(Path, sys.argv[1:3])
lease = (root / ".pixelbench").open("r+b")
lock(lease)
secret = os.environ.pop("PIXELBENCH_WORKER_TOKEN")


def die_with_bridge():
    # The pipe closes on bridge exit, including an unhandled crash or Task Manager kill.
    os.read(0, 1)
    os._exit(0)


from comfy_vram import handle_vram

sys.path.insert(0, str(source))
sys.path.append(str(root.parent / "python"))
sys.argv = [str(source / "main.py"), *sys.argv[3:]]

import main
from aiohttp import web
from secrets import compare_digest


@web.middleware
async def authenticate(request, handler):
    token = request.headers.get("X-Pixelbench", "")
    if request.path == "/ws":
        token = request.query.get("token", "")
    if not compare_digest(token.encode(), secret.encode()):
        return web.Response(status=403)
    return await handler(request)


original_init = main.server.PromptServer.__init__


def init(server, *args, **kwargs):
    original_init(server, *args, **kwargs)
    server.app.middlewares.insert(0, authenticate)
    server.app.router.add_get("/pixelbench/vram", handle_vram)


main.server.PromptServer.__init__ = init
threading.Thread(target=die_with_bridge, daemon=True).start()


def allow_annotator_downloads():
    """comfyui_controlnet_aux fetches preprocessor weights from Hugging Face on first use.

    The worker runs with HF_HUB_OFFLINE, so only these downloads are let through. Everything else stays offline.
    """
    import importlib

    try:
        from huggingface_hub import constants

        # The node pack puts its src folder on sys.path when it loads. Without the pack there is nothing to do.
        util = importlib.import_module("custom_controlnet_aux.util")
    except ModuleNotFoundError:
        return
    except Exception as error:  # A broken node pack must not stop the worker.
        print("Pixelbench: preprocessor downloads unavailable ·", error, flush=True)
        return
    download = util.hf_hub_download
    guard = threading.RLock()
    depth = 0

    def set_offline(value):
        flag = "1" if value else "0"
        os.environ["HF_HUB_OFFLINE"] = flag
        os.environ["TRANSFORMERS_OFFLINE"] = flag
        constants.HF_HUB_OFFLINE = value
        hub = sys.modules.get("transformers.utils.hub")
        if hub is not None and hasattr(hub, "_is_offline_mode"):
            hub._is_offline_mode = value

    def run_online(fn, *args, **kwargs):
        nonlocal depth
        with guard:
            if depth == 0:
                set_offline(False)
            depth += 1
            try:
                return fn(*args, **kwargs)
            finally:
                depth -= 1
                if depth == 0:
                    set_offline(True)

    def online(*args, **kwargs):
        print("Pixelbench: downloading preprocessor weights ·", kwargs.get("filename"), flush=True)
        return run_online(download, *args, **kwargs)

    util.hf_hub_download = online

    # Some preprocessors (OneFormer, MiDaS, Zoe) load via Hugging Face transformers instead of util.hf_hub_download.
    for module_name, class_name in (
        ("custom_controlnet_aux.oneformer", "OneformerSegmentor"),
        ("custom_controlnet_aux.midas", "MidasDetector"),
        ("custom_controlnet_aux.zoe", "ZoeDetector"),
    ):
        try:
            cls = getattr(importlib.import_module(module_name), class_name)
        except Exception:
            continue
        original = cls.from_pretrained

        def make_wrapper(fn, label):
            def wrapped(*args, **kwargs):
                print("Pixelbench: loading preprocessor ·", label, flush=True)
                return run_online(fn, *args, **kwargs)

            return wrapped

        cls.from_pretrained = staticmethod(make_wrapper(original, class_name))


loop, server, start = main.start_comfyui()
allow_annotator_downloads()
loop.run_until_complete(start())



