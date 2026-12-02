import { useEffect, useRef, useState } from 'react'
import { modelKey } from '../editor/models.js'
import { messageOf } from '../helpers/async.js'
import { readStorage, writeStorage } from '../helpers/storage.js'
import { importImage } from '../image/files.js'
import type { ModelChoices, Status } from '../types/api.js'
import type { Notice, Tool } from '../types/editor.js'
import type { Frame, ReferenceImage } from '../types/image.js'

const storageKey = 'pixelbench-faceswap-v1'
export const faceSwapProfileId = 'faceswap'
export const noRestore = 'none'

export type Gender = 'no' | 'female' | 'male'

export type FaceSwapSettings = {
  on: boolean
  faces: 'largest' | 'all'
  // Only faces of this gender, in the face image and in the image. 'no' takes any face.
  sourceGender: Gender
  targetGender: Gender
  strength: number
  threshold: number
  // Mask in image pixels: grown (negative: shrunk) and blended over a soft edge.
  grow: number
  feather: number
  restore: string
  visibility: number
  fidelity: number
  // Chosen swap, detection and recognition files by model slot. Empty uses the recommended file.
  models: ModelChoices
}

const initialSettings: FaceSwapSettings = {
  on: false,
  faces: 'largest',
  sourceGender: 'no',
  targetGender: 'no',
  strength: 1,
  threshold: 0.5,
  grow: 0,
  feather: 16,
  restore: '',
  visibility: 1,
  fidelity: 0.5,
  models: {}
}

// Without a choice: GPEN 1024 matches the sharpness of a 1024 px render best, 2048 oversharpens there.
const restoreOrder = [/gpen_bfr_1024/i, /gpen_bfr_512/i, /gpen/i, /gfpgan/i, /codeformer/i]
const preferredRestore = (files: string[]) =>
  restoreOrder.map((pattern) => files.find((file) => pattern.test(file))).find(Boolean) ?? files[0]

const restoreName = (file: string) => file.replace(/^.*[\\/]/, '').replace(/\.(pth|safetensors|onnx)$/i, '')

/** Face swap settings and the face image. The swap runs as its own job after a render or on the shown image. */
export function useFaceSwap(tool: Tool, status: Status | undefined, notice: Notice) {
  const [settings, setSettings] = useState<FaceSwapSettings>(() => ({
    ...initialSettings,
    ...readStorage<Partial<FaceSwapSettings>>(storageKey, {})
  }))
  const [face, setFace] = useState<ReferenceImage>()
  const loading = useRef(0)
  const profile = status?.profiles.find((item) => item.id === faceSwapProfileId)
  const slots = profile?.models ?? []
  const models: ModelChoices = {}
  for (const slot of slots) {
    const key = modelKey(slot)
    const chosen = settings.models[key]
    const file = chosen && profile?.catalog[key]?.includes(chosen) ? chosen : profile?.selected[key]
    if (file) models[key] = file
  }
  const restoreFiles = (profile?.choices.restore ?? []).filter((file) => file !== noRestore)
  const restore =
    settings.restore === noRestore
      ? noRestore
      : restoreFiles.includes(settings.restore)
        ? settings.restore
        : (preferredRestore(restoreFiles) ?? noRestore)
  const modelsReady = slots.every((slot) => models[modelKey(slot)])
  const ready = Boolean(profile?.ready && modelsReady)
  const available = tool !== 'upscale' && Boolean(profile)

  // Builds on the latest settings, so two changes in one event both stay.
  function update(patch: Partial<FaceSwapSettings>) {
    setSettings((current) => ({ ...current, ...patch }))
  }
  const stored = useRef(true)
  useEffect(() => {
    const ok = writeStorage(storageKey, settings)
    if (!ok && stored.current) notice('Einstellungen konnten in diesem Browser nicht gespeichert werden.')
    stored.current = ok
  }, [settings, notice])

  async function load(file: File) {
    const current = ++loading.current
    try {
      const frame = await importImage(file)
      if (current === loading.current) setFace({ id: crypto.randomUUID(), frame, name: file.name })
    } catch (error) {
      if (current === loading.current) notice(messageOf(error))
    }
  }

  function takeFrame(frame: Frame, name: string) {
    loading.current++
    setFace({ id: crypto.randomUUID(), frame, name })
  }

  return {
    settings,
    update,
    profile,
    slots,
    models,
    restoreFiles,
    restore,
    restoreLabel: restore === noRestore ? '' : restoreName(restore),
    codeFormer: /codeformer/i.test(restore),
    face,
    load,
    takeFrame,
    clearFace: () => {
      loading.current++
      setFace(undefined)
    },
    available,
    // Missing nodes or packages: the installer has not set up the face swap.
    blocked: Boolean(profile?.blockers.length),
    modelsReady,
    ready: ready && Boolean(face),
    active: available && ready && settings.on && Boolean(face),
    parameters: {
      faces: settings.faces,
      sourceGender: settings.sourceGender,
      targetGender: settings.targetGender,
      strength: settings.strength,
      threshold: settings.threshold,
      grow: settings.grow,
      feather: settings.feather,
      restore,
      visibility: settings.visibility,
      fidelity: settings.fidelity
    }
  }
}

export type FaceSwap = ReturnType<typeof useFaceSwap>
