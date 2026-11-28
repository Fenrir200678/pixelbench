import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { modelKey } from '../../editor/models.js'
import { noRestore, type FaceSwap, type Gender } from '../../hooks/useFaceSwap.js'
import type { Frame } from '../../types/image.js'
import { Button } from '../../ui/Button.js'
import { CollapsibleSection } from '../../ui/CollapsibleSection.js'
import { Combobox } from '../../ui/Combobox.js'
import { NumberField } from '../../ui/NumberField.js'
import { Tabs } from '../../ui/Tabs.js'
import { Thumbnail } from '../../ui/Thumbnail.js'

const acceptedImages = 'image/png,image/jpeg,image/webp'
type FaceSwapTab = 'basic' | 'restore' | 'advanced'

// The face to use: a drop zone with the chosen image, a file picker and the shown image as a shortcut.
function FaceSlot({ faceSwap, current }: { faceSwap: FaceSwap; current?: Frame }) {
  const { t } = useTranslation()
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const { face } = faceSwap
  return (
    <div
      className="faceswap-face"
      data-empty={!face}
      data-dragging={dragging}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.stopPropagation()
        event.dataTransfer.dropEffect = 'copy'
        setDragging(true)
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        event.stopPropagation()
        setDragging(false)
        const file = event.dataTransfer.files[0]
        if (file) void faceSwap.load(file)
      }}
    >
      <div className="faceswap-face-image">{face && <Thumbnail frame={face.frame} />}</div>
      <div className="faceswap-face-body">
        <span className="faceswap-face-name">{face ? face.name : t('Kein Gesichtsbild')}</span>
        <span className="faceswap-face-hint">
          {face ? t('Dieses Gesicht wird eingesetzt.') : t('Bild mit dem Gesicht hierher ziehen')}
        </span>
        <div className="faceswap-face-actions">
          <Button id="faceswap-pick" className="quiet compact" icon="open" onClick={() => input.current?.click()}>
            {' '}
            {t('Bild wählen')}
          </Button>
          <Button
            id="faceswap-current"
            className="quiet compact"
            icon="image"
            disabled={!current}
            title={t('Die gewählte Variante oder das geöffnete Bild als Gesichtsbild verwenden')}
            onClick={() => current && faceSwap.takeFrame(current, t('Aktuelles Bild'))}
          >
            {' '}
            {t('Aktuelles Bild')}
          </Button>
        </div>
      </div>
      {face && (
        <Button
          className="faceswap-face-remove icon compact"
          icon="close"
          aria-label={t('Gesichtsbild entfernen')}
          onClick={faceSwap.clearFace}
        />
      )}
      <input
        ref={input}
        type="file"
        accept={acceptedImages}
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void faceSwap.load(file)
        }}
      />
    </div>
  )
}

type Choice<T extends string> = { value: T; label: string; title?: string }

const genders: Choice<Gender>[] = [
  { value: 'no', label: 'Alle' },
  { value: 'female', label: 'Frauen' },
  { value: 'male', label: 'Männer' }
]

// One labeled row with a segmented switch. The rows share one label column, so the switches line up.
function SegmentRow<T extends string>({
  id,
  label,
  title,
  choices,
  value,
  onChange
}: {
  id: string
  label: string
  title: string
  choices: Choice<T>[]
  value: T
  onChange: (value: T) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="faceswap-row" title={title}>
      <span id={id + '-label'}>{label}</span>
      <div className="segmented" role="group" aria-labelledby={id + '-label'}>
        {choices.map((choice) => (
          <button
            key={choice.value}
            id={id + '-' + choice.value}
            type="button"
            aria-pressed={value === choice.value}
            title={choice.title && t(choice.title)}
            onClick={() => onChange(choice.value)}
          >
            {t(choice.label)}
          </button>
        ))}
      </div>
    </div>
  )
}

// Which faces count: how many in the image, and as ReActor's gender detection, of which gender on each side.
function BasicTab({ faceSwap }: { faceSwap: FaceSwap }) {
  const { t } = useTranslation()
  const { settings, update } = faceSwap
  return (
    <div className="faceswap-panel">
      <div className="faceswap-rows">
        <SegmentRow
          id="faceswap-faces"
          label={t('Gesichter')}
          title={t('Welche Gesichter im Bild getauscht werden')}
          choices={[
            { value: 'largest', label: 'Größtes', title: 'Nur das größte Gesicht im Bild tauschen' },
            { value: 'all', label: 'Alle', title: 'Jedes gefundene Gesicht tauschen' }
          ]}
          value={settings.faces}
          onChange={(faces) => update({ faces })}
        />
        <SegmentRow
          id="faceswap-source-gender"
          label={t('Aus Gesichtsbild')}
          title={t('Nimmt das größte Gesicht dieses Geschlechts aus dem Gesichtsbild.')}
          choices={genders}
          value={settings.sourceGender}
          onChange={(sourceGender) => update({ sourceGender })}
        />
        <SegmentRow
          id="faceswap-target-gender"
          label={t('Im Bild')}
          title={t('Tauscht im Bild nur Gesichter dieses Geschlechts.')}
          choices={genders}
          value={settings.targetGender}
          onChange={(targetGender) => update({ targetGender })}
        />
      </div>
      <NumberField
        id="faceswap-strength"
        label={t('Stärke')}
        title={t('Wie stark das neue Gesicht über dem alten liegt.')}
        value={settings.strength}
        min={0}
        max={1}
        step={0.05}
        row
        slider
        onChange={(strength) => update({ strength })}
      />
    </div>
  )
}

function RestoreTab({ faceSwap }: { faceSwap: FaceSwap }) {
  const { t } = useTranslation()
  const { settings, update, restoreFiles, restore } = faceSwap
  return (
    <div className="faceswap-panel">
      <label
        className="stack"
        title={t(
          'Rechnet das getauschte Gesicht in der Auflösung des Modells nach. GPEN 1024 passt zu 1024-px-Bildern, 2048 schärft dort zu stark.'
        )}
      >
        <span>{t('Restore-Modell')}</span>
        <Combobox
          id="faceswap-restore"
          value={restore}
          options={[{ value: noRestore, label: t('Aus') }, ...restoreFiles.map((file) => ({ value: file }))]}
          onChange={(value) => update({ restore: value })}
        />
      </label>
      {restore !== noRestore && (
        <NumberField
          id="faceswap-visibility"
          label={t('Sichtbarkeit')}
          title={t('Wie stark das nachgerechnete Gesicht über dem getauschten liegt.')}
          value={settings.visibility}
          min={0}
          max={1}
          step={0.05}
          row
          slider
          onChange={(visibility) => update({ visibility })}
        />
      )}
      {faceSwap.codeFormer && (
        <NumberField
          id="faceswap-fidelity"
          label={t('CodeFormer-Treue')}
          title={t('Höher bleibt näher am getauschten Gesicht, niedriger glättet stärker.')}
          value={settings.fidelity}
          min={0}
          max={1}
          step={0.05}
          row
          slider
          onChange={(fidelity) => update({ fidelity })}
        />
      )}
      {!restoreFiles.length ? (
        <p className="field-note">
          {t(
            'Kein Restore-Modell gefunden. GPEN (.onnx), GFPGAN oder CodeFormer (.pth) gehören unter „facerestore_models“, „GFPGAN“ oder „CodeFormer“ in einen Modell-Stammordner.'
          )}
        </p>
      ) : (
        restore === noRestore && (
          <p className="field-note">
            {t('Ohne Restore bleibt das Gesicht in der Auflösung des Swap-Modells, also eher weich.')}
          </p>
        )
      )}
    </div>
  )
}

function AdvancedTab({ faceSwap }: { faceSwap: FaceSwap }) {
  const { t } = useTranslation()
  const { settings, update, profile, slots, models } = faceSwap
  return (
    <div className="faceswap-panel">
      <div className="faceswap-group">
        <h3>{t('Erkennung')}</h3>
        <NumberField
          id="faceswap-threshold"
          label={t('Erkennungsschwelle')}
          title={t('Niedriger findet mehr, auch Fehltreffer.')}
          value={settings.threshold}
          min={0.1}
          max={0.95}
          step={0.05}
          row
          slider
          onChange={(threshold) => update({ threshold })}
        />
      </div>
      <div className="faceswap-group">
        <h3>{t('Maske')}</h3>
        <NumberField
          id="faceswap-grow"
          label={t('Maske erweitern')}
          title={t(
            'Vergrößert die Gesichtsmaske nach außen, negativ verkleinert sie, etwa um Bart oder Kinnrand auszusparen.'
          )}
          value={settings.grow}
          min={-64}
          max={64}
          row
          slider
          suffix="px"
          onChange={(grow) => update({ grow })}
        />
        <NumberField
          id="faceswap-feather"
          label={t('Übergang')}
          title={t('Breite des weichen Rands, mit dem das neue Gesicht ins Bild übergeht.')}
          value={settings.feather}
          min={0}
          max={64}
          row
          slider
          suffix="px"
          onChange={(feather) => update({ feather })}
        />
      </div>
      <div className="faceswap-group">
        <h3>{t('Modelle')}</h3>
        {slots.map((slot) => {
          const key = modelKey(slot)
          const files = profile?.catalog[key] ?? []
          return (
            <label key={key} className="stack">
              <span>{t(slot.label)}</span>
              <Combobox
                id={'faceswap-model-' + slot.input}
                value={models[key] ?? ''}
                disabled={!files.length}
                options={files.map((file) => ({ value: file }))}
                onChange={(file) => update({ models: { ...settings.models, [key]: file } })}
              />
            </label>
          )
        })}
      </div>
    </div>
  )
}

// Face swap: puts the face of the face image into the render or the shown image, then optionally restores it.
export function FaceSwapFields({
  faceSwap,
  current,
  canApply,
  onApply
}: {
  faceSwap: FaceSwap
  current?: Frame
  canApply: boolean
  onApply: () => void
}) {
  const { t } = useTranslation()
  const [tab, setTab] = useState<FaceSwapTab>('basic')
  const { settings, update, face, profile } = faceSwap
  const on = settings.on
  const missing = profile ? Object.values(profile.modelMissing) : []
  return (
    <CollapsibleSection
      id="faceswap-settings"
      title={t('Face Swap')}
      summary={on ? faceSwap.restoreLabel || undefined : t('Aus')}
      defaultOpen={false}
    >
      <FaceSlot faceSwap={faceSwap} current={current} />
      <label className="check detailer-toggle">
        <input
          id="use-faceswap"
          type="checkbox"
          checked={on}
          disabled={!faceSwap.modelsReady}
          onChange={(event) => update({ on: event.currentTarget.checked })}
        />{' '}
        {t('Beim Generieren anwenden')}
      </label>
      {faceSwap.blocked ? (
        <p className="field-note warn">
          {t('Der Face Swap ist nicht eingerichtet. Die Installation erneut ausführen.')}
        </p>
      ) : (
        missing.map((text) => (
          <p key={text} className="field-note warn">
            {text}
          </p>
        ))
      )}
      <Tabs
        id="faceswap-tabs"
        label={t('Face-Swap-Einstellungen')}
        value={tab}
        tabs={[
          { value: 'basic', label: t('Allgemein'), icon: 'detail' },
          {
            value: 'restore',
            label: t('Restore'),
            icon: 'edit',
            marked: faceSwap.restore !== noRestore ? t('Restore ist aktiv.') : undefined
          },
          { value: 'advanced', label: t('Erweitert'), icon: 'settings' }
        ]}
        onChange={setTab}
      >
        {tab === 'basic' ? (
          <BasicTab faceSwap={faceSwap} />
        ) : tab === 'restore' ? (
          <RestoreTab faceSwap={faceSwap} />
        ) : (
          <AdvancedTab faceSwap={faceSwap} />
        )}
      </Tabs>
      {/* Below the tabs, so a change on any tab can be tried right away. */}
      <div className="faceswap-actions">
        <Button
          id="faceswap-image"
          className="secondary compact detailer-apply"
          icon="swap"
          disabled={!canApply}
          title={
            face
              ? t('Ohne neuen Render: das Gesicht in der gewählten Variante oder im geöffneten Bild tauschen')
              : t('Zuerst ein Gesichtsbild wählen')
          }
          onClick={onApply}
        >
          {' '}
          {t('Auf aktuelles Bild anwenden')}
        </Button>
        <p className="field-note">{t('Bei expliziten Bildern wird der Tausch abgelehnt.')}</p>
      </div>
    </CollapsibleSection>
  )
}
