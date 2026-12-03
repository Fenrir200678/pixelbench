import type { RefObject } from 'react'
import type { TFunction } from 'i18next'
import type { GenerationInfo } from '../metadata/index.js'
import type { Viewport } from '../image/viewport.js'
import { modKey } from '../helpers/platform.js'
import { confirmDiscard, getPreferences } from '../settings/preferences.js'
import type { Notice, Tool } from '../types/editor.js'
import type { Frame, Stroke } from '../types/image.js'
import type { Bridge } from './useBridge.js'
import type { useCanvasTools } from './useCanvasTools.js'
import type { useDocument } from './useDocument.js'
import type { useInspection } from './useInspection.js'
import type { useReferences } from './useReferences.js'
import type { SendTarget } from './useSendSettings.js'
import type { useVariants } from './useVariants.js'
import type { Workflow } from './useWorkflow.js'

type Inputs = {
  tool: Tool
  canOpen: boolean
  continueInEdit: boolean
  viewRef: RefObject<Viewport | null>
  bridge: Bridge
  document: ReturnType<typeof useDocument>
  workflow: Workflow
  tools: ReturnType<typeof useCanvasTools>
  references: ReturnType<typeof useReferences>
  variants: ReturnType<typeof useVariants>
  inspection: ReturnType<typeof useInspection>
  changeTool: (next: Tool) => void
  chooseTool: (next: Tool) => void
  sendSettings: (info: GenerationInfo, target: SendTarget) => void
  notice: Notice
  t: TFunction
}

/** Workspace lifecycle actions: opening/dropping/closing images, adopting variants, and history travel. */
export function useWorkspaceActions({
  tool,
  canOpen,
  continueInEdit,
  viewRef,
  bridge,
  document,
  workflow,
  tools,
  references,
  variants,
  inspection,
  changeTool,
  chooseTool,
  sendSettings,
  notice,
  t
}: Inputs) {
  const { work } = document
  const candidate = variants.selected
  const canNew = canOpen && (Boolean(work) || tool !== 'create' || variants.items.length > 0)

  function openDocument(file: File) {
    return document.open(file, (previous, importTool) => {
      // Opening an image in Create uses it as the Img2Img template.
      if (importTool === 'create') workflow.toggleTemplate(true)
      bridge.closeSession()
      variants.dispatch({ type: 'clear' })
      tools.resetForDocument()
      references.reset()
      inspection.clear()
      if (previous) {
        // Preferences may have changed while decoding the image.
        if (!getPreferences().keepPrompts) workflow.resetPrompts()
        workflow.resetFrameRatios()
      }
    })
  }

  // Opening replaces the variants, so a file that was only inspected asks first.
  async function openFile(file: File) {
    if (!canOpen) return false
    if (variants.items.length && !confirmDiscard(t('Das Bild öffnen? Die Varianten werden dabei gelöscht.')))
      return false
    return openDocument(file)
  }

  // A file dropped on the canvas always opens. Extras reads generation data from its own drop field.
  function dropFile(file: File) {
    if (canOpen) void openDocument(file)
  }

  // Edit and Inpaint need the inspected image as the open one. Create only takes the settings.
  async function sendMetadata(target: SendTarget) {
    const inspected = inspection.inspected
    if (!inspected?.info) return
    if (target !== 'create' && !(await openFile(inspected.file))) return
    sendSettings(inspected.info, target)
  }

  // New image: close the document, clear the variants and start over in Erstellen.
  function newImage() {
    // Unexported document changes ask in close(). Otherwise ask once before variants are lost.
    if (
      !document.dirty &&
      variants.items.length &&
      !confirmDiscard(t('Neues Bild beginnen? Die Varianten werden dabei gelöscht.'))
    )
      return
    if (!document.close()) return
    workflow.toggleTemplate(false)
    variants.dispatch({ type: 'clear' })
    chooseTool('create')
    tools.setPan(false)
    notice('Neues Bild. Beschreibe es rechts im Prompt.', true)
  }

  function travel(direction: 'undo' | 'redo') {
    if (!document.travel(direction)) return
    variants.deselect()
    notice()
  }

  // strokes: a detailer segmentation. It continues in Ersetzen, where it is the mask.
  function adoptCreated(frame: Frame, strokes?: Stroke[]) {
    if (
      work &&
      !confirmDiscard(
        t('Das geöffnete Bild durch das erstellte Bild ersetzen? {{mod}}+Z stellt es wieder her.', { mod: modKey(t) })
      )
    )
      return
    document.adopt(frame, strokes)
    variants.deselect()
    if (strokes?.length) changeTool('inpaint')
    else if (continueInEdit) changeTool('edit')
    tools.setPan(false)
    tools.setShowMask(true)
    requestAnimationFrame(() => viewRef.current?.fit(frame))
    notice(
      strokes?.length
        ? 'Bild übernommen. Die Segmentierungsmaske ist unter „Ersetzen“ gesetzt.'
        : continueInEdit
          ? 'Bild übernommen. Weiter mit Ändern, Ersetzen oder Erweitern.'
          : 'Bild übernommen.',
      true
    )
  }

  const removeVariant = (targetIndex?: number) => {
    if (targetIndex !== undefined) return variants.dispatch({ type: 'remove', index: targetIndex })
    if (candidate || !document.created || !work) return variants.dispatch({ type: 'remove' })
    if (!confirmDiscard(t('Das erstellte Quellbild löschen?'))) return
    document.close(true)
    workflow.toggleTemplate(false)
    chooseTool('create')
    notice()
  }

  return { canNew, openDocument, openFile, dropFile, sendMetadata, newImage, travel, adoptCreated, removeVariant }
}
