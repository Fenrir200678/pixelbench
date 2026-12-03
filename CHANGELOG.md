# Changelog

All notable changes to Pixelbench. Versions follow [Semantic Versioning](https://semver.org/).

## [1.0.0]

### Added

- **Image transformations**: press **T** (or click **Transform** in the canvas toolbar) to open the transform panel for lossless 90° rotation (left/right), horizontal and vertical flipping, and interactive cropping (Free, Original, `1:1`, `4:3`, `3:2`, and `16:9` aspect ratios with portrait/landscape swap). Each rotation, flip, or crop is a single undoable step.
- **Batch generation**: **Count** (1 to 8) under **Render** generates multiple variants in sequence. With a locked seed, the seed increments by 1 per variant; otherwise each variant uses a fresh random seed.
- **Variant context menu & quick save**: right-clicking a variant opens a menu with _Apply_, _Save variant_, _Copy image_, _Set as starting image_, _Use seed_, _Run again_, and _Remove_. A **Save variant** button in the variant toolbar also downloads the selected variant directly without replacing the working image.
- **Clipboard copy & paste**: **Ctrl+V** pastes an image from the clipboard into the editor, and **Ctrl+C** (or **Copy image** in the top bar) copies the currently displayed image to the clipboard as a PNG.
- **WebP export**: added **WebP** (with alpha transparency and configurable quality) as an export format alongside PNG and JPG under **Settings → Export**.
- **VRAM details & Free VRAM**: hovering or clicking the VRAM meter in the status bar opens a pinnable breakdown of GPU memory usage, including per-model allocations on the managed ComfyUI worker. A **Free VRAM** button next to the meter unloads models from ComfyUI immediately.
- **Preset management**: saved workflow parameter presets can now be renamed and deleted directly from the preset menu.

## [0.8.0-beta.1]

### Added

- **Smart mask brush** in Inpaint: with _Smart_ on, a rough mask stroke snaps to the object under it (SAM3 point prompts), and an eraser stroke cuts the object out of the mask.
- **Mask helper** in Inpaint: _Create mask_ in the mask toolbar masks what you type (SAM3 terms such as `car, dog`) or a quick choice (Subject and Background with BiRefNet, People, Faces, Hair, Clothing and Sky with SAM3). The found area replaces, extends or cuts the mask, grows by up to 64 px, and _Invert mask_ swaps masked and unmasked areas. Results stay editable with the brush and undoable.
- **Restore** in Extras: repairs worn photos with Qwen-Image 2.1 Edit and the Restore LoRA by ausboss (_Fidelity_ sets the LoRA strength), then optionally colorizes them in a second pass with optional color hints. The two steps run in order on the selected variant or the open image, at about 2 MP, with the Qwen-Image 2.1 models chosen for Edit.
- **Kandinsky ImageSR 2.0** as a second upscaler in Extras: the Upscale section now has an _Upscale model_ tab (ESRGAN-style models and Lanczos) and a _Kandinsky_ tab with the model bundle and _Creativity_ (0 to 8). It adds detail at ×1, ×2 or ×4 and scales to the exact target size with Lanczos. The installer adds the `kandinsky-imagesr` node on Windows and Linux (NVIDIA GPU with bfloat16 needed). The BF16 or GGUF model folder goes into `diffusers` in a model root folder; Pixelbench does not download it.
- **App icon**: added a Pixelbench icon for the browser tab (`favicon.svg`, `pixelbench.ico`) and the Windows desktop shortcut.

### Changed

- The Windows desktop shortcut created by `install.cmd` now launches via `cmd.exe` to avoid the Windows Explorer "unknown publisher" warning, and re-running the installer updates an existing shortcut for the same folder.

### Fixed

- Qwen-Image 2.1 Turbo · Fun ControlNet now replaces the masked area in Inpaint. The image was also passed to Qwen as an edit reference, which held the area to what it showed, so prompts sometimes barely changed anything.
- Face swap now releases cached ONNX Runtime and face-restore models when ComfyUI unloads all models (for example via `/free`).
- Various UI and session stability fixes, including Lightbox index clamping, folder list row keys in Settings, locale-aware number formatting, and resetting canvas tool state on new documents.

## [0.7.0-beta.1]

### Added

- **Face swap**: its own section in Create, Edit, Inpaint and Outpaint, built like the Detailer. Pick a face image (or take the shown image), then swap the largest or every face in the shown image or, with _Apply when generating_, after each render. Swapping uses hyperswap (256 px) or inswapper (128 px); the Restore tab sharpens the swapped face with GPEN (up to 2048 px), GFPGAN or CodeFormer; the Advanced tab holds the detection threshold and the model files. It runs on Pixelbench's own slim ComfyUI node with ONNX Runtime and needs `hyperswap_1a_256.onnx` or `inswapper_128.onnx` and insightface's `buffalo_l` models in your model folders.

- **ControlNet**: its own section in Create, Edit, Inpaint and Outpaint, modeled on Forge's ControlNet with three units. Each unit takes the editor image (lined up with the generation area) or an image of its own, a control type, a preprocessor with its thresholds, Pixel Perfect or a fixed resolution, a model, a weight and a timestep range. The preview runs only the preprocessor and can be used as the control image. Units also guide the hires fix (both passes, render only or hires only) and every detailer crop, and they are written to the image metadata in Forge's format and read back by _Send to_. SDXL uses ControlNet models from `controlnet` (union models get their control type), Z-Image, Z-Image Turbo and Qwen-Image 2.1 the Fun ControlNet Union patches from `model_patches` (with separate matching for Z-Image base and Z-Image Turbo). The preprocessors come from comfyui_controlnet_aux, which the installer adds; their weights download from Hugging Face the first time each one runs. Tooltips explain every control type, preprocessor, slider and unit option.
- **Lightbox**: clicking thumbnails for ControlNet control/map images, Edit image references or the Face swap face image opens a full-window Lightbox with pointer-centered zoom, drag pan, double-click between fit and 100%, `0`/`1`/`+`/`-` shortcuts, `Left`/`Right` switching with a filmstrip and crisp pixels from 200% zoom up.
- **Prompt history favorites**: _All_ and _Favorites_ tabs with counts, a star toggle on each entry and keyboard navigation (`ArrowUp`/`ArrowDown`/`Enter` in search, `ArrowLeft`/`ArrowRight`/`Home`/`End` across tabs).
- **Clearable model dropdowns**: manually chosen ControlNet models and non-default workflow model slots show a clear (`×`) button to reset back to the auto-suggested or default model.

### Changed

- The installer asks before it downloads each of its own small models (YOLO detection, the face swap content check). Declined downloads print the link and the target path for a manual download later.

### Fixed

- Added `timm` (installed with `--no-deps`) to `comfyui_controlnet_aux`'s setup requirements so `normal_bae` and `seg_ufade20k` load cleanly, and allowed `transformers`-based preprocessors (`OneFormer`, `MiDaS`, `Zoe`) to fetch their weights on first run inside the otherwise offline private ComfyUI worker.
- Separated `zimage` and `zimage-turbo` ControlNet families so Z-Image Turbo selects `Z-Image-Turbo-Fun-Controlnet-Union-2.1-2602-8steps` instead of the base Z-Image ControlNet, and shows the missing-model download note whenever no model for the active family is installed.

## [0.6.0-beta.1]

### Added

- **Editor sessions**: Pixelbench saves the workspace locally (prompts of every mode, workflow settings, working image, masks, drawing, references and variants) and restores it after a reload or restart. Autosave runs five seconds after the last edit by default. Save now and Restore session sit in the top bar; autosave, delay, backup size limit, storage used and deleting are under Settings → General → Session.
- **Prompt history**: every generation you start saves its prompt and negative prompt. The history button under the prompt field puts one back with a click; search filters and highlights matches, the list sorts newest or oldest first, and single entries can be deleted with undo. Turn it on or off, set the maximum number of entries and clear it under Settings → General. The server keeps it in `.runtime/prompt-history.json`.
- Detailer: **YOLO** detection (like the classic ADetailer) next to SAM3, picked with a switch at the top of the section. YOLO runs in the browser on the CPU with ONNX Runtime Web, so no ComfyUI job, no extra VRAM and no model swapping. The installer downloads models for faces (`yolov11s-face`) and hands (`hand_yolov8n`) to `.runtime/models/yolo`; further ONNX detection models can go there too.
- **Color correction** for Inpaint (in the Mask section) and Outpaint (under Size) matches the result to the colors of the source image. It needs the KJNodes node `ColorMatchV2`.
- Hires fix: **Lanczos (no model)** enlarges without an upscale model, faster but softer, so the hires fix also works without any upscale model installed.
- Tool options on the canvas for the active tool: frame size, ratio lock, full image and automatic crop for the frame; brush size, mask visibility and clearing for masks; brush color and deleting for the drawing layer.
- A **Save** button next to Generate saves the open image.
- **Clock** setting in Settings → General: 24-hour or 12-hour times throughout the app. The default follows the browser.

### Changed

- The collapsed Prompt section shows the start of the prompt. **Expand all sections** / **Collapse all sections** moved to the top of the inspector and stays visible while scrolling.
- The top bar groups file and session actions.

### Fixed

- Create shows the open image on the canvas. The canvas is only empty before an image is opened and after New image.
- Menus from the top bar are no longer covered by other parts of the editor.

## [0.5.0-beta.1]

### Added

- Remove background in Extras: BiRefNet cuts out the subject of the shown image and makes the background transparent, with ComfyUI's core nodes and the model in `background_removal`.
- Detailer: optional own sampler, scheduler, steps and CFG for the detected objects, separate from the render.
- Hires fix: optional own sampler and scheduler for the hires pass, next to its own steps.
- A **Detailer** button in the variant toolbar, next to the hires fix button, runs the detailer on the selected variant with the current detailer settings.
- Reference images can be reordered by dragging, and dropping an image file onto a reference replaces it.
- The outpaint frame can be moved as a whole, and its edges snap to the model's size grid.
- About Pixelbench links to the release notes of the installed version and to all releases.
- FLUX.2 [klein] 9B profiles: **FLUX.2 [klein] 9B** in Create, with image to image, hires fix and detailer, **FLUX.2 [klein] 9B KV Edit** in Edit, **FLUX.2 [klein] 9B Inpainting** in Inpaint and **FLUX.2 [klein] 9B KV Outpainting** in Outpaint. All need the Qwen3 8B text encoder.
- The FLUX.2 [klein] Edit profiles (4B and 9B) take up to 3 reference images.

### Changed

- The detailer and hires fix sections are split into **General** and **Advanced** tabs. A dot on the Advanced tab marks active custom settings there, such as own sampling.
- Hires fix: **Details** is now called **Strength**, and its button is now **Apply to current image**, as in the detailer.
- Scale by: the factor presets sit as marks under the factor slider instead of in a separate row.
- Removing a reference image no longer renumbers the image tags in the prompt, so a replacement image keeps its tags.
- Clearing variants is disabled while there is nothing to clear, and the variant strip stays visible while it only holds the source image.
- Various smaller fixes and improvements

## [0.4.0-beta.1]

### Added

- macOS support: Pixelbench can be installed and launched on macOS, including Apple Silicon, with its own install and launch commands and platform-specific keyboard shortcuts.
- Models that are not supported on Apple Silicon are flagged in the inspector instead of failing silently.

### Changed

- Variant handling was reworked: applying a variant shows its source on the canvas, and clearing variants also works for newly created documents.
- Shortcut hints in the editor and topbar follow the platform you are on.

## [0.3.0-beta.1]

### Added

- Outpainting prompt refinement can now look at the image: the vision model describes only the new area around it, so the extension continues the picture seamlessly.
- Press **Enter** to apply the shown variant as the working image.

### Changed

- Reworked variant strip with new variant actions, and a tidier canvas toolbar and responsive layout.
- The variant toggle moved out of the backend console and into the editor. **Shift+D** and the docs now say "variants" instead of "previews".

### Fixed

- Frame records are kept when pixel adjustments are applied, so the frame information stays correct.

## [0.2.0-beta.1]

> [!IMPORTANT]
> Installs of 0.1.0-beta.1 have no updater yet. Install this release once by hand: unpack the zip over your Pixelbench folder (or into a new one) and run `install.cmd`. From here on, Pixelbench updates itself.

### Added

- In-app update: Pixelbench checks GitHub for a new release at most once a day and installs it with one click under **Settings → About Pixelbench**. Settings, models and your own files stay, and a failed update rolls back. The check can be turned off, and beta versions are optional.
- Upscale model for small crops in the detailer, with an upscaler choice in the detailer settings.
- Color correction for image to image and upscaling.
- Blur in the image adjustments.
- Clearer errors for missing models, with the files a profile needs.

### Changed

- Various fixes and improvements, among them corrected contrast and brightness adjustments.

## [0.1.0-beta.1]

First public beta.

[1.0.0]: https://github.com/Fenrir200678/pixelbench/releases/tag/v1.0.0
[0.8.0-beta.1]: https://github.com/Fenrir200678/pixelbench/releases/tag/v0.8.0-beta.1
[0.7.0-beta.1]: https://github.com/Fenrir200678/pixelbench/releases/tag/v0.7.0-beta.1
[0.6.0-beta.1]: https://github.com/Fenrir200678/pixelbench/releases/tag/v0.6.0-beta.1
[0.5.0-beta.1]: https://github.com/Fenrir200678/pixelbench/releases/tag/v0.5.0-beta.1
[0.4.0-beta.1]: https://github.com/Fenrir200678/pixelbench/releases/tag/v0.4.0-beta.1
[0.3.0-beta.1]: https://github.com/Fenrir200678/pixelbench/releases/tag/v0.3.0-beta.1
[0.2.0-beta.1]: https://github.com/Fenrir200678/pixelbench/releases/tag/v0.2.0-beta.1
[0.1.0-beta.1]: https://github.com/Fenrir200678/pixelbench/releases/tag/v0.1.0-beta.1
