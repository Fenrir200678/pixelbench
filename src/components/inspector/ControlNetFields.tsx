import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { controlModelName } from '../../editor/controlnet.js'
import type { ControlNet } from '../../hooks/useControlNet.js'
import { CollapsibleSection } from '../../ui/CollapsibleSection.js'
import { Tabs } from '../../ui/Tabs.js'
import { ControlNetUnit, type UnitContext } from './ControlNetUnit.js'

type UnitTab = '0' | '1' | '2'
const familyNames: Record<string, string> = {
  sdxl: 'SDXL',
  zimage: 'Z-Image',
  'zimage-turbo': 'Z-Image Turbo',
  'qwen-image': 'Qwen-Image 2.1'
}

// No model for the profile: like the other missing-model notes, the file to get, where it goes and its page.
function MissingModel({ controlnet }: { controlnet: ControlNet }) {
  const { t } = useTranslation()
  const point = controlnet.options.point
  const folder = point?.kind === 'patch' ? 'model_patches' : 'controlnet'
  const family = familyNames[point?.family ?? ''] ?? t('dieses Profil')
  const recommended = point?.recommended
  return (
    <div className="field-note warn controlnet-missing">
      <div className="model-missing">
        <p className="model-missing-title">{t('ControlNet-Modell für {{family}} fehlt', { family })}</p>
        {recommended && (
          <ul className="model-missing-files" aria-label={t('Empfohlene Datei')}>
            <li>{recommended.file}</li>
          </ul>
        )}
      </div>
      <p>
        {recommended
          ? t('Empfohlen: {{name}} ({{size}}). Ein Union-Modell deckt alle Steuerungsarten ab.', {
              name: recommended.name,
              size: recommended.size
            })
          : t('Pixelbench lädt keine ControlNet-Modelle herunter.')}{' '}
        {recommended && (
          <a className="doc-link" href={recommended.url} target="_blank" rel="noopener noreferrer">
            {t('Download')}
          </a>
        )}
      </p>
      <p className="controlnet-missing-place">
        {recommended?.rename
          ? t(
              'In den Ordner „{{folder}}“ eines Modell-Stammordners legen, am besten umbenannt in „{{rename}}“, dann die Modelllisten neu laden.',
              { folder, rename: recommended.rename }
            )
          : t('In den Ordner „{{folder}}“ eines Modell-Stammordners legen, dann die Modelllisten neu laden.', {
              folder
            })}
      </p>
    </div>
  )
}

// ControlNet as in Forge: up to three units, each guiding the render with its own control image and model.
export function ControlNetFields(context: UnitContext) {
  const { t } = useTranslation()
  const { controlnet } = context
  const [tab, setTab] = useState<UnitTab>('0')
  const active = controlnet.units.filter((entry) => entry.unit.on)
  // Collapsed, the header names what each active unit does: its type, else its preprocessor or model.
  const summary = active.length
    ? active
        .map(
          ({ resolved }) =>
            resolved.type?.label ??
            (resolved.preprocessor?.node ? t(resolved.preprocessor.label) : controlModelName(resolved.model ?? ''))
        )
        .join(', ')
    : t('Aus')
  const family = controlnet.options.point?.family
  const hasMatchingModel = controlnet.options.files.some((file) => !file.family || file.family === family)
  return (
    <CollapsibleSection id="controlnet-settings" title={t('ControlNet')} summary={summary} defaultOpen={false}>
      {controlnet.auxMissing && (
        <p className="field-note warn">
          {t(
            'Nur Canny, Invertieren und Blur sind verfügbar: die ControlNet-Vorverarbeiter (comfyui_controlnet_aux) fehlen. Die Installation erneut ausführen.'
          )}
        </p>
      )}
      {!hasMatchingModel && <MissingModel controlnet={controlnet} />}
      <Tabs
        id="controlnet-tabs"
        label={t('ControlNet-Units')}
        value={tab}
        tabs={controlnet.units.map((entry) => ({
          value: String(entry.index) as UnitTab,
          label: t('Unit {{unit}}', { unit: entry.index + 1 }),
          marked: entry.unit.on ? t('Diese Unit ist aktiv.') : undefined
        }))}
        onChange={setTab}
      >
        <ControlNetUnit key={tab} index={Number(tab)} context={context} />
      </Tabs>
    </CollapsibleSection>
  )
}
