import { test } from 'node:test'
import assert from 'node:assert/strict'
import { maskPresets } from '../src/editor/maskHelper.ts'
import { strokePoints } from '../src/editor/smartBrush.ts'
import { binary, combineMask, invertMask, keepMainAreas, unionMask } from '../src/image/pixels.ts'

// A 4 × 1 strip: the painted mask covers the left half, the found area the middle two pixels.
const painted = Uint8ClampedArray.from([255, 255, 0, 0])
const found = Uint8ClampedArray.from([0, 200, 200, 0])

test('a found area replaces, extends or cuts the painted mask', () => {
  assert.deepEqual([...combineMask(painted, found, 4, 1, 'replace', 0)], [0, 255, 255, 0])
  assert.deepEqual([...combineMask(painted, found, 4, 1, 'add', 0)], [255, 255, 255, 0])
  assert.deepEqual([...combineMask(painted, found, 4, 1, 'subtract', 0)], [255, 0, 0, 0])
  // Growing by one pixel reaches both neighbors.
  assert.deepEqual([...combineMask(painted, found, 4, 1, 'replace', 1)], [255, 255, 255, 255])
  // The painted mask itself stays untouched.
  assert.deepEqual([...painted], [255, 255, 0, 0])
})

test('masks invert, binarize and join', () => {
  assert.deepEqual([...invertMask(Uint8ClampedArray.from([0, 64, 255]))], [255, 191, 0])
  assert.deepEqual([...binary(Uint8ClampedArray.from([0, 127, 128, 255]))], [0, 0, 255, 255])
  assert.deepEqual([...unionMask([painted, found], 4)], [255, 255, 255, 0])
})

test('subject and background use BiRefNet, the other quick choices SAM3 terms', () => {
  const kinds = Object.fromEntries(maskPresets.map(({ id, target }) => [id, target.kind]))
  assert.equal(kinds.subject, 'subject')
  assert.equal(kinds.background, 'background')
  assert.ok(
    maskPresets.filter(({ target }) => target.kind === 'terms').every(({ target }) => /^[a-z ]+$/.test(target.terms))
  )
})

test('a smart brush stroke becomes at most eight distinct points inside the image', () => {
  const line = Array.from({ length: 100 }, (_, i) => ({ x: i * 1.5 - 4, y: 50.4 }))
  const points = strokePoints(line, 150, 100)
  assert.equal(points.length, 8)
  assert.deepEqual(points[0], { x: 0, y: 50 })
  assert.ok(points.every(({ x, y }) => x >= 0 && x < 150 && y >= 0 && y < 100))
  assert.equal(new Set(points.map(({ x, y }) => x + ',' + y)).size, points.length)
  assert.deepEqual(strokePoints([{ x: 5, y: 5 }], 10, 10), [{ x: 5, y: 5 }])
  // Points past the edge land on it, and repeats count once.
  assert.deepEqual(
    strokePoints(
      [
        { x: 20, y: -3 },
        { x: 30, y: -1 }
      ],
      10,
      10
    ),
    [{ x: 9, y: 0 }]
  )
})

test('small stray patches drop out of a smart brush result, the object stays whole', () => {
  // 10 × 4: an object of 12 pixels on the left, a 1-pixel patch on the right.
  const w = 10
  const alpha = new Uint8ClampedArray(40)
  for (const y of [0, 1, 2]) for (const x of [0, 1, 2, 3]) alpha[y * w + x] = 255
  alpha[2 * w + 8] = 255
  const kept = keepMainAreas(alpha, w, 4, 0.1)
  assert.equal(kept[2 * w + 8], 0)
  assert.equal(kept.filter(Boolean).length, 12)
  // Areas do not connect across the right edge into the next row.
  const edge = new Uint8ClampedArray(20)
  edge[9] = 255
  edge[10] = 255
  edge[11] = 255
  assert.equal(keepMainAreas(edge, 10, 2, 0.6).filter(Boolean).length, 2)
})
