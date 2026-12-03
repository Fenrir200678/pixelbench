# Pixelbench

<p align="center">
  <img src="docs/pixelbench.png" alt="Pixelbench screenshot">
</p>

Pixelbench is a local AI image editor for Windows and for Macs with Apple Silicon. It uses your existing ComfyUI installation and drives a private ComfyUI process that it starts and stops itself, so you get create, edit, inpaint, outpaint and upscale tools on one canvas without building node graphs. Everything runs on your machine. Images and prompts never leave it.

It started as a "just for me" project to streamline my own generative AI workflows, until a few friends wanted it too. It brings together what I found most useful in ComfyUI, Automatic1111 / sd-webui-forge, SwarmUI and InvokeAI: flexible node workflows, a fast prompt-to-image loop with hires fix, a friendly front end on top of ComfyUI and canvas-first editing. All of it sits in an interface laid out like a classic image editor, with tools on the top, settings on the right and your image in the middle. A handful of community extensions are built in, such as LanPaint for inpainting, Ultimate SD Upscale for tiled hires fix and GGUF loaders for quantized models (see [Third-party components](docs/third-party.md)).

> [!NOTE]
> Pixelbench is mainly tested on Windows 11 with an RTX 4090 and on a MacBook Pro M4 Max; macOS support is newer than Windows. Other GPUs, less VRAM or other ComfyUI setups may hit problems I have not seen, so bug reports, feature requests and feedback are very welcome.

## Features

**Generate and edit**

- Create images from a prompt, with optional hires fix and a reference image (img2img).
- Edit with an instruction and up to 15 reference images (Qwen-Image Edit 2.1) or 3 (FLUX.2 [klein]).
- Inpaint with a mask brush, a smart object brush and text-based mask helpers; outpaint by dragging the frame; paint color sketches on a drawing layer.
- ControlNet with up to three units per job for SDXL, Z-Image and Qwen-Image 2.1.
- Detailer that finds faces, hands or any described object and redraws them in more detail.

**Extras**

- Upscale with an upscale model, the generative Kandinsky ImageSR 2.0 or Lanczos.
- Restore and colorize old photos, swap faces, remove backgrounds.
- Rotate, flip and crop losslessly, and adjust images with a live histogram.

**Workflow**

- Variants strip with batch generation, before/after compare and a Lightbox.
- Undo and redo, prompt history with favorites, parameter presets, clipboard copy and paste.
- Export as PNG (with generation data), JPG or WebP.
- LoRAs, per-component model selection and a live VRAM breakdown with one-click unload.
- Profiles are plain JSON files that point to ComfyUI API workflows, so you can add your own.

See [Editor and modes](docs/editor.md) for the details.

## Supported models

| Model family      | Profiles                                                                                                    |
| ----------------- | ----------------------------------------------------------------------------------------------------------- |
| Krea 2 Turbo      | Text to image, image to image, edit, inpainting, LanPaint inpainting                                        |
| Qwen-Image 2.1    | Text to image, image to image and edit, base and Turbo (with ControlNet); Turbo Fun ControlNet for edit, inpainting and outpainting |
| Z-Image           | Text to image and image to image, base and Turbo (with Fun ControlNet Union 2.1)                            |
| MOSS-Image        | Text to image and image to image, base and Turbo; Turbo inpainting and LanPaint inpainting                  |
| FLUX.2 [klein] 4B | Edit with up to 3 reference images                                                                          |
| FLUX.2 [klein] 9B | Text to image, image to image, KV edit with up to 3 reference images, inpainting and KV outpainting         |
| FLUX.1 Fill       | Inpainting and outpainting                                                                                  |
| SDXL              | Text to image, image to image, inpainting and outpainting (with ControlNet)                                 |
| Upscale models    | ESRGAN-style upscalers through ComfyUI, Kandinsky ImageSR 2.0, or plain Lanczos                             |

Pixelbench does not download the image models. It uses the weights already in your ComfyUI model folders, and each profile shows which files it is missing. The only downloads are small helpers: the installer offers two YOLO detection models for the detailer, and ControlNet preprocessors fetch their weights the first time they run. See [Profiles and models](docs/profiles-and-models.md).

> [!NOTE]
> **Video models are not supported, and that is not planned.** Pixelbench is built for still images, so please don't open feature requests for video. Maybe one day I'll build a "Videobench" for exactly that. :)

## Prerequisites

- Windows 10 or 11, or macOS on Apple Silicon (M-series).
- A working ComfyUI install (Comfy Desktop, ComfyUI Desktop, the portable build or a manual install) whose Python environment has PyTorch. Pixelbench uses it but never modifies it.
- On Windows, an NVIDIA GPU with CUDA is strongly recommended. On a Mac, PyTorch uses the GPU through MPS (Metal).
- Node.js 24 or newer. The installer offers to install it if it is missing.
- Internet access during the install.

## Install and start

1. Get the folder: download and unpack a [release](https://github.com/Fenrir200678/pixelbench/releases) zip or `git clone` this repository.
2. Run the installer: `install.cmd` on Windows, `install.command` on macOS (if macOS refuses to open it, see [Installation](docs/installation.md#macos)). It finds ComfyUI, downloads the custom nodes Pixelbench needs and builds the editor. On Windows it also offers a desktop shortcut.
3. Start Pixelbench with `Pixelbench.cmd` (or the desktop shortcut) on Windows, or `Pixelbench.command` on macOS. It opens at <http://127.0.0.1:3720> in your default browser. The first start can take up to 90 seconds while ComfyUI loads its nodes.

Pixelbench checks for new releases and updates itself from **Settings → About Pixelbench**. To repair an install, run the installer again. To uninstall, delete the folder (and the desktop shortcut on Windows); ComfyUI is never modified. See [Installation](docs/installation.md) for details and troubleshooting.

## Documentation

- [Getting started](docs/getting-started.md)
- [Installation](docs/installation.md)
- [Editor and modes](docs/editor.md)
- [Keyboard shortcuts](docs/keyboard-shortcuts.md)
- [Profiles and models](docs/profiles-and-models.md)
- [Settings](docs/settings.md)
- [Development](docs/development.md)
- [Third-party components](docs/third-party.md)

## License

Pixelbench is released under the [MIT License](LICENSE). The custom nodes the installer downloads have their own licenses, see [Third-party components](docs/third-party.md).
