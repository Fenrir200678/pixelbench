import { useLayoutEffect, useRef } from 'react'
import i18n, { type TFunction } from 'i18next'
import { api } from '../api/client.js'
import { detailStage, type DetailBase } from '../editor/detailer.js'
import { rememberGeneration } from '../editor/frameInfo.js'
import { prepare, type Request, type Variant } from '../editor/generation.js'
import { backgroundStage, faceSwapStage, hiresJob, previewCanvas, sameRender } from '../editor/stages.js'
import { scaledSize } from '../editor/upscale.js'
import { asBase64, frameFromRawResponse } from '../image/files.js'
import type { Mask } from '../image/mask.js'
import { maskIntersects } from '../image/pixels.js'
import type { RunOutcome } from '../settings/notify.js'
import { recordPrompt } from '../settings/promptHistory.js'
import type { Profile } from '../types/api.js'
import type { Notice, Tool } from '../types/editor.js'
import type { Frame, ReferenceImage } from '../types/image.js'
import type { Bridge } from './useBridge.js'
import type { ControlNet } from './useControlNet.js'
import type { useDocument } from './useDocument.js'
import type { Detailer } from './useDetailer.js'
import type { FaceSwap } from './useFaceSwap.js'
import { useMaskHelper } from './useMaskHelper.js'
import { restorationStages, useRestoration } from './useRestoration.js'
import { jobStage, useGeneration } from './useGeneration.js'
import type { useVariants } from './useVariants.js'
import type { Workflow } from './useWorkflow.js'
import { useBackgroundRemoval } from './useBackgroundRemoval.js'

type Inputs = {
  tool: Tool
  bridge: Bridge
  document: Pick<ReturnType<typeof useDocument>, 'work' | 'drawing' | 'importing' | 'mask' | 'commit'>
  workflow: Workflow
  detailer: Detailer
  faceSwap: FaceSwap
  controlnet: ControlNet
  variants: ReturnType<typeof useVariants>
  maskData?: ReturnType<Mask['get']>
  references: ReferenceImage[]
  notice: Notice
  onRunEnd?: (outcome: RunOutcome) => void
  t: TFunction
}

export function useEditorGeneration({
  tool,
  bridge,
  document,
  workflow,
  detailer,
  faceSwap,
  controlnet,
  variants,
  maskData,
  references,
  notice,
  onRunEnd,
  t
}: Inputs) {
  const { status, serverAction } = bridge
  const { work, drawing } = document
  const image = work?.image
  const candidate = variants.selected
  const create = tool === 'create'
  const upscaling = tool === 'upscale'
  const { profile, measurement, crop, template } = workflow
  const generation = useGeneration(
    bridge.session,
    (variant) => {
      rememberGeneration(variant.frame, variant.prepared.request)
      variants.dispatch({ type: 'add', variant })
    },
    notice,
    bridge.refresh,
    onRunEnd
  )

  const modelsReady = Boolean(profile && workflow.ready(profile, workflow.choices))
  const areaReady = create
    ? true
    : upscaling
      ? Boolean(work)
      : tool === 'inpaint'
        ? Boolean(image && crop && maskData?.box && maskIntersects(maskData.alpha, image.w, maskData.box, crop))
        : tool === 'edit' || Boolean(work && Object.values(work.margins).some((n) => n > 0))
  const jobBlocked = Boolean(serverAction || generation.running || document.importing || status?.state !== 'ready')
  const canRun =
    !jobBlocked &&
    Boolean(
      measurement &&
      (workflow.prompt.trim() || upscaling) &&
      modelsReady &&
      workflow.lorasReady &&
      areaReady &&
      workflow.hiresRunnable &&
      (!upscaling || workflow.upscaleRunnable) &&
      controlnet.ready
    )
  const canReplayVariant = (variant: Variant) => {
    if (jobBlocked) return false
    const item = status?.profiles.find((p) => p.id === variant.prepared.request.profile)
    const models = variant.prepared.request.models
    return Boolean(item?.ready && (!models || workflow.ready(item, models)))
  }
  const replayProfile = status?.profiles.find((item) => item.id === candidate?.prepared.request.profile)
  const replayModels = candidate?.prepared.request.models
  const canReplay = Boolean(candidate && canReplayVariant(candidate))
  // Quick hires fix: a created variant is enlarged with its own profile, prompt, seed and LoRAs.
  const hiresCapable = (item: Profile | undefined, source: Frame | undefined): item is Profile =>
    Boolean(
      source && item?.ready && item.img2img && item.tools.includes('upscale') && workflow.hiresFor([source.w, source.h])
    )
  const quickRequest = candidate?.prepared.request.tool === 'create' ? candidate.prepared.request : undefined
  const quickProfile = quickRequest && status?.profiles.find((item) => item.id === quickRequest.profile)
  const canQuickUpscale = !jobBlocked && hiresCapable(quickProfile, candidate?.frame)
  // The toolbar button shows the scale factor; a target size is shown as the factor it works out to.
  const { scale } = workflow.hires
  const hiresFactor =
    scale.mode === 'by' || !candidate
      ? scale.factor
      : scaledSize([candidate.frame.w, candidate.frame.h], scale)[0] / candidate.frame.w
  const hiresLabel = t('Hires-Fix {{factor}}×', {
    factor: hiresFactor.toLocaleString(i18n.language, { maximumFractionDigits: 2 })
  })
  // The same detail pass on the open image, with the current profile, prompt and LoRAs.
  const canHiresImage = !jobBlocked && hiresCapable(profile, work?.image) && modelsReady && workflow.lorasReady
  const runTitle = !modelsReady
    ? t('Workflow und Modellauswahl prüfen')
    : !work && !create
      ? t('Zuerst ein Bild öffnen')
      : !areaReady
        ? tool === 'inpaint'
          ? maskData?.box
            ? t('Markiere einen Bereich innerhalb des Generierungsrahmens.')
            : t('Einen Bereich markieren')
          : t('Den Zielrahmen erweitern')
        : controlnet.problem
          ? t('ControlNet {{unit}}: {{problem}}', {
              unit: controlnet.problem.index + 1,
              problem: t(controlnet.problem.problem ?? '')
            })
          : ''

  function currentRenderInputs(profile: Profile, seed = workflow.seed()) {
    return {
      profile,
      prompt: workflow.prompt.trim(),
      negative: profile.negative ? workflow.negative.trim() : '',
      seed,
      parameters: workflow.parameters,
      models: workflow.choices,
      loras: workflow.activeLoras
    }
  }

  // A hires fix on an existing image: the variant's or the document's pixels, enlarged and re-rendered.
  function buildHiresJob(
    source: Frame,
    request: Pick<Request, 'prompt' | 'negative' | 'seed' | 'parameters' | 'models' | 'loras' | 'controlnets'>,
    sourceProfile: Profile
  ) {
    const hires = workflow.hiresFor([source.w, source.h])
    if (!hires) return undefined
    const parameters = workflow.hiresParameters(sourceProfile, request.parameters)
    return hiresJob({ source, request, profile: sourceProfile, hires, parameters })
  }

  function runHires(...args: Parameters<typeof buildHiresJob>) {
    const job = buildHiresJob(...args)
    if (job) void generation.run([jobStage(() => job)])
  }

  // Detailer with the given render inputs and its own sampling on top. source: a fixed image, otherwise the run's last
  // variant.
  function detailStages(base: Omit<DetailBase, 'upscaler'> | undefined, source?: Frame) {
    const { detector, settings } = detailer
    if (!detector || !base) return []
    const parameters = detailer.parametersFor(base.profile, base.parameters)
    // ControlNet guides each detail crop, with the same crop of its control image.
    const controls = base.profile.id === profile?.id ? controlnet.inputs(false) : []
    return [detailStage(settings, { ...base, parameters, upscaler: detailer.upscaler, controls }, detector, source)]
  }
  // The detailer on the shown image: the selected variant or the open image.
  const detailSource = candidate?.frame ?? work?.image
  const canDetailImage =
    !jobBlocked &&
    detailer.available &&
    Boolean(
      detailer.detector &&
      detailSource &&
      profile?.ready &&
      modelsReady &&
      workflow.lorasReady &&
      (detailer.settings.prompt.trim() || workflow.prompt.trim())
    )

  function detailImage() {
    if (!canDetailImage || !detailSource || !profile) return
    void generation.run(detailStages(currentRenderInputs(profile), detailSource))
  }

  // Quick detailer on the selected variant. A created variant keeps its own profile, prompt, seed and LoRAs, as with
  // the quick hires fix. Other variants use the current inputs.
  const quickDetailProfile =
    quickProfile?.ready && quickProfile.img2img && (!replayModels || workflow.ready(quickProfile, replayModels))
      ? quickProfile
      : undefined
  const canQuickDetail =
    !jobBlocked &&
    detailer.available &&
    Boolean(
      detailer.detector &&
      candidate &&
      (quickRequest && quickDetailProfile
        ? detailer.settings.prompt.trim() || quickRequest.prompt.trim()
        : canDetailImage)
    )

  function quickDetail() {
    if (!canQuickDetail || !candidate) return
    const base =
      quickRequest && quickDetailProfile
        ? {
            profile: quickDetailProfile,
            prompt: quickRequest.prompt,
            negative: quickRequest.negative,
            seed: quickRequest.seed,
            parameters: quickRequest.parameters,
            models: quickRequest.models ?? {},
            loras: quickRequest.loras
          }
        : profile && currentRenderInputs(profile)
    void generation.run(detailStages(base, candidate.frame))
  }
  const terms = detailer.target
  const quickDetailLabel = terms ? t('Detailer · {{terms}}', { terms }) : t('Detailer')

  // Background removal in Extras, on the same shown image as the detailer. The whole image keeps its size.
  const background = useBackgroundRemoval(status, notice)
  const canRemoveBackground = !jobBlocked && background.ready && Boolean(detailSource)
  // Inpaint's mask helper shares BiRefNet with the background removal.
  const maskHelper = useMaskHelper({ status, document, background, run: generation.run, blocked: jobBlocked, notice })

  function removeBackground() {
    const source = detailSource
    const removal = background.profile
    if (!canRemoveBackground || !source || !removal) return
    void generation.run([backgroundStage(source, removal, background.models, background.keepMask)])
  }

  // Photo restoration in Extras: repair with the Restore LoRA, then colorize, each a pass over the whole image.
  const restoration = useRestoration(status, workflow.savedModels, notice)
  const canRestore = !jobBlocked && restoration.ready && restoration.hasSteps && Boolean(detailSource)

  function restore() {
    if (canRestore) void generation.run(restorationStages(restoration, detailSource))
  }

  const swapStages = () => (faceSwap.active ? [faceSwapStage(faceSwap)] : [])
  const canFaceSwapImage = !jobBlocked && faceSwap.available && faceSwap.ready && Boolean(detailSource)

  function faceSwapImage() {
    if (canFaceSwapImage && detailSource) void generation.run([faceSwapStage(faceSwap, detailSource)])
  }

  function quickUpscale() {
    if (candidate && quickRequest && quickProfile && canQuickUpscale)
      runHires(candidate.frame, quickRequest, quickProfile)
  }

  function hiresImage() {
    if (!work || !profile || !canHiresImage) return
    runHires(work.image, currentRenderInputs(profile), profile)
  }

  // Only prompts that reach a generation go to the history, not every edit while typing.
  function rememberPrompt(profile: Profile) {
    recordPrompt(workflow.prompt.trim(), profile.negative ? workflow.negative.trim() : '', tool)
  }

  function run(replay?: Variant) {
    if (replay) {
      if (canReplayVariant(replay)) void generation.run([jobStage(() => replay.prepared)])
      return
    }
    if (!canRun || !profile || !measurement) return
    const count = upscaling ? 1 : workflow.batchCount
    const seeds =
      workflow.prefs.seedMode === 'fixed'
        ? (() => {
            const base = workflow.seed()
            return Array.from({ length: count }, (_, i) => base + i)
          })()
        : Array.from({ length: count }, () => workflow.seed())

    if (create) {
      rememberPrompt(profile)
      // With the hires fix, the rendered variant is enlarged in a second job with the same request.
      const hires = workflow.hiresActive
      // Without image to image, units that use the editor image take the open image, fitted to the output.
      const controls = controlnet.inputs(hires, template ? undefined : work?.image)
      const runs = seeds.map((seed) => {
        const inputs = {
          ...currentRenderInputs(profile, seed),
          controls,
          source: template,
          strength: workflow.prefs.strength,
          colorMatch: template && workflow.colorMatchAvailable ? Number(workflow.prefs.colorMatch) || 0 : 0,
          crop: measurement.crop,
          target: measurement.target,
          size: measurement.effective,
          edge: 0,
          tool,
          // Older saved settings stored a checkbox: true becomes the recommended strength 1.
          variance: workflow.varianceAvailable ? Number(workflow.prefs.variance) || 0 : 0
        }
        // A variant with exactly these inputs already exists, typically after locking its seed: only upscale it.
        const rendered =
          hires && !controls.length
            ? [candidate, ...[...variants.items].reverse()].find((item) => item && sameRender(item, inputs))
            : undefined
        const reuse = rendered && buildHiresJob(rendered.frame, rendered.prepared.request, profile)
        // The detailer follows the render and the hires fix, with the same prompt, seed and LoRAs.
        const detail = detailer.active ? detailStages(inputs) : []
        if (reuse) return [jobStage(() => reuse), ...detail, ...swapStages()]
        const upscale = jobStage(
          (variant) => variant && buildHiresJob(variant.frame, variant.prepared.request, profile)
        )
        return [jobStage(() => prepare(inputs)), ...(hires ? [upscale] : []), ...detail, ...swapStages()]
      })
      void generation.runBatch(runs)
      return
    }
    if (!work) return
    if (upscaling) {
      void generation.run([
        jobStage(() =>
          prepare({
            source: work.image,
            crop: measurement.crop,
            target: measurement.target,
            size: measurement.effective,
            edge: 0,
            tool,
            profile,
            prompt: '',
            negative: '',
            seed: 0,
            parameters: {},
            models: {},
            upscaler: workflow.upscale.upscaler,
            superResolution: workflow.superResolutionRequest
          })
        )
      ])
      return
    }
    rememberPrompt(profile)
    const { editFeather, feather, transition, inpaintColorMatch, outpaintColorMatch } = workflow.prefs
    const edge = { edit: editFeather, inpaint: feather, outpaint: transition }[tool]
    const colorMatch = { edit: 0, inpaint: inpaintColorMatch, outpaint: outpaintColorMatch }[tool]
    const runs = seeds.map((seed) => [
      jobStage(() =>
        prepare({
          ...currentRenderInputs(profile, seed),
          source: work.image,
          crop: measurement.crop,
          target: measurement.target,
          size: measurement.effective,
          brushMask: maskData?.alpha,
          drawing: work.drawing?.length ? drawing : undefined,
          edge,
          tool,
          colorMatch: workflow.colorMatchAvailable ? Number(colorMatch) || 0 : 0,
          references: references.slice(0, profile.referenceLimit ?? 1).map((item) => item.frame),
          controls: controlnet.inputs(false)
        })
      ),
      ...swapStages()
    ])
    void generation.runBatch(runs)
  }

  const canPreviewControl = !jobBlocked && Boolean(measurement)
  const latestControlNet = useRef(controlnet)
  useLayoutEffect(() => {
    latestControlNet.current = controlnet
  })

  function previewControl(index: number) {
    const entry = controlnet.units[index]
    const preprocessor = entry?.resolved.preprocessor
    const control = controlnet.unitInput(index, create && !template ? work?.image : undefined)
    if (!canPreviewControl || !entry || !preprocessor?.node || !measurement) return
    const image = control && previewCanvas({ control, tool, create, template, work, measurement })
    if (!image) {
      notice(entry.unit.source === 'image' ? 'Steuerbild fehlt.' : 'Zuerst ein Bild öffnen.')
      return
    }
    const { a, b, pixelPerfect, resolution } = control.settings
    const expectedSource = entry.unit.source
    const expectedImageId = entry.images.image?.id
    const expectedPreprocessorId = preprocessor.id
    void generation.run([
      async (runner) => {
        const done = await runner.job({
          tool: 'preprocess',
          image: await asBase64(image),
          preprocessor: expectedPreprocessorId,
          pixelPerfect,
          resolution,
          a,
          b,
          size: measurement.effective
        })
        if (!done) return undefined
        try {
          const frame = await frameFromRawResponse(await fetch(done.path + '/image?raw=1'))
          const current = latestControlNet.current.units[index]
          if (
            current &&
            current.unit.source === expectedSource &&
            current.images.image?.id === expectedImageId &&
            current.resolved.preprocessor?.id === expectedPreprocessorId
          ) {
            latestControlNet.current.setPreview(index, { frame, preprocessor: expectedPreprocessorId })
          }
        } finally {
          await api(done.path + '/release', {}).catch(() => {})
        }
        return undefined
      }
    ])
  }

  return {
    generation,
    jobBlocked,
    canPreviewControl,
    previewControl,
    canRun,
    runTitle,
    replayProfile,
    canReplay,
    canReplayVariant,
    variantUpscale: quickRequest ? { label: hiresLabel, disabled: !canQuickUpscale, run: quickUpscale } : undefined,
    variantDetail:
      detailer.available && detailer.detector
        ? { label: quickDetailLabel, disabled: !canQuickDetail, run: quickDetail }
        : undefined,
    canHiresImage,
    hiresImage,
    canDetailImage,
    detailImage,
    canFaceSwapImage,
    faceSwapImage,
    background: { ...background, canRun: canRemoveBackground, run: removeBackground },
    restoration: { ...restoration, canRun: canRestore, run: restore },
    maskHelper,
    run
  }
}
