import type { LoraFile } from '../types/api.js'

// Photo restoration in Extras: Qwen-Image 2.1 Edit repairs the photo with ausboss' Restore LoRA, then colorizes it in
// a second pass without the LoRA, which would otherwise hold on to the old colors.
export const restoreProfileId = 'qwen21-restore'
// The edit profile whose model choices the restoration reuses, so both run on the same files.
export const restoreModelsFrom = 'qwen21'
export const restoreLoraPage = 'https://huggingface.co/ausboss/Qwen-Image-2.1-Restore-LoRA'

// The LoRA author's prompt for worn photos.
export const repairPrompt =
  'Restore the old photo: remove scratches, dust, fading and grain and recover sharp, natural detail, keeping the same composition, people and colors.'
const colorizePrompt =
  'Colorize this black and white photo with natural, realistic, period-appropriate colors. Keep the composition, people, faces and every detail the same.'

export function colorizeText(hints: string) {
  const text = hints.trim()
  return text ? colorizePrompt + ' Colors: ' + text : colorizePrompt
}

// The step-1500 file is the author's recommendation. The step-1250 file is an alternative.
const loraFiles = [
  /(^|[\\/])qwen-image-2\.1-restore\.safetensors$/i,
  /(^|[\\/])qwen-image-2\.1-restore[\w.-]*\.safetensors$/i
]
export const findRestoreLora = (loras: LoraFile[]) =>
  loraFiles.map((pattern) => loras.find(({ file }) => pattern.test(file))).find(Boolean)?.file

// About 2 MP, as in the LoRA's workflow: small scans grow, large ones shrink. result keeps the photo's aspect ratio.
// Qwen needs both sides at a multiple of 32, so the image is stretched to generation for the pass and the result is
// scaled back to result, as in Edit. Stretching both ways keeps every detail in place.
const area = 2 * 1024 * 1024
const grid = 32
const maxEdge = 2048
export function restoreSize(w: number, h: number) {
  const k = Math.min(Math.sqrt(area / (w * h)), maxEdge / w, maxEdge / h)
  const result: [number, number] = [Math.max(256, Math.round(w * k)), Math.max(256, Math.round(h * k))]
  const snap = (n: number) => Math.max(256, Math.min(maxEdge, Math.round(n / grid) * grid))
  const generation: [number, number] = [snap(result[0]), snap(result[1])]
  return { result, generation }
}
