import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { api } from '../api/client.js'
import { messageOf } from '../helpers/async.js'
import type { Vram, VramModelKind } from '../types/api.js'
import type { Notice } from '../types/editor.js'
import { Button } from '../ui/Button.js'
import { Icon } from '../ui/Icon.js'

const interval = 2000
const closeDelay = 140
const gigabyte = 1024 ** 3
const minCacheDisplayBytes = 0.05 * gigabyte
const unavailable: Vram = { available: false }

type Anchor = { right: number; bottom: number }
type Subrow = {
  key: string
  channel: 'model' | 'cache'
  role: string
  name?: string
  title?: string
  value: string
  share: number
}

/** Polls the GPU memory while the backend is ready and the tab is visible. */
function useVram(enabled: boolean) {
  const [vram, setVram] = useState<Vram>(unavailable)
  const refresh = useCallback(async () => {
    if (!enabled) return
    const next = await api<Vram>('/api/vram').catch(() => unavailable)
    setVram(next)
  }, [enabled])
  useEffect(() => {
    if (!enabled) return
    let stopped = false
    let timer = 0
    let inFlight = false
    const schedule = () => {
      window.clearTimeout(timer)
      if (!stopped && document.visibilityState !== 'hidden') timer = window.setTimeout(poll, interval)
    }
    const poll = async () => {
      if (inFlight || document.visibilityState === 'hidden') return
      inFlight = true
      try {
        const next = await api<Vram>('/api/vram').catch(() => unavailable)
        if (!stopped) setVram(next)
      } finally {
        inFlight = false
        schedule()
      }
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') window.clearTimeout(timer)
      else void poll()
    }
    document.addEventListener('visibilitychange', onVisibility)
    void poll()
    return () => {
      stopped = true
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
      setVram(unavailable)
    }
  }, [enabled])
  return { vram: enabled ? vram : unavailable, refresh }
}

/** Live VRAM usage in the status bar with a flicker-free hover-and-pin detail popover. */
export function VramMeter({
  enabled,
  canFree = false,
  onNotice
}: {
  enabled: boolean
  canFree?: boolean
  onNotice?: Notice
}) {
  const { t, i18n } = useTranslation()
  const { vram, refresh } = useVram(enabled)
  const [freeing, setFreeing] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [pinned, setPinned] = useState(false)
  const [anchor, setAnchor] = useState<Anchor | null>(null)
  const popoverId = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const closeTimer = useRef(0)

  const open = hovered || pinned

  const measure = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect()
    if (!rect) return
    setAnchor({
      right: Math.max(8, window.innerWidth - rect.right),
      bottom: Math.max(8, window.innerHeight - rect.top + 8)
    })
  }, [])

  useEffect(() => () => window.clearTimeout(closeTimer.current), [])

  useEffect(() => {
    if (!open) return
    const onResize = () => measure()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [open, measure])

  useEffect(() => {
    if (!pinned) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return
      setPinned(false)
      setHovered(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setPinned(false)
      setHovered(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [pinned])

  if (!vram.available || !(vram.total > 0)) return null

  const used = Math.max(0, vram.total - vram.free)
  const comfy = Math.min(vram.reserved, used)
  const other = used - comfy
  const ratio = used / vram.total
  const level = ratio >= 0.95 ? 'critical' : ratio >= 0.85 ? 'high' : 'normal'
  const format = (bytes: number, digits = 1) =>
    (bytes / gigabyte).toLocaleString(i18n.language, { minimumFractionDigits: digits, maximumFractionDigits: digits })
  const percent = (bytes: number) => (bytes / vram.total) * 100 + '%'
  const comfyPct = Math.round((comfy / vram.total) * 100)
  const otherPct = Math.round((other / vram.total) * 100)
  const freePct = Math.max(0, 100 - comfyPct - otherPct)

  function enter() {
    window.clearTimeout(closeTimer.current)
    measure()
    setHovered(true)
  }

  function leave() {
    window.clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(() => setHovered(false), closeDelay)
  }

  function togglePin() {
    window.clearTimeout(closeTimer.current)
    if (pinned) {
      setPinned(false)
      setHovered(false)
    } else {
      measure()
      setPinned(true)
    }
  }

  async function free() {
    if (!canFree || freeing) return
    setFreeing(true)
    try {
      await api('/api/vram/free', {})
      await refresh()
      onNotice?.('VRAM freigegeben.', true)
    } catch (error) {
      onNotice?.(messageOf(error))
    } finally {
      setFreeing(false)
    }
  }

  const kindLabel = (kind: VramModelKind) => {
    switch (kind) {
      case 'diffusion':
        return t('Diffusionsmodell')
      case 'text_encoder':
        return t('Textencoder')
      case 'vae':
        return 'VAE'
      case 'controlnet':
        return 'ControlNet'
      case 'upscaler':
        return t('Upscaler')
      default:
        return t('Modell')
    }
  }

  const subrows = ((): Subrow[] => {
    if (vram.models === undefined) return []
    const items: Subrow[] = vram.models.map((model, index) => {
      const role = kindLabel(model.kind)
      const showName = model.name.toLowerCase() !== role.toLowerCase()
      const partial = model.total > model.loaded && model.loaded / model.total < 0.98
      const detail = partial
        ? `${model.name} · ${t('{{loaded}} von {{total}} GB im VRAM', {
            loaded: format(model.loaded),
            total: format(model.total)
          })}`
        : model.name
      return {
        key: `${model.kind}-${model.name}-${index}`,
        channel: 'model',
        role,
        name: showName ? model.name : undefined,
        title: detail,
        value: format(model.loaded),
        share: Math.round((model.loaded / vram.total) * 100)
      }
    })
    const modelsTotal = vram.models.reduce((sum, model) => sum + model.loaded, 0)
    const cacheBytes = Math.max(0, comfy - modelsTotal)
    if (cacheBytes >= minCacheDisplayBytes) {
      items.push({
        key: 'cache',
        channel: 'cache',
        role: t('Cache & Puffer'),
        value: format(cacheBytes),
        share: Math.round((cacheBytes / vram.total) * 100)
      })
    }
    return items
  })()

  const rows = [
    { key: 'comfy', label: 'ComfyUI', value: format(comfy), share: comfyPct },
    { key: 'other', label: t('Andere Programme'), value: format(other), share: otherPct },
    { key: 'free', label: t('Frei'), value: format(vram.free), share: freePct }
  ] as const

  return (
    <div id="vram-meter" className="vram-meter" data-level={level}>
      <button
        ref={triggerRef}
        type="button"
        className="vram-trigger"
        data-pinned={pinned || undefined}
        aria-label={
          t('VRAM-Belegung') +
          ': ' +
          t('{{used}} von {{total}} GB belegt', { used: format(used), total: format(vram.total, 0) })
        }
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        onPointerEnter={enter}
        onPointerLeave={leave}
        onClick={togglePin}
      >
        <span className="vram-label">VRAM</span>
        <span className="vram-bar" aria-hidden="true">
          <span className="vram-comfy" style={{ width: percent(comfy) }} />
          <span className="vram-other" style={{ width: percent(other) }} />
        </span>
        <span className="vram-value">
          {format(used)}
          <span className="vram-total"> / {format(vram.total, 0)}</span> GB
        </span>
      </button>
      <Button
        id="free-vram"
        className="quiet icon vram-free"
        icon="eraser"
        aria-label={t('VRAM freigeben')}
        title={t('VRAM freigeben (geladene Modelle entladen)')}
        disabled={!canFree || freeing}
        onClick={() => void free()}
      />
      {open &&
        anchor &&
        createPortal(
          <div
            ref={popoverRef}
            id={popoverId}
            className="vram-popover"
            data-level={level}
            data-pinned={pinned || undefined}
            role="region"
            aria-label={t('VRAM-Belegung')}
            style={{ right: anchor.right, bottom: anchor.bottom }}
            onPointerEnter={enter}
            onPointerLeave={leave}
          >
            <div className="vram-popover-head">
              <span className="vram-popover-gpu" title={vram.name}>
                {vram.name}
              </span>
              <button
                type="button"
                className="quiet icon vram-pin"
                aria-label={pinned ? t('VRAM-Details lösen') : t('VRAM-Details anheften')}
                aria-pressed={pinned}
                title={pinned ? t('VRAM-Details lösen') : t('VRAM-Details anheften')}
                onClick={togglePin}
              >
                <Icon name="pin" />
              </button>
            </div>
            <div className="vram-popover-bar" aria-hidden="true">
              <span className="vram-comfy" style={{ width: percent(comfy) }} />
              <span className="vram-other" style={{ width: percent(other) }} />
            </div>
            <dl className="vram-breakdown">
              {rows.map((row) => (
                <div key={row.key} className="vram-row" data-channel={row.key}>
                  <dt>
                    <span className="vram-swatch" aria-hidden="true" />
                    {row.label}
                  </dt>
                  <dd className="vram-gb">{row.value} GB</dd>
                  <dd className="vram-pct">{row.share}%</dd>
                  {row.key === 'comfy' && subrows.length > 0 && (
                    <dd className="vram-subcell">
                      <dl className="vram-sublist">
                        {subrows.map((sub) => (
                          <div key={sub.key} className="vram-subrow" data-channel={sub.channel}>
                            <dt title={sub.title}>
                              <span className="vram-model-role">{sub.role}</span>
                              {sub.name && <span className="vram-model-name">{sub.name}</span>}
                            </dt>
                            <dd className="vram-gb">{sub.value} GB</dd>
                            <dd className="vram-pct">{sub.share}%</dd>
                          </div>
                        ))}
                      </dl>
                    </dd>
                  )}
                </div>
              ))}
            </dl>
          </div>,
          document.body
        )}
    </div>
  )
}
