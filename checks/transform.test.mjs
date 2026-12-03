import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cropFrame, flipFrame, rotateFrame } from '../src/image/transform.ts'

function makeFrame(w, h) {
  const pixels = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      pixels[i] = x + 1
      pixels[i + 1] = y + 1
      pixels[i + 2] = x * 10 + y
      pixels[i + 3] = 255 - x - y
    }
  }
  return { w, h, x: 0, y: 0, pixels }
}

const pixelAt = (frame, x, y) => {
  const i = (y * frame.w + x) * 4
  return Array.from(frame.pixels.subarray(i, i + 4))
}

test('cropFrame extracts the requested sub-rectangle and clamps bounds', () => {
  const src = makeFrame(4, 3)
  const cropped = cropFrame(src, { x: 1, y: 1, w: 2, h: 2 })
  assert.equal(cropped.w, 2)
  assert.equal(cropped.h, 2)
  assert.deepEqual(pixelAt(cropped, 0, 0), pixelAt(src, 1, 1))
  assert.deepEqual(pixelAt(cropped, 1, 0), pixelAt(src, 2, 1))
  assert.deepEqual(pixelAt(cropped, 0, 1), pixelAt(src, 1, 2))
  assert.deepEqual(pixelAt(cropped, 1, 1), pixelAt(src, 2, 2))

  const clamped = cropFrame(src, { x: -2, y: 2, w: 10, h: 5 })
  assert.equal(clamped.w, 4)
  assert.equal(clamped.h, 1)
  assert.deepEqual(pixelAt(clamped, 3, 0), pixelAt(src, 3, 2))
})

test('rotateFrame rotates non-square frames 90 degrees CW and CCW cleanly', () => {
  const src = makeFrame(3, 2)
  const cw = rotateFrame(src, 'cw')
  assert.equal(cw.w, 2)
  assert.equal(cw.h, 3)
  assert.deepEqual(pixelAt(cw, 0, 0), pixelAt(src, 0, 1))
  assert.deepEqual(pixelAt(cw, 1, 0), pixelAt(src, 0, 0))
  assert.deepEqual(pixelAt(cw, 0, 2), pixelAt(src, 2, 1))
  assert.deepEqual(pixelAt(cw, 1, 2), pixelAt(src, 2, 0))

  const ccw = rotateFrame(src, 'ccw')
  assert.equal(ccw.w, 2)
  assert.equal(ccw.h, 3)
  assert.deepEqual(pixelAt(ccw, 0, 0), pixelAt(src, 2, 0))
  assert.deepEqual(pixelAt(ccw, 1, 0), pixelAt(src, 2, 1))
  assert.deepEqual(pixelAt(ccw, 0, 2), pixelAt(src, 0, 0))
  assert.deepEqual(pixelAt(ccw, 1, 2), pixelAt(src, 0, 1))

  const back = rotateFrame(cw, 'ccw')
  assert.equal(back.w, src.w)
  assert.equal(back.h, src.h)
  assert.deepEqual(back.pixels, src.pixels)
})

test('flipFrame mirrors pixels horizontally and vertically', () => {
  const src = makeFrame(3, 2)
  const h = flipFrame(src, 'horizontal')
  assert.deepEqual(pixelAt(h, 0, 0), pixelAt(src, 2, 0))
  assert.deepEqual(pixelAt(h, 2, 1), pixelAt(src, 0, 1))

  const v = flipFrame(src, 'vertical')
  assert.deepEqual(pixelAt(v, 0, 0), pixelAt(src, 0, 1))
  assert.deepEqual(pixelAt(v, 2, 1), pixelAt(src, 2, 0))
})
