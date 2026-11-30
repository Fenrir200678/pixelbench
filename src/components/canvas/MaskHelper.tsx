import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { growRange, maskPresets, type MaskMode } from '../../editor/maskHelper.js'
import { canvasKeys } from '../../editor/tools.js'
import type { MaskHelper } from '../../hooks/useMaskHelper.js'
import { Button } from '../../ui/Button.js'
import { NumberField } from '../../ui/NumberField.js'

const panelWidth = 304
const gap = 8

// Next to the button, kept inside the window: above it when the toolbar sits low, as it does below the canvas.
function place(button: HTMLElement): CSSProperties {
  const anchor = button.getBoundingClientRect()
  const left = Math.max(gap, Math.min(anchor.left, window.innerWidth - panelWidth - gap))
  const below = window.innerHeight - anchor.bottom
  if (below >= anchor.top) {
    const top = anchor.bottom + 6
    return { top, left, width: panelWidth, maxHeight: window.innerHeight - top - gap }
  }
  const bottom = window.innerHeight - anchor.top + 6
  return { bottom, left, width: panelWidth, maxHeight: anchor.top - 6 - gap }
}

const modes: { value: MaskMode; label: string; title: string }[] = [
  { value: 'replace', label: 'Neu setzen', title: 'Die Maske durch den gefundenen Bereich ersetzen' },
  { value: 'add', label: 'Hinzufügen', title: 'Den gefundenen Bereich zur Maske hinzufügen' },
  { value: 'subtract', label: 'Abziehen', title: 'Den gefundenen Bereich aus der Maske entfernen' }
]

/** The mask helper's button in the Inpaint toolbar and its panel. */
export function MaskHelperButton({ helper, hasMask }: { helper: MaskHelper; hasMask: boolean }) {
  const { t } = useTranslation()
  const [position, setPosition] = useState<CSSProperties>()
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const open = position !== undefined
  const { settings, ready, subjectReady, termsReady } = helper

  function close(focus = false) {
    setPosition(undefined)
    if (focus) button.current?.focus()
  }

  useEffect(() => {
    if (!open) return
    input.current?.focus()
    const outside = (event: PointerEvent) => {
      const target = event.target as Node
      if (!panel.current?.contains(target) && !button.current?.contains(target)) close()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      close(true)
    }
    const reposition = () => button.current && setPosition(place(button.current))
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape, true)
    window.addEventListener('resize', reposition)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape, true)
      window.removeEventListener('resize', reposition)
    }
  }, [open])

  function submit(event: FormEvent) {
    event.preventDefault()
    const terms = settings.terms.trim()
    if (terms) helper.mask({ kind: 'terms', terms })
  }

  return (
    <>
      <Button
        ref={button}
        id="mask-helper-button"
        className="quiet compact tool-option"
        icon="mask-find"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={t('Maske aus Begriffen oder dem Motiv erzeugen')}
        disabled={!helper.hasImage}
        onClick={() => (open ? close() : button.current && setPosition(place(button.current)))}
      >
        <span>{t('Maske erzeugen')}</span>
      </Button>
      {open &&
        createPortal(
          <div
            ref={panel}
            className="mask-helper-panel"
            role="dialog"
            aria-labelledby="mask-helper-title"
            style={position}
          >
            <header>
              <h2 id="mask-helper-title">{t('Maske erzeugen')}</h2>
              <Button
                className="quiet compact icon"
                icon="close"
                aria-label={t('Schließen')}
                onClick={() => close(true)}
              />
            </header>
            <form className="mask-helper-search" onSubmit={submit}>
              <label className="sr-only" htmlFor="mask-helper-terms">
                {t('Was soll maskiert werden?')}
              </label>
              <input
                ref={input}
                id="mask-helper-terms"
                type="text"
                maxLength={200}
                value={settings.terms}
                placeholder={t('Was soll maskiert werden?')}
                disabled={!termsReady}
                onChange={(event) => helper.update({ terms: event.currentTarget.value })}
              />
              <Button
                id="mask-helper-run"
                className="secondary compact"
                type="submit"
                disabled={!ready || !termsReady || !settings.terms.trim()}
              >
                {t('Maskieren')}
              </Button>
            </form>
            <p className="field-note">
              {termsReady
                ? t('Englische Begriffe, mit Komma getrennt, zum Beispiel „car, dog“.')
                : t('Begriffe brauchen ein SAM3-Modell unter „checkpoints“, wie beim Detailer.')}
            </p>
            <div className="mask-helper-presets" role="group" aria-label={t('Schnellauswahl')}>
              {maskPresets.map((preset) => {
                const subject = preset.target.kind !== 'terms'
                return (
                  <Button
                    key={preset.id}
                    id={'mask-helper-' + preset.id}
                    className="quiet compact"
                    disabled={!ready || !(subject ? subjectReady : termsReady)}
                    title={subject ? t('Mit BiRefNet, wie „Hintergrund entfernen“') : preset.target.terms}
                    onClick={() => helper.mask(preset.target)}
                  >
                    {t(preset.label)}
                  </Button>
                )
              })}
            </div>
            {!subjectReady && (
              <p className="field-note">
                {t('Motiv und Hintergrund brauchen das BiRefNet-Modell aus „Hintergrund entfernen“.')}
              </p>
            )}
            <div className="ratio-chips mask-helper-modes" role="group" aria-label={t('Mit der Maske verbinden')}>
              {modes.map((mode) => (
                <Button
                  key={mode.value}
                  id={'mask-helper-mode-' + mode.value}
                  className="quiet compact"
                  aria-pressed={settings.mode === mode.value}
                  title={t(mode.title)}
                  onClick={() => helper.update({ mode: mode.value })}
                >
                  {t(mode.label)}
                </Button>
              ))}
            </div>
            <NumberField
              id="mask-helper-grow"
              label={t('Ausdehnen')}
              title={t(
                'Pixel, um die der gefundene Bereich wächst. Die weiche Kante kommt von „Weiche Maskenkante“ unter „Maske“.'
              )}
              value={settings.grow}
              min={growRange[0]}
              max={growRange[1]}
              step={1}
              row
              slider
              onChange={(grow) => helper.update({ grow })}
            />
            <Button
              id="mask-helper-invert"
              className="secondary compact mask-helper-invert"
              icon="mask-invert"
              disabled={!ready || !hasMask}
              title={t('Maskierte und freie Bereiche tauschen')}
              onClick={helper.invert}
            >
              {t('Maske umkehren')}
            </Button>
          </div>,
          document.body
        )}
    </>
  )
}

/** Toggles the smart brush: each mask stroke snaps to the object under it. */
export function SmartBrushToggle({ helper }: { helper: MaskHelper }) {
  const { t } = useTranslation()
  const on = helper.settings.smart
  return (
    <Button
      id="smart-brush"
      className="quiet compact tool-option"
      icon="smart-brush"
      aria-pressed={on && helper.termsReady}
      aria-keyshortcuts={canvasKeys.smartBrush}
      disabled={!helper.termsReady}
      title={
        helper.termsReady
          ? t(
              'Smart-Pinsel ({{key}}): Kurz in das Objekt malen, nicht an seinem Rand entlang. Beim Loslassen erkennt SAM3 das Objekt und die Maske rastet daran ein. Das dauert pro Strich ein paar Sekunden, beim ersten Mal länger. Der Radierer entfernt ein Objekt auf dieselbe Weise.',
              { key: canvasKeys.smartBrush }
            )
          : t('Der Smart-Pinsel braucht ein SAM3-Modell unter „checkpoints“, wie beim Detailer.')
      }
      onClick={() => helper.update({ smart: !on })}
    >
      <span>{t('Smart')}</span>
    </Button>
  )
}
