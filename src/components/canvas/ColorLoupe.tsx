import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { hexAt } from '../../image/pixels.js'
import type { Viewport } from '../../image/viewport.js'
import type { Frame, Point } from '../../types/image.js'

// Pixels shown on each side of the center pixel, and the size of one magnified pixel.
const RADIUS = 5
const CELL = 14
const SIZE = (RADIUS * 2 + 1) * CELL

type Props = {
  viewRef: RefObject<Viewport | null>
  /** The image to sample. The loupe is inactive without one. */
  image?: Frame
}

/** A magnifier with a crosshair that follows the cursor while Shift is held, like the native eyedropper. */
export function ColorLoupe({ viewRef, image }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const latestCursor = useRef<{ at: Point; world: Point } | undefined>(undefined)
  const [shift, setShift] = useState(false)
  const [cursor, setCursor] = useState<{ at: Point; world: Point }>()
  const active = Boolean(image)

  useEffect(() => {
    const element = viewRef.current?.element
    if (!active || !element) return
    const key = (event: KeyboardEvent) => {
      setShift(event.shiftKey)
      if (event.shiftKey && latestCursor.current) setCursor(latestCursor.current)
    }
    const move = (event: PointerEvent) => {
      const view = viewRef.current
      if (!view) return
      const at = view.point(event)
      const next = { at, world: view.world(at) }
      latestCursor.current = next
      setShift(event.shiftKey)
      if (event.shiftKey) setCursor(next)
    }
    const leave = () => {
      latestCursor.current = undefined
      setCursor(undefined)
    }
    const reset = () => setShift(false)
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', key)
    window.addEventListener('blur', reset)
    element.addEventListener('pointermove', move)
    element.addEventListener('pointerleave', leave)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', key)
      window.removeEventListener('blur', reset)
      element.removeEventListener('pointermove', move)
      element.removeEventListener('pointerleave', leave)
      latestCursor.current = undefined
      setShift(false)
      setCursor(undefined)
    }
  }, [viewRef, active])

  const { at, world } = shift && cursor ? cursor : { at: undefined, world: undefined }
  const hasWorld = Boolean(world)
  const cx = world && image ? Math.floor(world.x - image.x) : 0
  const cy = world && image ? Math.floor(world.y - image.y) : 0
  const hex = image && world ? hexAt(image, cx, cy) : undefined

  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || !image || !hasWorld) return
    ctx.clearRect(0, 0, SIZE, SIZE)
    for (let dy = -RADIUS; dy <= RADIUS; dy++) {
      for (let dx = -RADIUS; dx <= RADIUS; dx++) {
        ctx.fillStyle = hexAt(image, cx + dx, cy + dy) ?? '#1a1a1a'
        ctx.fillRect((dx + RADIUS) * CELL, (dy + RADIUS) * CELL, CELL, CELL)
      }
    }
    // A faint grid separates the magnified pixels.
    ctx.lineWidth = 1
    ctx.strokeStyle = 'rgba(128, 128, 128, 0.45)'
    ctx.beginPath()
    for (let i = 1; i < RADIUS * 2 + 1; i++) {
      ctx.moveTo(i * CELL + 0.5, 0)
      ctx.lineTo(i * CELL + 0.5, SIZE)
      ctx.moveTo(0, i * CELL + 0.5)
      ctx.lineTo(SIZE, i * CELL + 0.5)
    }
    ctx.stroke()
    // Crosshair around the center pixel: a dark and a light outline stay visible on any color.
    const mid = RADIUS * CELL
    ctx.lineWidth = 1
    ctx.strokeStyle = '#000'
    ctx.strokeRect(mid + 0.5, mid + 0.5, CELL - 1, CELL - 1)
    ctx.strokeStyle = '#fff'
    ctx.strokeRect(mid + 1.5, mid + 1.5, CELL - 3, CELL - 3)
  }, [image, cx, cy, hasWorld])

  if (!image || !world || !at) return null
  return (
    <div className="color-loupe" style={{ left: at.x, top: at.y }} aria-hidden="true">
      <canvas ref={canvas} width={SIZE} height={SIZE} />
      <span>{hex ?? '—'}</span>
    </div>
  )
}
