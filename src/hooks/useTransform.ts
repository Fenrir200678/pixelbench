import { useState, type RefObject } from 'react'
import { cropFrame, flipFrame, rotateFrame } from '../image/transform.js'
import type { Viewport } from '../image/viewport.js'
import type { Work } from '../types/editor.js'
import type { Frame, Rect } from '../types/image.js'

export type CropRatioKey = 'free' | 'original' | '1:1' | '4:3' | '3:2' | '16:9'

export const cropRatioKeys: CropRatioKey[] = ['free', 'original', '1:1', '4:3', '3:2', '16:9']

const fixedRatios: Partial<Record<CropRatioKey, number>> = {
  '1:1': 1,
  '4:3': 4 / 3,
  '3:2': 3 / 2,
  '16:9': 16 / 9
}

function fullRect(image: Frame): Rect {
  return { x: 0, y: 0, w: image.w, h: image.h }
}

function isFullImage(rect: Rect, image: Frame): boolean {
  return rect.x === 0 && rect.y === 0 && rect.w === image.w && rect.h === image.h
}

function ratioFor(key: CropRatioKey, image: Frame, swapped: boolean): number | undefined {
  if (key === 'free') return undefined
  const base = key === 'original' ? image.w / image.h : fixedRatios[key]
  if (!base) return undefined
  return swapped && key !== '1:1' ? 1 / base : base
}

function swapFreeRect(image: Frame, rect: Rect): Rect {
  const scale = Math.min(1, image.w / rect.h, image.h / rect.w)
  const w = Math.max(1, Math.min(image.w, Math.round(rect.h * scale)))
  const h = Math.max(1, Math.min(image.h, Math.round(rect.w * scale)))
  return {
    x: Math.max(0, Math.min(image.w - w, Math.round(rect.x + (rect.w - w) / 2))),
    y: Math.max(0, Math.min(image.h - h, Math.round(rect.y + (rect.h - h) / 2))),
    w,
    h
  }
}

function fitRatioRect(image: Frame, ratio: number): Rect {
  let w = image.w
  let h = Math.round(w / ratio)
  if (h > image.h) {
    h = image.h
    w = Math.round(h * ratio)
  }
  w = Math.max(1, Math.min(image.w, w))
  h = Math.max(1, Math.min(image.h, h))
  return {
    x: Math.floor((image.w - w) / 2),
    y: Math.floor((image.h - h) / 2),
    w,
    h
  }
}

type Options = {
  work?: Work
  viewRef: RefObject<Viewport | null>
  transformDoc: (next: Frame) => void
  onOpen?: () => void
}

type Session = {
  image: Frame
  rect: Rect
  ratioKey: CropRatioKey
  ratio?: number
  swapped: boolean
}

/** Lossless image transformations (rotate 90°, flip H/V, interactive crop) as clean undoable steps. */
export function useTransform({ work, viewRef, transformDoc, onOpen }: Options) {
  const image = work?.image
  const [session, setSession] = useState<Session>()
  const active = session && session.image === image ? session : undefined

  function open() {
    if (!image) return
    onOpen?.()
    setSession({ image, rect: fullRect(image), ratioKey: 'free', swapped: false })
  }

  function cancel() {
    setSession(undefined)
  }

  function rotate(direction: 'cw' | 'ccw') {
    if (!image) return
    const next = rotateFrame(image, direction)
    transformDoc(next)
    setSession({ image: next, rect: fullRect(next), ratioKey: 'free', swapped: false })
    requestAnimationFrame(() => viewRef.current?.fit(next))
  }

  function flip(axis: 'horizontal' | 'vertical') {
    if (!image) return
    const next = flipFrame(image, axis)
    transformDoc(next)
    setSession({ image: next, rect: fullRect(next), ratioKey: 'free', swapped: false })
  }

  function setRatioKey(ratioKey: CropRatioKey) {
    if (!active) return
    const swapped =
      ratioKey === 'free' || ratioKey === '1:1'
        ? false
        : ratioKey === active.ratioKey
          ? !active.swapped
          : active.swapped
    const ratio = ratioFor(ratioKey, active.image, swapped)
    const rect = ratio ? fitRatioRect(active.image, ratio) : active.rect
    setSession({ ...active, ratioKey, ratio, swapped, rect })
  }

  function swapCrop() {
    if (!active || active.ratioKey === '1:1') return
    if (active.ratioKey === 'free') {
      if (active.rect.w === active.rect.h) return
      setSession({ ...active, rect: swapFreeRect(active.image, active.rect) })
      return
    }
    const swapped = !active.swapped
    const ratio = ratioFor(active.ratioKey, active.image, swapped)
    const rect = ratio ? fitRatioRect(active.image, ratio) : active.rect
    setSession({ ...active, swapped, ratio, rect })
  }

  function setCropRect(rect: Rect) {
    if (active) setSession({ ...active, rect })
  }

  function resetCrop() {
    if (active)
      setSession({ ...active, rect: fullRect(active.image), ratioKey: 'free', ratio: undefined, swapped: false })
  }

  function applyCrop() {
    if (!active || isFullImage(active.rect, active.image)) return
    const next = cropFrame(active.image, active.rect)
    transformDoc(next)
    setSession(undefined)
    requestAnimationFrame(() => viewRef.current?.fit(next))
  }

  return {
    open: Boolean(active),
    rect: active?.rect,
    ratioKey: active?.ratioKey ?? 'free',
    ratio: active?.ratio,
    swapped: active?.swapped ?? false,
    canSwap: Boolean(
      active && active.ratioKey !== '1:1' && (active.ratioKey !== 'free' || active.rect.w !== active.rect.h)
    ),
    canApplyCrop: Boolean(active && !isFullImage(active.rect, active.image)),
    toggle: () => (active ? cancel() : open()),
    cancel,
    rotate,
    flip,
    setRatioKey,
    swapCrop,
    setCropRect,
    resetCrop,
    applyCrop
  }
}

export type TransformState = ReturnType<typeof useTransform>
