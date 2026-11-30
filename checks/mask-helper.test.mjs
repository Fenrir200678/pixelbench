import { test } from 'node:test'
import assert from 'node:assert/strict'
import { maskPresets } from '../src/editor/maskHelper.ts'
import { binary, combineMask, invertMask, unionMask } from '../src/image/pixels.ts'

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
