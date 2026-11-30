import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { checkCover } from './image-to-image.mjs'

// Kandinsky ImageSR 2.0: a generative upscaler from the kandinsky-imagesr custom node. It loads local Diffusers
// bundles (a folder with model_index.json, transformer/ and vae/) from the diffusers model folders. Pixelbench never
// passes a Hugging Face ID, so nothing is downloaded.
export const superResolutionNodes = ['LoadKandinskyImageSR', 'KandinskyImageSRUpscale']
const pipelineClass = 'KandinskyImageSRPipeline'
// The model works at these factors only. Other sizes take the next larger factor and Lanczos to the exact size.
const nativeFactors = [1, 2, 4]
export const creativityRange = [0, 8]

async function readBundle(folder) {
  const index = JSON.parse(await readFile(join(folder, 'model_index.json'), 'utf8'))
  if (index?._class_name !== pipelineClass) return undefined
  // The GGUF release keeps the quantized transformer next to model_index.json.
  const entries = await readdir(folder, { withFileTypes: true })
  const gguf = entries.find((entry) => entry.isFile() && /\.gguf$/i.test(entry.name))
  return { path: folder, weights: gguf ? join(folder, gguf.name) : '' }
}

/** Finds the ImageSR bundles one folder below each diffusers model folder. The first one per name wins. */
export async function inspectSuperResolution(folders) {
  const found = new Map()
  for (const root of folders) {
    const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (!entry.isDirectory() || found.has(entry.name)) continue
      const bundle = await readBundle(join(root, entry.name)).catch(() => undefined)
      if (bundle) found.set(entry.name, { name: entry.name, ...bundle })
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** Replaces the upscale model of the plain upscaler graph with Kandinsky ImageSR. Returns the log label. */
export function useSuperResolution(graph, catalog, settings, source, size) {
  const bundle = catalog?.find((entry) => entry.name === settings?.model)
  if (!bundle) throw new Error('Kandinsky ImageSR model is not available · ' + settings?.model)
  const creativity = settings.creativity
  if (!Number.isInteger(creativity) || creativity < creativityRange[0] || creativity > creativityRange[1])
    throw new Error('Creativity must be a whole number from 0 to 8.')
  const cover = checkCover(source, size)
  const factor = nativeFactors.find((n) => n >= cover - 0.01) ?? 4
  delete graph.upscaleModel
  graph.superResolutionModel = {
    class_type: 'LoadKandinskyImageSR',
    inputs: {
      model: bundle.path,
      transformer_weights: bundle.weights,
      compile_vae_decoder: false,
      compile_vae_encoder: false,
      compile_dit: false,
      attention: 'native'
    }
  }
  graph.upscale = {
    class_type: 'KandinskyImageSRUpscale',
    inputs: {
      imagesr_model: ['superResolutionModel', 0],
      image: ['upscaleSource', 0],
      scale: 'x' + factor,
      creativity
    }
  }
  return 'Kandinsky ImageSR · ' + bundle.name + ' · ×' + factor + ' · creativity ' + creativity
}
