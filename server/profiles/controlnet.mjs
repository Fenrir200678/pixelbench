import { readFile } from 'node:fs/promises'
import { pngDimensions } from './image-payload.mjs'

// Control types and preprocessors, modeled on Forge's ControlNet units. Preprocessors with a node come from
// comfyui_controlnet_aux or ComfyUI core. A fallback entry is only offered while its preferred entry is missing.
export const registry = JSON.parse(await readFile(new URL('./controlnet.json', import.meta.url), 'utf8'))
export const maxUnits = 3
const hiresOptions = ['both', 'low', 'high']

// ControlNet files rarely carry metadata, so the file name names the family. Union models take a control type.
const families = [
  [/z[-_ ]?image[-_ ]?turbo/i, 'zimage-turbo'],
  [/z[-_ ]?image|lumina/i, 'zimage'],
  [/qwen/i, 'qwen-image'],
  [/flux/i, 'flux'],
  [/sdxl|sd_xl|xinsir|(?:^|[\\/_-])xl(?:[_.-]|$)/i, 'sdxl'],
  [/sd15|sd_15|sd1\.5|control_v11/i, 'sd15']
]
export const controlFile = (file) => ({
  file,
  family: families.find(([pattern]) => pattern.test(file))?.[1],
  union: /union|promax/i.test(file)
})

// What this ComfyUI offers: the loader files per kind and the preprocessors whose nodes exist.
export function inspectControlNet(info, models, patches) {
  const found = registry.preprocessors.filter((entry) => !entry.node || info[entry.node])
  const ids = new Set(found.map((entry) => entry.id))
  const preprocessors = found.filter((entry) => !entry.fallback || !ids.has(entry.fallback))
  return {
    aux: Boolean(info.CannyEdgePreprocessor),
    apply: Boolean(info.ControlNetLoader && info.ControlNetApplyAdvanced),
    patch: Boolean(info.ModelPatchLoader && info.ZImageFunControlnet),
    types: registry.types,
    preprocessors,
    models: models.map(controlFile),
    patches: patches.map(controlFile)
  }
}

// The loader files and preprocessors a profile's jobs may use.
export function controlCatalog(profile, control) {
  const kindReady = profile.controlnet.kind === 'apply' ? control.apply : control.patch
  const files = profile.controlnet.kind === 'apply' ? control.models : control.patches
  return {
    files: kindReady ? files.map(({ file }) => file) : [],
    preprocessors: control.preprocessors.map(({ id }) => id)
  }
}

const number = (value, min, max) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max

// Pixel Perfect: the preprocessor works at the size it is applied at, on the 64 px grid of its resolution input.
export const pixelPerfect = ([w, h]) => Math.max(64, Math.round(Math.min(w, h) / 64) * 64)

function preprocessorSettings(unit, preprocessors, label) {
  const preprocessor = registry.preprocessors.find((entry) => entry.id === unit?.preprocessor)
  if (!preprocessor || !preprocessors.includes(preprocessor.id))
    throw new Error(label + ' · preprocessor unavailable · ' + unit?.preprocessor)
  if (unit.pixelPerfect !== undefined && typeof unit.pixelPerfect !== 'boolean')
    throw new Error(label + ' · invalid Pixel Perfect value.')
  const resolution = preprocessor.resolution && !unit.pixelPerfect ? unit.resolution : undefined
  if (
    preprocessor.resolution &&
    !unit.pixelPerfect &&
    !(Number.isInteger(resolution) && resolution >= 64 && resolution <= 4096)
  )
    throw new Error(label + ' · invalid preprocessor resolution.')
  const sliders = {}
  for (const key of ['a', 'b']) {
    const slider = preprocessor[key]
    if (!slider) continue
    const value = unit[key] ?? slider.default
    if (!number(value, slider.min, slider.max)) throw new Error(label + ' · invalid value for ' + slider.input + '.')
    sliders[key] = value
  }
  return { preprocessor, resolution, pixelPerfect: Boolean(unit.pixelPerfect), ...sliders }
}

function validUnit(unit, catalog, index) {
  const label = 'ControlNet ' + (index + 1)
  if (typeof unit?.image !== 'string') throw new Error(label + ' needs a control image.')
  if (!catalog.files.includes(unit.model)) throw new Error('ControlNet model is unavailable in the loader · ' + unit.model)
  const settings = preprocessorSettings(unit, catalog.preprocessors, label)
  const type = registry.types.find((entry) => entry.id === unit.type)
  if (unit.type !== undefined && unit.type !== 'all' && !type) throw new Error(label + ' · unknown control type.')
  if (!number(unit.weight, 0, 2)) throw new Error(label + ' · invalid control weight.')
  const start = unit.start ?? 0
  const end = unit.end ?? 1
  if (!number(start, 0, 1) || !number(end, 0, 1) || start >= end) throw new Error(label + ' · invalid timestep range.')
  const hires = unit.hires ?? 'both'
  if (!hiresOptions.includes(hires)) throw new Error(label + ' · invalid hires option.')
  return { ...settings, index, image: unit.image, model: unit.model, type, weight: unit.weight, start, end, hires }
}

// Validates every unit and keeps those for this pass. A hires job is the high res pass, everything else low res.
export function controlUnits(data, profile, { pass, generation }) {
  const units = data.controlnets ?? []
  if (!Array.isArray(units) || units.length > maxUnits) throw new Error('Too many ControlNet units.')
  if (!units.length) return []
  if (!profile.controlnet || !profile.controlnetCatalog) throw new Error('This profile does not support ControlNet.')
  if (!generation) throw new Error('ControlNet needs a generation job.')
  return units
    .map((unit, index) => validUnit(unit, profile.controlnetCatalog, index))
    .filter((unit) => unit.hires === 'both' || unit.hires === pass)
}

function usePreprocessor(graph, id, unit, image, size, seed) {
  const { preprocessor } = unit
  if (!preprocessor.node) return image
  const inputs = { image, ...preprocessor.fixed }
  if (preprocessor.resolution) inputs.resolution = unit.pixelPerfect ? pixelPerfect(size) : unit.resolution
  for (const key of ['a', 'b']) if (preprocessor[key]) inputs[preprocessor[key].input] = unit[key]
  if (preprocessor.seed) inputs[preprocessor.seed] = seed
  graph[id] = { class_type: preprocessor.node, inputs }
  return [id, 0]
}

// Chains one control node per unit after the profile's insertion point and rewires every consumer, as with LoRAs.
// apply: ControlNetApplyAdvanced on the positive and negative conditioning. patch: a model patch such as
// ZImageFunControlnet on the model. scale: the control image comes at the render size and is enlarged for hires.
export function useControlNets(graph, profile, units, { jobId, size, seed, scale }) {
  if (!units.length) return []
  const point = profile.controlnet
  const same = (value, ref) => Array.isArray(value) && value[0] === ref[0] && value[1] === ref[1]
  const consumers = Object.values(graph)
  const files = []
  let positive = point.positive
  let negative = point.negative
  let model = point.model
  for (const unit of units) {
    const id = (part) => 'controlnet' + (unit.index + 1) + part
    const name = 'controlnet' + (unit.index + 1) + '.png'
    graph[id('Image')] = { class_type: 'LoadImage', inputs: { image: jobId + '/' + name } }
    files.push({ name, payload: unit.image, size: scale ? undefined : size })
    let image = [id('Image'), 0]
    if (scale) {
      graph[id('Scale')] = {
        class_type: 'ImageScale',
        inputs: { image, upscale_method: 'lanczos', width: size[0], height: size[1], crop: 'disabled' }
      }
      image = [id('Scale'), 0]
    }
    image = usePreprocessor(graph, id('Preprocess'), unit, image, size, seed)
    const range = { strength: unit.weight, start_percent: unit.start, end_percent: unit.end }
    if (point.kind === 'apply') {
      graph[id('Loader')] = { class_type: 'ControlNetLoader', inputs: { control_net_name: unit.model } }
      let control = [id('Loader'), 0]
      if (controlFile(unit.model).union && unit.type && unit.type.union !== 'auto') {
        graph[id('Type')] = { class_type: 'SetUnionControlNetType', inputs: { control_net: control, type: unit.type.union } }
        control = [id('Type'), 0]
      }
      graph[id('Apply')] = {
        class_type: 'ControlNetApplyAdvanced',
        inputs: { positive, negative, control_net: control, image, ...range, ...(point.vae ? { vae: point.vae } : {}) }
      }
      positive = [id('Apply'), 0]
      negative = [id('Apply'), 1]
    } else {
      graph[id('Loader')] = { class_type: 'ModelPatchLoader', inputs: { name: unit.model } }
      graph[id('Apply')] = {
        class_type: point.node,
        inputs: { model, model_patch: [id('Loader'), 0], vae: point.vae, image, ...range }
      }
      model = [id('Apply'), 0]
    }
  }
  for (const node of consumers) {
    for (const [key, value] of Object.entries(node.inputs)) {
      if (point.kind === 'apply' && same(value, point.positive)) node.inputs[key] = positive
      else if (point.kind === 'apply' && same(value, point.negative)) node.inputs[key] = negative
      else if (point.kind === 'patch' && same(value, point.model)) node.inputs[key] = model
    }
  }
  return files
}

// Preprocessor preview: the control image through one preprocessor, at the image's own size.
export function preprocessGraph(data, jobId, preprocessors) {
  const unit = preprocessorSettings(data, preprocessors, 'Preview')
  if (!unit.preprocessor.node) throw new Error('This preprocessor has nothing to preview.')
  const [width, height] = pngDimensions(data.image)
  if (!width || !height || width > 8192 || height > 8192) throw new Error('Invalid PNG.')
  const size = Array.isArray(data.size) ? data.size : [width, height]
  if (size.length !== 2 || !size.every((value) => Number.isInteger(value) && value >= 64 && value <= 8192))
    throw new Error('Invalid preview size.')
  const seed = Number.isSafeInteger(data.seed) && data.seed >= 0 ? data.seed : 0
  const graph = { image: { class_type: 'LoadImage', inputs: { image: jobId + '/image.png' } } }
  const output = usePreprocessor(graph, 'preprocess', unit, ['image', 0], size, seed)
  graph.preview = { class_type: 'PreviewImage', inputs: { images: output } }
  return {
    graph,
    files: [{ name: 'image.png', payload: data.image }],
    models: {},
    label: 'Preprocessor · ' + unit.preprocessor.id
  }
}

// Profile field check at load time.
export function validControlPoint(point, graph) {
  const ref = (value) => Array.isArray(value) && graph[value[0]] && Number.isInteger(value[1])
  // The model the section suggests while none is installed. Only links to Hugging Face.
  const recommended = point.recommended
  if (
    recommended &&
    !(
      typeof recommended.name === 'string' &&
      typeof recommended.file === 'string' &&
      typeof recommended.size === 'string' &&
      /^https:\/\/huggingface\.co\//.test(recommended.url ?? '')
    )
  )
    return false
  if (point.kind === 'apply') return ref(point.positive) && ref(point.negative) && (!point.vae || ref(point.vae))
  if (point.kind === 'patch') return typeof point.node === 'string' && ref(point.model) && ref(point.vae)
  return false
}
