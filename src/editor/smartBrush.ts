import type { Point } from '../types/image.js'

// The smart brush in Inpaint: a rough stroke tells SAM3 which object is meant, and its mask replaces the stroke.
// More points than this add little, since SAM3 segments one object and the points only show it which. Points near an
// edge can land on a neighbor, and SAM3 then adds a small patch around each of them.
const maxPoints = 8

/** Points spread evenly along a stroke, inside the image and without repeats. */
export function strokePoints(points: Point[], w: number, h: number) {
  const step = Math.max(1, (points.length - 1) / (maxPoints - 1))
  const picked = new Map<string, { x: number; y: number }>()
  for (let i = 0; i < points.length && picked.size < maxPoints; i += step) {
    const point = points[Math.round(i)]
    const x = Math.min(w - 1, Math.max(0, Math.round(point.x)))
    const y = Math.min(h - 1, Math.max(0, Math.round(point.y)))
    picked.set(x + ',' + y, { x, y })
  }
  return [...picked.values()]
}
