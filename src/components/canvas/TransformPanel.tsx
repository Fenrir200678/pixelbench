import { useTranslation } from 'react-i18next'
import { sizeLabel } from '../../editor/geometry.js'
import { cropRatioKeys, type CropRatioKey, type TransformState } from '../../hooks/useTransform.js'
import { Button } from '../../ui/Button.js'

const ratioLabels: Record<CropRatioKey, string> = {
  free: 'Frei',
  original: 'Original',
  '1:1': '1:1',
  '4:3': '4:3',
  '3:2': '3:2',
  '16:9': '16:9'
}

const swappedLabels: Partial<Record<CropRatioKey, string>> = {
  '4:3': '3:4',
  '3:2': '2:3',
  '16:9': '9:16'
}

/** Floating panel over the canvas for lossless 90° rotation, flipping, and interactive cropping. */
export function TransformPanel({ transform }: { transform: TransformState }) {
  const { t } = useTranslation()
  const { rect, ratioKey, swapped, canSwap, canApplyCrop } = transform
  return (
    <section
      id="transform-panel"
      className="adjust-panel transform-panel"
      aria-label={t('Bild transformieren')}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          transform.cancel()
        } else if (event.key === 'Enter' && canApplyCrop) {
          event.preventDefault()
          transform.applyCrop()
        }
      }}
    >
      <header className="adjust-header">
        <h2>{t('Bild transformieren')}</h2>
        <Button
          id="transform-close"
          className="quiet icon"
          icon="close"
          aria-label={t('Schließen')}
          title={t('Schließen (Esc)')}
          onClick={transform.cancel}
        />
      </header>
      <div className="transform-group">
        <span className="transform-label">{t('Ausrichten')}</span>
        <div className="transform-actions" role="group" aria-label={t('Ausrichten')}>
          <Button
            id="transform-rotate-ccw"
            className="secondary icon"
            icon="rotate-ccw"
            aria-label={t('90° links drehen')}
            title={t('90° links drehen')}
            onClick={() => transform.rotate('ccw')}
          />
          <Button
            id="transform-rotate-cw"
            className="secondary icon"
            icon="rotate-cw"
            aria-label={t('90° rechts drehen')}
            title={t('90° rechts drehen')}
            onClick={() => transform.rotate('cw')}
          />
          <Button
            id="transform-flip-h"
            className="secondary icon"
            icon="flip-h"
            aria-label={t('Horizontal spiegeln')}
            title={t('Horizontal spiegeln')}
            onClick={() => transform.flip('horizontal')}
          />
          <Button
            id="transform-flip-v"
            className="secondary icon"
            icon="flip-v"
            aria-label={t('Vertikal spiegeln')}
            title={t('Vertikal spiegeln')}
            onClick={() => transform.flip('vertical')}
          />
        </div>
      </div>
      <div className="transform-group">
        <div className="transform-head">
          <span className="transform-label">{t('Zuschneiden')}</span>
          <div className="transform-meta">
            {rect && (
              <output className="transform-size" aria-label={t('Zuschnittgröße')}>
                {sizeLabel(rect.w, rect.h)} px
              </output>
            )}
            <Button
              id="transform-swap-ratio"
              className="quiet icon transform-swap"
              icon="swap"
              aria-label={t('Hoch- und Querformat tauschen')}
              title={t('Hoch- und Querformat tauschen')}
              disabled={!canSwap}
              onClick={transform.swapCrop}
            />
          </div>
        </div>
        <div className="transform-ratios" role="group" aria-label={t('Seitenverhältnis')}>
          {cropRatioKeys.map((key) => {
            const label = swapped ? (swappedLabels[key] ?? t(ratioLabels[key])) : t(ratioLabels[key])
            return (
              <button
                key={key}
                type="button"
                className="transform-ratio"
                aria-pressed={ratioKey === key}
                onClick={() => transform.setRatioKey(key)}
              >
                {label}
              </button>
            )
          })}
        </div>
        <p className="adjust-note">{t('Ziehe die Rahmengriffe auf der Bildfläche, um den Ausschnitt festzulegen.')}</p>
      </div>
      <div className="adjust-actions">
        <Button className="secondary" disabled={!canApplyCrop && ratioKey === 'free'} onClick={transform.resetCrop}>
          {t('Zurücksetzen')}
        </Button>
        <Button className="secondary" onClick={transform.cancel}>
          {t('Abbrechen')}
        </Button>
        <Button id="transform-apply-crop" className="primary" disabled={!canApplyCrop} onClick={transform.applyCrop}>
          {t('Zuschneiden')}
        </Button>
      </div>
    </section>
  )
}
