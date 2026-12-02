import { cropSource, flattened, outpaintSource } from '../image/canvas.js'
import { transparentMask } from '../image/pixels.js'
import { jobStage, type Stage } from '../hooks/useGeneration.js'
import type { FaceSwap } from '../hooks/useFaceSwap.js'
import type { ModelChoices, Parameters, Profile } from '../types/api.js'
import type { Tool, Work } from '../types/editor.js'
import type { Frame, Rect } from '../types/image.js'
import { controlCanvas, type ControlInput } from './controlnet.js'
import { prepare, templateArea, type Hires, type Request, type Variant } from './generation.js'
import { upscaleMeasurement } from './geometry.js'

/** Whether a created variant came from the same render inputs (ignoring unset server-resolved keys). */
export function sameRender(
  variant: Variant,
  inputs: Omit<Request, 'tool' | 'profile' | 'models'> & {
    source?: Frame
    profile: Profile
    models: Record<string, string>
  }
) {
  const request = variant.prepared.request
  const same = (a?: object, b?: object) => JSON.stringify(a ?? []) === JSON.stringify(b ?? [])
  return (
    request.tool === 'create' &&
    request.profile === inputs.profile.id &&
    request.prompt === inputs.prompt &&
    request.negative === inputs.negative &&
    request.seed === inputs.seed &&
    (request.variance ?? 0) === (inputs.variance ?? 0) &&
    request.size[0] === inputs.size[0] &&
    request.size[1] === inputs.size[1] &&
    variant.prepared.source === inputs.source &&
    (!inputs.source || request.strength === inputs.strength) &&
    (request.colorMatch ?? 0) === (inputs.colorMatch ?? 0) &&
    Object.entries(inputs.parameters).every(([key, value]) => request.parameters[key] === value) &&
    Object.entries(inputs.models).every(([key, value]) => request.models?.[key] === value) &&
    same(request.loras, inputs.loras?.length ? inputs.loras : undefined)
  )
}

/** Builds a prepared hires-fix job on an existing image or variant. */
export function hiresJob({
  source,
  request,
  profile,
  hires,
  parameters
}: {
  source: Frame
  request: Pick<Request, 'prompt' | 'negative' | 'seed' | 'parameters' | 'models' | 'loras' | 'controlnets'>
  profile: Profile
  hires: Hires
  parameters: Parameters
}) {
  const size = upscaleMeasurement(source, hires.size)
  return prepare({
    source,
    crop: size.crop,
    target: size.target,
    size: size.effective,
    edge: 0,
    tool: 'upscale',
    profile,
    prompt: request.prompt,
    negative: request.negative,
    seed: request.seed,
    parameters,
    models: request.models ?? {},
    loras: request.loras,
    // The render's ControlNet units. The server keeps those for the hires pass and enlarges their images.
    controlnets: request.controlnets,
    hires
  })
}

/** Stage for BiRefNet background removal in Extras, optionally extracting the transparent alpha mask. */
export function backgroundStage(source: Frame, profile: Profile, models: ModelChoices, keepMask: boolean): Stage {
  const crop = { x: 0, y: 0, w: source.w, h: source.h }
  const cutOut = jobStage(() =>
    prepare({
      source,
      crop,
      target: { ...crop, x: source.x, y: source.y },
      size: [source.w, source.h],
      edge: 0,
      tool: 'upscale',
      profile,
      prompt: '',
      negative: '',
      seed: 0,
      parameters: {},
      models
    })
  )
  // As with the detailer masks, the variant's mask becomes the Inpaint mask when it is applied.
  return async (runner, previous) => {
    const variant = await cutOut(runner, previous)
    const mask = variant && keepMask ? transparentMask(variant.frame.pixels) : undefined
    if (variant && mask?.some(Boolean)) variant.mask = mask
    return variant
  }
}

/** Stage for face swap on a fixed image or on the previous stage's variant. */
export function faceSwapStage(faceSwap: FaceSwap, source?: Frame): Stage {
  return jobStage((previous) => {
    const frame = source ?? previous?.frame
    if (!frame || !faceSwap.profile || !faceSwap.face) return undefined
    const crop = { x: 0, y: 0, w: frame.w, h: frame.h }
    return prepare({
      source: frame,
      crop,
      target: { ...crop, x: frame.x, y: frame.y },
      size: [frame.w, frame.h],
      edge: 0,
      tool: 'upscale',
      profile: faceSwap.profile,
      prompt: '',
      negative: '',
      seed: 0,
      parameters: faceSwap.parameters,
      models: faceSwap.models,
      references: [faceSwap.face.frame]
    })
  })
}

/** Lined-up control canvas for ControlNet preprocessor previews. */
export function previewCanvas({
  control,
  tool,
  create,
  template,
  work,
  measurement
}: {
  control: ControlInput
  tool: Tool
  create: boolean
  template?: Frame
  work?: Work
  measurement: { crop: Rect; target: Rect; effective: [number, number] }
}) {
  const { crop, target, effective: size } = measurement
  const [w, h] = size
  const source = create ? template : work?.image
  const own = controlCanvas(control, { tool, source, crop, target, size })
  if (own || !source) return own
  if (create) return flattened(cropSource(source, templateArea(source, w, h)), w, h)
  if (tool === 'outpaint') return flattened(outpaintSource(source, target), w, h)
  return flattened(cropSource(source, crop), w, h)
}
