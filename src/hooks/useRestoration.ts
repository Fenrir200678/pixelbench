import { useEffect, useRef, useState } from 'react'
import { prepare } from '../editor/generation.js'
import { profileReady, selectModels, type SavedModels } from '../editor/models.js'
import {
  colorizeText,
  findRestoreLora,
  repairPrompt,
  restoreModelsFrom,
  restoreProfileId,
  restoreSize
} from '../editor/restoration.js'
import { readStorage, writeStorage } from '../helpers/storage.js'
import type { LoraChoice, Status } from '../types/api.js'
import type { Notice } from '../types/editor.js'
import type { Frame } from '../types/image.js'
import { jobStage, type Stage } from './useGeneration.js'

const storageKey = 'pixelbench-restoration-v1'
// repair and colorize are the two steps, in this order. fidelity is the Restore LoRA strength: 1 stays closest to
// the photo, 0.5 suits blurry photos. hints names colors for the colorize step.
export type RestorationSettings = { repair: boolean; colorize: boolean; fidelity: number; hints: string }
const initialSettings: RestorationSettings = { repair: true, colorize: false, fidelity: 1, hints: '' }

/** Photo restoration in Extras: the restore profile, its models, the Restore LoRA and the step settings. */
export function useRestoration(status: Status | undefined, savedModels: SavedModels, notice: Notice) {
  const [settings, setSettings] = useState<RestorationSettings>(() => ({
    ...initialSettings,
    ...readStorage<Partial<RestorationSettings>>(storageKey, {})
  }))
  const profile = status?.profiles.find((item) => item.id === restoreProfileId)
  const models = profile ? selectModels(profile, { [profile.id]: savedModels[restoreModelsFrom] ?? {} }) : {}
  const lora = findRestoreLora(status?.loras ?? [])
  const fidelity = Math.min(1, Math.max(0.25, Number(settings.fidelity) || 1))

  const stored = useRef(true)
  useEffect(() => {
    const ok = writeStorage(storageKey, settings)
    if (!ok && stored.current) notice('Einstellungen konnten in diesem Browser nicht gespeichert werden.')
    stored.current = ok
  }, [settings, notice])

  function update(patch: Partial<RestorationSettings>) {
    setSettings((current) => ({ ...current, ...patch }))
  }

  return {
    settings: { ...settings, fidelity },
    profile,
    models,
    lora,
    // The models are missing when the profile has none of the Qwen-Image 2.1 files.
    ready: Boolean(profile && profileReady(profile, models)),
    hasSteps: settings.repair || settings.colorize,
    update
  }
}

export type Restoration = ReturnType<typeof useRestoration> & { canRun: boolean; run: () => void }

type RestorationState = ReturnType<typeof useRestoration>

// One Qwen pass over the whole image: the first on the given image, a later one on the previous step's result.
function restorePass(restoration: RestorationState, source: Frame | undefined, prompt: string, loras: LoraChoice[]) {
  return jobStage((previous) => {
    const image = previous?.frame ?? source
    if (!image || !restoration.profile) return undefined
    const { result, generation } = restoreSize(image.w, image.h)
    // The result comes back at the generation size and is scaled to crop, which keeps the photo's aspect ratio.
    const crop = { x: 0, y: 0, w: result[0], h: result[1] }
    return prepare({
      source: image,
      crop,
      target: { ...crop, x: image.x, y: image.y },
      size: generation,
      edge: 0,
      tool: 'upscale',
      profile: restoration.profile,
      prompt,
      negative: '',
      seed: Math.floor(Math.random() * 2 ** 32),
      parameters: {},
      models: restoration.models,
      loras
    })
  })
}

/** The enabled steps in order: repair with the Restore LoRA, then colorize without it. */
export function restorationStages(restoration: RestorationState, source?: Frame): Stage[] {
  const { repair, colorize, fidelity, hints } = restoration.settings
  const lora = restoration.lora
  return [
    ...(repair
      ? [restorePass(restoration, source, repairPrompt, lora ? [{ name: lora, strength: fidelity }] : [])]
      : []),
    ...(colorize ? [restorePass(restoration, source, colorizeText(hints), [])] : [])
  ]
}
