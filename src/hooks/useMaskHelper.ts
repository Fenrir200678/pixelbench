import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api } from '../api/client.js'
import { samMasks } from '../editor/detailer.js'
import { prepare } from '../editor/generation.js'
import { growRange, type MaskMode, type MaskTarget } from '../editor/maskHelper.js'
import { strokePoints } from '../editor/smartBrush.js'
import { readStorage, writeStorage } from '../helpers/storage.js'
import { frameFromRawResponse } from '../image/files.js'
import { Mask, maskStroke } from '../image/mask.js'
import { combineMask, invertMask, keepMainAreas, unionMask } from '../image/pixels.js'
import type { Status } from '../types/api.js'
import type { Notice, Work } from '../types/editor.js'
import type { Frame, Stroke } from '../types/image.js'
import type { useBackgroundRemoval } from './useBackgroundRemoval.js'
import type { Runner, Stage } from './useGeneration.js'

const storageKey = 'pixelbench-mask-helper-v1'
// mode: how a found area joins the painted mask. grow: pixels added around it. terms: the last typed search.
// smart: the mask brush snaps to the object under each stroke.
type MaskHelperSettings = { mode: MaskMode; grow: number; terms: string; smart: boolean }
const initialSettings: MaskHelperSettings = { mode: 'replace', grow: 8, terms: '', smart: false }
// SAM3 settings for masks: every match counts, as many as the detection allows.
const samLimit = 8
const samThreshold = 0.4

type Inputs = {
  status?: Status
  document: { work?: Work; mask?: Mask; commit: (work: Work) => void }
  background: ReturnType<typeof useBackgroundRemoval>
  run: (stages: Stage[]) => Promise<void>
  blocked: boolean
  notice: Notice
}

/** Mask helper in Inpaint: masks from SAM3 terms or BiRefNet's subject, joined with the painted mask. */
export function useMaskHelper({ status, document, background, run, blocked, notice }: Inputs) {
  const [settings, setSettings] = useState<MaskHelperSettings>(() => ({
    ...initialSettings,
    ...readStorage<Partial<MaskHelperSettings>>(storageKey, {})
  }))
  // The document can change while a job runs. The result goes onto the latest state of the same image.
  const latest = useRef(document)
  useLayoutEffect(() => {
    latest.current = document
  })
  const checkpoint = status?.detectors?.[0]
  const growValue = Math.min(growRange[1], Math.max(growRange[0], Number(settings.grow) || 0))
  const work = document.work

  const stored = useRef(true)
  useEffect(() => {
    const ok = writeStorage(storageKey, settings)
    if (!ok && stored.current) notice('Einstellungen konnten in diesem Browser nicht gespeichert werden.')
    stored.current = ok
  }, [settings, notice])

  function update(patch: Partial<MaskHelperSettings>) {
    setSettings((current) => ({ ...current, ...patch }))
  }

  // Writes a mask as one painted stroke, so the brush and eraser keep working on it and undo restores the last one.
  function apply(image: Frame, alpha: Uint8ClampedArray) {
    const current = latest.current.work
    if (!current || current.image !== image) {
      notice('Das Bild hat sich geändert. Die Maske wurde nicht übernommen.')
      return
    }
    const strokes = alpha.some(Boolean) ? [maskStroke(alpha, image.w, image.h)] : []
    latest.current.commit({ ...current, strokes })
  }

  // BiRefNet cuts out the subject. Its alpha channel is the subject mask.
  async function subjectMask(runner: Runner, image: Frame) {
    if (!background.profile) return undefined
    const crop = { x: 0, y: 0, w: image.w, h: image.h }
    const prepared = await prepare({
      source: image,
      crop,
      target: { ...crop, x: image.x, y: image.y },
      size: [image.w, image.h],
      edge: 0,
      tool: 'upscale',
      profile: background.profile,
      prompt: '',
      negative: '',
      seed: 0,
      parameters: {},
      models: background.models
    })
    const done = await runner.job(prepared.request)
    if (!done) return undefined
    try {
      const cut = await frameFromRawResponse(await fetch(done.path + '/image?raw=1'))
      if (cut.w !== image.w || cut.h !== image.h) throw new Error('Die Motivmaske passt nicht zum Bild.')
      const alpha = new Uint8ClampedArray(cut.w * cut.h)
      for (let i = 0; i < alpha.length; i++) alpha[i] = cut.pixels[i * 4 + 3]
      return alpha
    } finally {
      await api(done.path + '/release', {}).catch(() => {})
    }
  }

  async function find(runner: Runner, image: Frame, target: MaskTarget) {
    if (target.kind !== 'terms') {
      const subject = await subjectMask(runner, image)
      return subject && (target.kind === 'background' ? invertMask(subject) : subject)
    }
    if (!checkpoint) return undefined
    const found = await samMasks(runner, image, {
      terms: target.terms,
      limit: samLimit,
      threshold: samThreshold,
      checkpoint
    })
    return found && unionMask(found.masks, image.w * image.h)
  }

  function mask(target: MaskTarget) {
    const image = work?.image
    if (!image || blocked) return
    const { mode } = settings
    const grow = growValue
    void run([
      async (runner) => {
        const found = await find(runner, image, target)
        if (!found) return undefined
        if (!found.some(Boolean)) {
          notice('Nichts gefunden. Einen anderen Begriff versuchen.', true)
          return undefined
        }
        const current = latest.current.mask?.get().alpha ?? new Uint8ClampedArray(image.w * image.h)
        apply(image, combineMask(current, found, image.w, image.h, mode, grow))
        return undefined
      }
    ])
  }

  // Smart brush: the stroke was painted as usual. SAM3 finds the object under it, and the object's mask takes the
  // stroke's place: added for the brush, cut out for the eraser. Strokes painted meanwhile stay on top.
  function snap(stroke: Stroke, before: Stroke[]) {
    const image = work?.image
    if (!image || !checkpoint || !stroke.points.length) return
    if (blocked) {
      notice('Der Smart-Pinsel wartet nicht auf laufende Jobs. Der Strich bleibt, wie er ist.', true)
      return
    }
    const points = strokePoints(stroke.points, image.w, image.h)
    const grow = growValue
    void run([
      async (runner) => {
        const found = await samMasks(runner, image, { points, checkpoint })
        const object = found && keepMainAreas(unionMask(found.masks, image.w * image.h), image.w, image.h)
        const current = latest.current.work
        const index = current?.image === image ? current.strokes.indexOf(stroke) : -1
        if (!object || !current || index < 0) return undefined
        if (!object.some(Boolean)) {
          notice('Kein Objekt unter dem Strich erkannt. Der Strich bleibt, wie er ist.', true)
          return undefined
        }
        const base = new Mask(image.w, image.h, before).get().alpha
        const alpha = combineMask(base, object, image.w, image.h, stroke.erase ? 'subtract' : 'add', grow)
        const after = current.strokes.slice(index + 1)
        const strokes = [...(alpha.some(Boolean) ? [maskStroke(alpha, image.w, image.h)] : []), ...after]
        latest.current.commit({ ...current, strokes })
        return undefined
      }
    ])
  }

  // Inverting needs no job: it flips the painted mask, so the area around a selection becomes the mask.
  function invert() {
    const image = work?.image
    const alpha = document.mask?.get().alpha
    if (image && alpha) apply(image, invertMask(alpha))
  }

  return {
    settings: { ...settings, grow: growValue },
    update,
    mask,
    invert,
    snap,
    // The smart brush needs a SAM3 checkpoint, as the text terms do.
    smart: settings.smart && Boolean(checkpoint),
    ready: Boolean(work) && !blocked,
    // Subject and background need BiRefNet, text terms need a SAM3 checkpoint.
    subjectReady: background.ready,
    termsReady: Boolean(checkpoint),
    hasImage: Boolean(work)
  }
}

export type MaskHelper = ReturnType<typeof useMaskHelper>
