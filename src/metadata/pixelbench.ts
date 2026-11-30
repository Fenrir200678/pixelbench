import type { ControlSettings } from '../editor/controlnet.js'
import type { GenerationInfo, MetadataField } from './types.js'

// What Pixelbench stores about a render. Never the image or mask payloads of the request.
export type PixelbenchRecord = {
  tool: string
  profile: string
  prompt: string
  negative?: string
  seed: number
  size: [number, number]
  parameters: Record<string, number | string>
  models?: Record<string, string>
  loras?: { name: string; strength: number }[]
  strength?: number
  colorMatch?: number
  hires?: {
    upscaler: string
    strength: number
    steps: number
    size: [number, number]
    tiled: boolean
    colorMatch?: number
  }
  variance?: number
  controlnets?: ControlSettings[]
}

const fileName = (path: string) => path.replace(/^.*[\\/]/, '')
const stem = (path: string) => fileName(path).replace(/\.[^.]+$/, '')

// Forge's names for what differs: its resize modes, hires options and module names.
const forgeResize = { crop: 'Crop and Resize', resize: 'Just Resize', fill: 'Resize and Fill' }
const forgeHires = { both: 'Both', low: 'Low res only', high: 'High res only' }
const forgeModule = (id: string) => (id === 'none' ? 'None' : id === 'canny_core' ? 'canny' : id)

// One ControlNet unit as Forge writes it: "Module: canny, Model: name, Weight: 1, …".
export function controlNetText(unit: ControlSettings) {
  const fields: [string, unknown][] = [
    ['Module', forgeModule(unit.preprocessor)],
    ['Model', stem(unit.model)],
    ['Weight', unit.weight],
    ['Resize Mode', unit.resize && forgeResize[unit.resize]],
    ['Processor Res', unit.resolution],
    ['Threshold A', unit.a],
    ['Threshold B', unit.b],
    ['Guidance Start', unit.start],
    ['Guidance End', unit.end],
    ['Pixel Perfect', unit.pixelPerfect ? 'True' : 'False'],
    ['Control Mode', 'Balanced'],
    ['Hr Option', forgeHires[unit.hires]]
  ]
  return fields
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => key + ': ' + value)
    .join(', ')
}

// Settings in the order and with the names Forge uses, so both writers and readers agree.
function recordFields(record: PixelbenchRecord): MetadataField[] {
  const { parameters: p } = record
  const fields: [string, unknown][] = [
    ['Steps', p.steps],
    ['Sampler', p.sampler],
    ['Schedule type', p.scheduler],
    ['CFG scale', p.cfg],
    ['Distilled CFG Scale', p.guidance],
    ['Seed', record.seed],
    ['Size', record.size.join('x')],
    ['Model', Object.values(record.models ?? {}).map(fileName)[0]],
    ['Denoising strength', record.strength ?? p.denoise],
    ['Hires upscaler', record.hires && fileName(record.hires.upscaler)],
    ['Hires size', record.hires?.size.join('x')],
    ['Hires strength', record.hires?.strength],
    ...(record.controlnets ?? []).map((unit, index): [string, unknown] => [
      'ControlNet ' + index,
      controlNetText(unit)
    ]),
    ['Profile', record.profile]
  ]
  return fields
    .filter(([, value]) => value !== undefined && value !== '')
    .map(([key, value]) => ({ key, value: String(value) }))
}

const loraTags = (record: PixelbenchRecord) =>
  (record.loras ?? []).map(
    ({ name, strength }) => '<lora:' + fileName(name).replace(/\.[^.]+$/, '') + ':' + strength + '>'
  )

// "parameters" in the Forge format for other tools, "pixelbench" with the exact record for Pixelbench itself.
export function generationText(record: PixelbenchRecord): MetadataField[] {
  const prompt = [record.prompt, ...loraTags(record)].filter(Boolean).join(' ')
  const settings = [...recordFields(record), { key: 'Version', value: 'Pixelbench' }]
    .map(({ key, value }) => key + ': ' + (/[,:"]/.test(value) ? JSON.stringify(value) : value))
    .join(', ')
  const parameters = [prompt, record.negative ? 'Negative prompt: ' + record.negative : '', settings]
    .filter(Boolean)
    .join('\n')
  return [
    { key: 'parameters', value: parameters },
    { key: 'pixelbench', value: JSON.stringify({ version: 1, ...record }) }
  ]
}

export function parsePixelbench(json: string, raw: MetadataField[]): GenerationInfo | undefined {
  let record: PixelbenchRecord
  try {
    record = JSON.parse(json)
  } catch {
    return undefined
  }
  if (typeof record?.prompt !== 'string' || !Array.isArray(record.size)) return undefined
  const fields = recordFields(record)
  const loras = (record.loras ?? []).map(({ name, strength }) => fileName(name) + ' ' + strength).join(', ')
  if (loras) fields.push({ key: 'LoRAs', value: loras })
  return {
    source: 'pixelbench',
    prompt: record.prompt || undefined,
    negative: record.negative || undefined,
    fields,
    raw
  }
}
