import { useEffect, useMemo, useRef, useState } from 'react'
import {
  allTypes,
  controlModelName,
  controlOptions,
  controlSettings,
  noPreprocessor,
  restoreControlNet,
  unitCount,
  type ControlImages,
  type ControlInput,
  type ControlNetSettings,
  type ControlPreview,
  type ControlUnit
} from '../editor/controlnet.js'
import { messageOf } from '../helpers/async.js'
import { readStorage, writeStorage } from '../helpers/storage.js'
import { importImage } from '../image/files.js'
import type { ControlNetInfo } from '../metadata/settings.js'
import type { Profile, Status } from '../types/api.js'
import type { Notice, Tool } from '../types/editor.js'
import type { Frame } from '../types/image.js'

const storageKey = 'pixelbench-controlnet-v1'
const emptyImages = (): ControlImages[] => Array.from({ length: unitCount }, () => ({}))

/** The ControlNet settings and images of the session, as the editor session stores them. */
export type SessionControlNet = { settings: ControlNetSettings; images: ControlImages[] }

/**
 * ControlNet units in the style of Forge: each unit has a control image, a preprocessor, a model and its weight.
 * hasInput: an image is open, so a unit can use the editor image as its control image.
 */
export function useControlNet(
  tool: Tool,
  status: Status | undefined,
  profile: Profile | undefined,
  hasInput: boolean,
  notice: Notice
) {
  const [settings, setSettings] = useState<ControlNetSettings>(() =>
    restoreControlNet(readStorage<Partial<ControlNetSettings>>(storageKey, {}))
  )
  const [images, setImages] = useState<ControlImages[]>(emptyImages)
  const loading = useRef(Array.from({ length: unitCount }, () => 0))
  const options = controlOptions({ status: status?.controlnet, profile })
  const available = tool !== 'upscale' && Boolean(options.point && profile?.controlnetCatalog)

  const stored = useRef(true)
  useEffect(() => {
    const ok = writeStorage(storageKey, settings)
    if (!ok && stored.current) notice('Einstellungen konnten in diesem Browser nicht gespeichert werden.')
    stored.current = ok
  }, [settings, notice])

  // Builds on the latest settings, so two changes in one event both stay.
  function update(index: number, patch: Partial<ControlUnit>) {
    setSettings((current) => ({
      units: current.units.map((unit, at) => (at === index ? { ...unit, ...patch } : unit))
    }))
  }
  function setImage(index: number, patch: Partial<ControlImages>) {
    setImages((current) => current.map((entry, at) => (at === index ? { ...entry, ...patch } : entry)))
  }

  // Forge preselects the type's preprocessor and model. Thresholds go back to the new preprocessor's defaults.
  function chooseType(index: number, type: string) {
    const entry = options.types.find((item) => item.id === type)
    // Missing the type's own preprocessor: its fallback, then any other of the type. Invert only fixes line art.
    const fitting = options.preprocessors.filter((item) => entry && item.types.includes(entry.id))
    const preprocessor =
      fitting.find((item) => item.id === entry?.preprocessor) ??
      fitting.find((item) => item.fallback === entry?.preprocessor) ??
      fitting.find((item) => item.id !== 'invert')
    update(index, {
      type,
      preprocessor: preprocessor?.id ?? noPreprocessor,
      model: '',
      a: undefined,
      b: undefined,
      usePreview: false
    })
  }
  function choosePreprocessor(index: number, preprocessor: string) {
    update(index, { preprocessor, a: undefined, b: undefined, usePreview: false })
  }

  async function load(index: number, file: File) {
    const current = ++loading.current[index]
    try {
      const frame = await importImage(file)
      if (current !== loading.current[index]) return
      setImage(index, { image: { id: crypto.randomUUID(), frame, name: file.name }, preview: undefined })
      update(index, { source: 'image', usePreview: false })
    } catch (error) {
      if (current === loading.current[index]) notice(messageOf(error))
    }
  }
  function takeFrame(index: number, frame: Frame, name: string) {
    loading.current[index]++
    setImage(index, { image: { id: crypto.randomUUID(), frame, name }, preview: undefined })
    update(index, { source: 'image', usePreview: false })
  }
  function clearImage(index: number) {
    loading.current[index]++
    setImage(index, { image: undefined, preview: undefined })
    update(index, { usePreview: false })
  }
  function setPreview(index: number, preview?: ControlPreview) {
    setImage(index, { preview })
    if (!preview) update(index, { usePreview: false })
  }

  const units = settings.units.map((unit, index) => {
    const resolved = options.resolve(unit)
    const own = images[index]
    const hasImage = unit.usePreview ? Boolean(own.preview) : unit.source === 'image' ? Boolean(own.image) : hasInput
    const problem = !resolved.model
      ? 'Kein passendes ControlNet-Modell gefunden.'
      : !hasImage
        ? unit.source === 'image'
          ? 'Steuerbild fehlt.'
          : 'Zuerst ein Bild öffnen.'
        : undefined
    return { unit, index, resolved, images: own, problem, active: available && unit.on }
  })
  const active = units.filter((entry) => entry.active)
  const sessionState = useMemo<SessionControlNet>(() => ({ settings, images }), [settings, images])

  /**
   * The active units for a job. hires: a hires pass follows, so the units keep their hires option.
   * editorImage: the control image of units that use the editor image when the tool has no lined up input of its
   * own, such as Create without image to image.
   */
  function inputs(hires: boolean, editorImage?: Frame): ControlInput[] {
    return active.flatMap(({ unit, resolved, images: own, problem }) => {
      const settings = !problem && controlSettings(unit, resolved, hires)
      if (!settings) return []
      if (unit.usePreview && own.preview)
        return [{ settings, frame: own.preview.frame, resize: unit.resize, aligned: true }]
      const frame = unit.source === 'image' ? own.image?.frame : editorImage
      return [{ settings, frame, resize: unit.resize }]
    })
  }

  /**
   * Units from generation data: preprocessor by Forge's module names, model by file name. The control images are
   * not in the data, so the units keep theirs. Returns what could not be taken over.
   */
  function applyGeneration(entries: ControlNetInfo[]) {
    const skipped: string[] = []
    const stem = (file: string) => controlModelName(file).toLowerCase()
    const next = settings.units.map((unit, index): ControlUnit => {
      const entry = entries[index]
      if (!entry) return { ...unit, on: false }
      const module = entry.module.toLowerCase()
      const preprocessor =
        options.preprocessors.find(
          (item) => item.id === module || item.forge.some((name) => name.toLowerCase() === module)
        ) ?? options.preprocessors.find((item) => item.fallback === module)
      const model = options.files.find((file) => stem(file.file) === stem(entry.model))?.file
      if (!preprocessor) skipped.push('ControlNet ' + (index + 1) + ' ' + entry.module)
      if (!model) skipped.push('ControlNet ' + (index + 1) + ' ' + entry.model)
      return {
        ...unit,
        on: Boolean(model),
        type: preprocessor?.types[0] ?? allTypes,
        preprocessor: preprocessor?.id ?? noPreprocessor,
        model: model ?? '',
        weight: entry.weight ?? unit.weight,
        start: entry.start ?? 0,
        end: entry.end ?? 1,
        resize: entry.resize ?? unit.resize,
        pixelPerfect: entry.pixelPerfect ?? unit.pixelPerfect,
        resolution: entry.resolution ?? unit.resolution,
        a: entry.a,
        b: entry.b,
        hires: entry.hires ?? 'both',
        usePreview: false
      }
    })
    if (entries.length > unitCount) skipped.push('ControlNet ' + (unitCount + 1) + '+')
    setSettings({ units: next })
    return skipped
  }

  // One unit's control image and settings for its preprocessor preview, whether or not the unit is on or has a model.
  function unitInput(index: number, editorImage?: Frame): ControlInput | undefined {
    const entry = units[index]
    if (!entry) return undefined
    const settings = controlSettings({ ...entry.unit, usePreview: false }, entry.resolved, false)
    if (!settings) return undefined
    const frame = entry.unit.source === 'image' ? entry.images.image?.frame : editorImage
    if (entry.unit.source === 'image' && !frame) return undefined
    return { settings, frame, resize: entry.unit.resize }
  }

  return {
    settings,
    options,
    unitInput,
    applyGeneration,
    units,
    available,
    // The preprocessors of comfyui_controlnet_aux are missing: only core preprocessors are offered.
    auxMissing: Boolean(status?.controlnet && !status.controlnet.aux),
    active: active.length > 0,
    ready: active.every((entry) => !entry.problem),
    problem: active.find((entry) => entry.problem),
    update,
    chooseType,
    choosePreprocessor,
    load,
    takeFrame,
    clearImage,
    setPreview,
    inputs,
    sessionState,
    restore(value?: SessionControlNet) {
      loading.current = loading.current.map((count) => count + 1)
      if (value?.settings) setSettings(restoreControlNet(value.settings))
      setImages(
        Array.from({ length: unitCount }, (_, index) => {
          const entry = value?.images?.[index]
          return { image: entry?.image, preview: entry?.preview }
        })
      )
    }
  }
}

export type ControlNet = ReturnType<typeof useControlNet>
