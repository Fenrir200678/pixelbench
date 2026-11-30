import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { sizeLabel } from '../../editor/geometry.js'
import { restoreLoraPage, restoreSize } from '../../editor/restoration.js'
import type { Restoration } from '../../hooks/useRestoration.js'
import { Button } from '../../ui/Button.js'
import { CollapsibleSection } from '../../ui/CollapsibleSection.js'
import { NumberField } from '../../ui/NumberField.js'

// One step of the restoration. The numbers show the order the steps run in.
function Step({
  id,
  index,
  label,
  checked,
  onChange,
  children
}: {
  id: string
  index: number
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
  children: ReactNode
}) {
  return (
    <li className="restore-step" data-on={checked || undefined}>
      <span className="restore-step-index" aria-hidden="true">
        {index}
      </span>
      <label className="check restore-step-toggle">
        <input id={id} type="checkbox" checked={checked} onChange={(event) => onChange(event.currentTarget.checked)} />{' '}
        {label}
      </label>
      {checked && <div className="restore-step-body">{children}</div>}
    </li>
  )
}

// Extras: repair worn photos with Qwen-Image 2.1 and the Restore LoRA, then colorize them. The steps run in order.
export function RestorationFields({ restoration, source }: { restoration: Restoration; source?: [number, number] }) {
  const { t } = useTranslation()
  const { settings, lora, profile, ready } = restoration
  const update = restoration.update
  const result = source && restoreSize(...source).result
  const summary = [settings.repair && t('Reparieren'), settings.colorize && t('Kolorieren')].filter(Boolean).join(' + ')
  return (
    <CollapsibleSection id="restore-settings" title={t('Restaurieren')} summary={summary || undefined}>
      <ol className="restore-steps">
        <Step
          id="restore-repair"
          index={1}
          label={t('Schäden reparieren')}
          checked={settings.repair}
          onChange={(repair) => update({ repair })}
        >
          {lora ? (
            <>
              <NumberField
                id="restore-fidelity"
                label={t('Treue')}
                title={t('Stärke der Restore-LoRA. 1 bleibt am nächsten am Foto, 0,5 passt für unscharfe Fotos.')}
                value={settings.fidelity}
                min={0.25}
                max={1}
                step={0.05}
                row
                slider
                onChange={(fidelity) => update({ fidelity })}
              />
              <p className="field-note">{t('Für unscharfe Fotos auf 0,5 senken.')}</p>
            </>
          ) : (
            <p className="field-note">
              {t(
                'Ohne die Restore-LoRA zeichnet Qwen freier neu. „qwen-image-2.1-restore.safetensors“ gehört unter „loras“.'
              )}{' '}
              <a className="doc-link" href={restoreLoraPage} target="_blank" rel="noopener noreferrer">
                {t('Download')}
              </a>
            </p>
          )}
        </Step>
        <Step
          id="restore-colorize"
          index={2}
          label={t('Kolorieren')}
          checked={settings.colorize}
          onChange={(colorize) => update({ colorize })}
        >
          <label className="stack">
            <span>{t('Farbhinweise')}</span>
            <textarea
              id="restore-hints"
              className="restore-hints"
              rows={2}
              maxLength={500}
              value={settings.hints}
              placeholder={t('Optional, z. B. blaues Kleid, rote Backsteinmauer')}
              onChange={(event) => update({ hints: event.currentTarget.value })}
            />
          </label>
        </Step>
      </ol>
      <div className="field-row">
        <span>{t('Ergebnis')}</span>
        <output id="restore-size">{result ? sizeLabel(...result) + ' px' : '—'}</output>
      </div>
      <Button
        id="restore-apply"
        className="secondary compact background-apply"
        icon="restore"
        disabled={!restoration.canRun}
        title={t('Die gewählte Variante oder das geöffnete Bild restaurieren')}
        onClick={restoration.run}
      >
        {' '}
        {t('Auf aktuelles Bild anwenden')}
      </Button>
      <p className="field-note">
        {!profile || !ready
          ? t('Braucht die Modelle von Qwen-Image 2.1 (Diffusionsmodell, Qwen3-VL-Textencoder und VAE).')
          : t('Zeichnet das Foto mit Qwen-Image 2.1 auf etwa 2 MP neu. Für mehr Auflösung danach hochskalieren.')}
      </p>
    </CollapsibleSection>
  )
}
