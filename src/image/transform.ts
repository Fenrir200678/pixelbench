import type { Frame, Rect } from '../types/image.js'

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))

/** Returns a cropped copy of the frame clamped to its pixel bounds. */
export function cropFrame(frame: Frame, rect: Rect): Frame {
  const x = clamp(Math.round(rect.x), 0, frame.w - 1)
  const y = clamp(Math.round(rect.y), 0, frame.h - 1)
  const w = clamp(Math.round(rect.x + rect.w) - x, 1, frame.w - x)
  const h = clamp(Math.round(rect.y + rect.h) - y, 1, frame.h - y)
  const pixels = new Uint8ClampedArray(w * h * 4)
  for (let row = 0; row < h; row++) {
    const start = ((y + row) * frame.w + x) * 4
    pixels.set(frame.pixels.subarray(start, start + w * 4), row * w * 4)
  }
  return { w, h, x: 0, y: 0, pixels }
}

/** Rotates a frame 90 degrees clockwise or counter-clockwise. */
export function rotateFrame(frame: Frame, direction: 'cw' | 'ccw'): Frame {
  const { w, h, pixels: src } = frame
  const nextW = h
  const nextH = w
  const pixels = new Uint8ClampedArray(nextW * nextH * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dstX = direction === 'cw' ? h - 1 - y : y
      const dstY = direction === 'cw' ? x : w - 1 - x
      const si = (y * w + x) * 4
      const di = (dstY * nextW + dstX) * 4
      pixels[di] = src[si]
      pixels[di + 1] = src[si + 1]
      pixels[di + 2] = src[si + 2]
      pixels[di + 3] = src[si + 3]
    }
  }
  return { w: nextW, h: nextH, x: 0, y: 0, pixels }
}

/** Mirrors a frame horizontally or vertically. */
export function flipFrame(frame: Frame, axis: 'horizontal' | 'vertical'): Frame {
  const { w, h, pixels: src } = frame
  const pixels = new Uint8ClampedArray(w * h * 4)
  if (axis === 'vertical') {
    for (let y = 0; y < h; y++) {
      const start = (h - 1 - y) * w * 4
      pixels.set(src.subarray(start, start + w * 4), y * w * 4)
    }
    return { w, h, x: 0, y: 0, pixels }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = (y * w + (w - 1 - x)) * 4
      const di = (y * w + x) * 4
      pixels[di] = src[si]
      pixels[di + 1] = src[si + 1]
      pixels[di + 2] = src[si + 2]
      pixels[di + 3] = src[si + 3]
    }
  }
  return { w, h, x: 0, y: 0, pixels }
}
