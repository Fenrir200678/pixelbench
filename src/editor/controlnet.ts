import { canvas, context2d, flattened, resized, surface } from '../image/canvas.js'
import type { ControlFile, ControlNetStatus, ControlPreprocessor, Profile } from '../types/api.js'
import type { Frame, Rect, ReferenceImage } from '../types/image.js'

export const unitCount = 3
export const allTypes = 'all'
export const noPreprocessor = 'none'

// Forge's resize modes: crop and resize covers the output, resize stretches, resize and fill letterboxes.
export type ResizeMode = 'crop' | 'resize' | 'fill'
// Forge's hires option: the unit guides the render, the hires pass or both.
export type HiresOption = 'both' | 'low' | 'high'
// input: the image in the editor, lined up with the generation input. image: an image of the unit's own.
export type ControlSource = 'input' | 'image'

export type ControlUnit = {
  on: boolean
  source: ControlSource
  resize: ResizeMode
  type: string
  preprocessor: string
  // Empty: the suggested model for the type and the profile's family.
  model: string
  weight: number
  start: number
  end: number
  pixelPerfect: boolean
  resolution: number
  // Preprocessor thresholds, missing: the preprocessor's default.
  a?: number
  b?: number
  hires: HiresOption
  // The preprocessor preview replaces the control image, sent without a preprocessor.
  usePreview: boolean
}
export type ControlNetSettings = { units: ControlUnit[] }
export type ControlPreview = { frame: Frame; preprocessor: string }
/** Images of a unit. They live in the editor session, not in the browser storage. */
export type ControlImages = { image?: ReferenceImage; preview?: ControlPreview }

export type ControlRequest = {
  image: string
  preprocessor: string
  model: string
  type?: string
  weight: number
  start: number
  end: number
  pixelPerfect: boolean
  resolution: number
  a?: number
  b?: number
  hires: HiresOption
  // How the unit's own image was fitted, kept for the image metadata. The server ignores it.
  resize?: ResizeMode
}
export type ControlSettings = Omit<ControlRequest, 'image'>
/** A unit ready for a job. frame missing: the generation input. aligned: a preview made for this geometry. */
export type ControlInput = { settings: ControlSettings; frame?: Frame; resize: ResizeMode; aligned?: boolean }

export const initialUnit: ControlUnit = {
  on: false,
  source: 'input',
  resize: 'crop',
  type: allTypes,
  preprocessor: noPreprocessor,
  model: '',
  weight: 1,
  start: 0,
  end: 1,
  pixelPerfect: false,
  resolution: 512,
  hires: 'both',
  usePreview: false
}
export const initialControlNet = (): ControlNetSettings => ({
  units: Array.from({ length: unitCount }, () => ({ ...initialUnit }))
})

// Settings from storage or an older session: every unit gets the current fields, unknown ones are dropped.
export function restoreControlNet(value?: Partial<ControlNetSettings>): ControlNetSettings {
  const units = Array.isArray(value?.units) ? value.units : []
  return {
    units: Array.from({ length: unitCount }, (_, index) => {
      const unit = units[index] ?? {}
      return Object.fromEntries(
        Object.entries({ ...initialUnit, ...unit }).filter(([key]) => key in initialUnit || key === 'a' || key === 'b')
      ) as ControlUnit
    })
  }
}

const fileName = (file: string) => file.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '')
export const controlModelName = fileName

// Models that fit the unit: the profile's family first, union models for every type, then name matches.
export function suggestedModel(files: ControlFile[], family: string | undefined, keywords?: string) {
  const own = files.filter((file) => !file.family || file.family === family)
  const pattern = keywords ? new RegExp(keywords, 'i') : undefined
  const named = pattern && own.find((file) => pattern.test(fileName(file.file)))
  return (named ?? own.find((file) => file.union) ?? own[0])?.file
}

export type ControlContext = {
  status?: ControlNetStatus
  profile?: Profile
}

/** The files and preprocessors a profile offers, and what a unit resolves to with them. */
export function controlOptions({ status, profile }: ControlContext) {
  const point = profile?.controlnet
  const catalog = profile?.controlnetCatalog
  const known = (point?.kind === 'patch' ? status?.patches : status?.models) ?? []
  const files = known.filter((file) => catalog?.files.includes(file.file))
  const preprocessors = (status?.preprocessors ?? []).filter((entry) => catalog?.preprocessors.includes(entry.id))
  const types = status?.types ?? []
  function resolve(unit: ControlUnit) {
    const type = types.find((entry) => entry.id === unit.type)
    const fits = (entry: ControlPreprocessor) => !type || !entry.types.length || entry.types.includes(type.id)
    const preprocessor =
      preprocessors.find((entry) => entry.id === unit.preprocessor) ??
      preprocessors.find((entry) => entry.id === type?.preprocessor) ??
      preprocessors.find((entry) => entry.id === noPreprocessor)
    const model = files.some((file) => file.file === unit.model)
      ? unit.model
      : suggestedModel(files, point?.family, type?.keywords)
    return { type, preprocessor, model, fits }
  }
  return { point, files, preprocessors, types, resolve }
}

// The preprocessor's sliders with the unit's values or their defaults.
export function sliderValues(unit: ControlUnit, preprocessor?: ControlPreprocessor) {
  return {
    a: preprocessor?.a ? (unit.a ?? preprocessor.a.default) : undefined,
    b: preprocessor?.b ? (unit.b ?? preprocessor.b.default) : undefined
  }
}

// Scales an image into w × h with Forge's resize modes. Letterbox bars stay black, as an empty control map.
export function fitted(frame: Frame, w: number, h: number, mode: ResizeMode) {
  const result = canvas(w, h)
  const ctx = context2d(result)
  ctx.imageSmoothingQuality = 'high'
  if (mode === 'resize') {
    ctx.drawImage(surface(frame), 0, 0, w, h)
    return result
  }
  const scale = mode === 'crop' ? Math.max(w / frame.w, h / frame.h) : Math.min(w / frame.w, h / frame.h)
  const dw = frame.w * scale
  const dh = frame.h * scale
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(surface(frame), (w - dw) / 2, (h - dh) / 2, dw, dh)
  return result
}

// A unit's own image in the area of a document: fitted to the whole image, then the part at crop, at size.
export function croppedControl(control: ControlInput, whole: Rect, crop: Rect, [w, h]: [number, number]) {
  if (!control.frame) return undefined
  const mode = control.aligned ? 'resize' : control.resize
  const area = fitted(control.frame, whole.w, whole.h, mode)
  const part = canvas(crop.w, crop.h)
  context2d(part).drawImage(area, crop.x, crop.y, crop.w, crop.h, 0, 0, crop.w, crop.h)
  return flattened(part, w, h)
}

/** The unit's own image at the generation size, lined up the way the tool lines up its input. */
export function controlCanvas(
  control: ControlInput,
  geometry: { tool: string; source?: Frame; crop: Rect; target: Rect; size: [number, number] }
) {
  const { frame } = control
  const [w, h] = geometry.size
  if (!frame) return undefined
  if (control.aligned) return resized(surface(frame), w, h)
  if (geometry.tool === 'create' || !geometry.source) return fitted(frame, w, h, control.resize)
  if (geometry.tool === 'outpaint')
    return resized(fitted(frame, geometry.target.w, geometry.target.h, control.resize), w, h)
  return croppedControl(control, geometry.source, geometry.crop, geometry.size)
}

/** One unit's job settings. Without a hires pass every unit guides the render. No model: only a preview can run. */
export function controlSettings(
  unit: ControlUnit,
  resolved: ReturnType<ReturnType<typeof controlOptions>['resolve']>,
  hires: boolean
): ControlSettings | undefined {
  if (!resolved.preprocessor) return undefined
  const preview = unit.usePreview
  return {
    preprocessor: preview ? noPreprocessor : resolved.preprocessor.id,
    model: resolved.model ?? '',
    type: resolved.type?.id,
    weight: unit.weight,
    start: unit.start,
    end: unit.end,
    pixelPerfect: unit.pixelPerfect,
    resolution: unit.resolution,
    ...(preview ? {} : sliderValues(unit, resolved.preprocessor)),
    hires: hires ? unit.hires : 'both',
    resize: unit.resize
  }
}

// A unit without its control image, as image metadata stores it.
export function withoutImage(unit: ControlRequest): ControlSettings {
  const settings: Partial<ControlRequest> = { ...unit }
  delete settings.image
  return settings as ControlSettings
}
