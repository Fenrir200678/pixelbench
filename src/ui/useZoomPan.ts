import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { clamp } from '../image/pixels.js'

/** Position of an image in its stage: offset of its top left corner and its scale. fit: it follows the stage size. */
export type ZoomView = { x: number; y: number; scale: number; fit: boolean }
type Point = { x: number; y: number }
type Box = { w: number; h: number }

const minScale = 0.02
const maxScale = 32

const fittedView = (box: Box, width: number, height: number): ZoomView => {
  const scale = Math.min(box.w / width, box.h / height)
  return { scale, x: (box.w - width * scale) / 2, y: (box.h - height * scale) / 2, fit: true }
}

/**
 * Zoom and pan for one image of width × height in a stage element: the mouse wheel zooms around the pointer,
 * dragging pans. Until then the image is fitted and follows the stage size. A zoomed view belongs to its image size,
 * so images of the same size keep it and switching between them compares the same place.
 */
export function useZoomPan(width: number, height: number) {
  const [stage, setStage] = useState<HTMLDivElement | null>(null)
  const [box, setBox] = useState<Box>()
  const [manual, setManual] = useState<{ size: string; view: ZoomView }>()
  const [drag, setDrag] = useState<{ pointer: number; from: Point; start: ZoomView }>()
  const size = width + 'x' + height
  const fitted = box && box.w > 0 && box.h > 0 && width > 0 && height > 0 ? fittedView(box, width, height) : undefined
  const view = manual?.size === size ? manual.view : fitted

  useEffect(() => {
    if (!stage) return
    const observer = new ResizeObserver(() => setBox({ w: stage.clientWidth, h: stage.clientHeight }))
    observer.observe(stage)
    return () => observer.disconnect()
  }, [stage])

  // Scale to next with the pivot, in stage pixels, staying where it is. Without a pivot, the stage center.
  function zoomTo(next: number | ((scale: number) => number), pivot?: Point) {
    setManual((current) => {
      const base = current?.size === size ? current.view : fitted
      if (!base || !box || !(base.scale > 0)) return current
      const scale = clamp(typeof next === 'function' ? next(base.scale) : next, minScale, maxScale)
      const at = pivot ?? { x: box.w / 2, y: box.h / 2 }
      const ratio = scale / base.scale
      return { size, view: { scale, x: at.x - (at.x - base.x) * ratio, y: at.y - (at.y - base.y) * ratio, fit: false } }
    })
  }

  const latestZoom = useRef(zoomTo)
  useLayoutEffect(() => {
    latestZoom.current = zoomTo
  })

  // The wheel listener must not be passive, or the page would scroll as well.
  useEffect(() => {
    if (!stage) return
    function wheel(event: WheelEvent) {
      event.preventDefault()
      const area = stage!.getBoundingClientRect()
      // Line-based wheels report lines, trackpads pixels. Both end up as a smooth factor per event.
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY
      latestZoom.current((scale) => scale * Math.exp(-delta * 0.0015), {
        x: event.clientX - area.left,
        y: event.clientY - area.top
      })
    }
    stage.addEventListener('wheel', wheel, { passive: false })
    return () => stage.removeEventListener('wheel', wheel)
  }, [stage])

  const panProps = {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (event.button !== 0 || !view) return
      event.currentTarget.setPointerCapture(event.pointerId)
      setDrag({ pointer: event.pointerId, from: { x: event.clientX, y: event.clientY }, start: view })
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      if (!drag || drag.pointer !== event.pointerId) return
      const x = drag.start.x + event.clientX - drag.from.x
      const y = drag.start.y + event.clientY - drag.from.y
      setManual({ size, view: { ...drag.start, x, y, fit: false } })
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      if (drag?.pointer === event.pointerId) setDrag(undefined)
    },
    onPointerCancel() {
      setDrag(undefined)
    },
    onLostPointerCapture() {
      setDrag(undefined)
    }
  }

  return {
    setStage,
    view,
    panProps,
    dragging: Boolean(drag),
    fit: () => setManual(undefined),
    zoomTo,
    // 100 %: one image pixel per screen pixel, around the pivot or the stage center.
    actual: (pivot?: Point) => zoomTo(1 / window.devicePixelRatio, pivot)
  }
}
