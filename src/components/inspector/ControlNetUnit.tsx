import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  allTypes,
  controlModelName,
  sliderValues,
  type ControlSource,
  type HiresOption,
  type ResizeMode
} from '../../editor/controlnet.js'
import type { ControlNet } from '../../hooks/useControlNet.js'
import type { ControlSlider } from '../../types/api.js'
import type { Frame } from '../../types/image.js'
import { Button } from '../../ui/Button.js'
import { Combobox } from '../../ui/Combobox.js'
import { NumberField } from '../../ui/NumberField.js'
import type { LightboxItem } from '../../ui/Lightbox.js'
import { useLightbox } from '../../ui/useLightbox.js'
import { Segmented } from '../../ui/Segmented.js'
import { ZoomThumbnail } from '../../ui/Thumbnail.js'
import { useImageDrop } from './useImageDrop.js'

type Entry = ControlNet['units'][number]
type Drop = ReturnType<typeof useImageDrop>

export type UnitContext = {
  controlnet: ControlNet
  // The editor image a unit with the editor image as source uses: the img2img template or the open image.
  inputFrame?: Frame
  // The shown image, for "use the current image".
  current?: Frame
  // Create without image to image fits the editor image to the output, so the resize mode applies to it too.
  fitsInput: boolean
  hiresActive: boolean
  canPreview: boolean
  onPreview: (index: number) => void
}

// The unit's signal path as ControlNet sees it: the control image, the preprocessor, the map the model follows.
// The control image doubles as a drop zone. Without a preprocessor the image itself is the map.
function SignalPath({
  entry,
  context,
  source,
  drop
}: {
  entry: Entry
  context: UnitContext
  source?: Frame
  drop: Drop
}) {
  const { t } = useTranslation()
  const { canPreview, onPreview } = context
  const preprocessor = entry.resolved.preprocessor
  const direct = !preprocessor?.node
  const preview = entry.images.preview
  const stale = Boolean(preview && preview.preprocessor !== preprocessor?.id)
  const map = direct ? source : preview?.frame
  const id = 'controlnet-' + (entry.index + 1)
  // Both images open together, so the arrow keys flip between the control image and its map at the same size.
  const lightbox = useLightbox()
  const sourceItem = source && { frame: source, label: t('Steuerbild') }
  const mapItem = map &&
    !direct && {
      frame: map,
      label: t('Karte ({{preprocessor}})', { preprocessor: preview?.preprocessor }),
      short: t('Karte')
    }
  const items = [sourceItem, mapItem].filter((item): item is LightboxItem => Boolean(item))
  return (
    <div className="controlnet-signal" data-active={entry.unit.on}>
      {lightbox.element}
      <figure
        className="controlnet-tile"
        data-empty={!source}
        title={t('Bild hierher ziehen, um es als Steuerbild zu verwenden')}
        {...drop.dropProps}
      >
        <div className="controlnet-tile-image">
          {sourceItem ? (
            <ZoomThumbnail frame={sourceItem.frame} label={sourceItem.label} onOpen={() => lightbox.open(items, 0)} />
          ) : (
            <span>{t('Bild hierher ziehen')}</span>
          )}
        </div>
        <figcaption>{t('Steuerbild')}</figcaption>
      </figure>
      <div
        className="controlnet-wire"
        aria-hidden="true"
        title={
          direct
            ? t('Das Steuerbild geht ohne Vorverarbeitung direkt an das Modell')
            : preprocessor?.hint
              ? t(preprocessor.hint)
              : undefined
        }
      >
        <span>{direct ? t('unverändert') : t(preprocessor.label)}</span>
      </div>
      <figure
        className="controlnet-tile"
        data-empty={!map}
        data-stale={stale && !direct}
        title={
          stale && !direct
            ? t('Der Vorverarbeiter wurde geändert — Vorschau neu berechnen, um die aktuelle Karte zu sehen')
            : map
              ? direct
                ? t('Das Steuerbild geht ohne Vorverarbeitung direkt an das Modell')
                : t('Die vom Vorverarbeiter erzeugte Karte, der das Modell folgt')
              : undefined
        }
      >
        <div className="controlnet-tile-image">
          {mapItem ? (
            <ZoomThumbnail
              frame={mapItem.frame}
              label={mapItem.label}
              onOpen={() => lightbox.open(items, items.length - 1)}
            />
          ) : direct ? (
            map && <ZoomThumbnail frame={map} label={t('Steuerbild')} onOpen={() => lightbox.open(items, 0)} />
          ) : (
            <Button
              id={id + '-preview'}
              className="quiet compact"
              icon="eye"
              disabled={!canPreview || !source}
              title={t('Das Steuerbild durch den Vorverarbeiter schicken und die Karte zeigen')}
              onClick={() => onPreview(entry.index)}
            >
              {' '}
              {t('Vorschau')}
            </Button>
          )}
        </div>
        <figcaption>{stale && !direct ? t('Karte veraltet') : t('Karte')}</figcaption>
        {map && !direct && (
          <Button
            id={id + '-refresh'}
            className="icon compact controlnet-refresh"
            icon="reload"
            disabled={!canPreview || !source}
            title={t('Vorschau neu berechnen')}
            aria-label={t('Vorschau neu berechnen')}
            onClick={() => onPreview(entry.index)}
          />
        )}
      </figure>
    </div>
  )
}

function Row({ id, label, title, children }: { id: string; label: string; title?: string; children: ReactNode }) {
  return (
    <div className="controlnet-row">
      <span id={id + '-label'} title={title}>
        {label}
      </span>
      {children}
    </div>
  )
}

// Where the control image comes from and how it is fitted.
function ImageGroup({ entry, context }: { entry: Entry; context: UnitContext }) {
  const { t } = useTranslation()
  const { controlnet, inputFrame, current, fitsInput } = context
  const { unit, index, images } = entry
  const id = 'controlnet-' + (index + 1)
  const drop = useImageDrop((file) => void controlnet.load(index, file))
  // The left tile always shows the image itself, also while its preview map is the control image.
  const source = unit.source === 'image' ? images.image?.frame : inputFrame
  const sources: { value: ControlSource; label: string; title: string }[] = [
    {
      value: 'input',
      label: t('Editorbild'),
      title: t('Das Bild im Editor, im selben Ausschnitt wie die Generierung')
    },
    { value: 'image', label: t('Eigenes Bild'), title: t('Ein eigenes Bild nur für diese Unit') }
  ]
  const resizes: { value: ResizeMode; label: string; title: string }[] = [
    { value: 'crop', label: t('Zuschneiden'), title: t('Füllt das Format und schneidet Überstand ab') },
    { value: 'resize', label: t('Strecken'), title: t('Verzerrt das Bild auf das Format') },
    { value: 'fill', label: t('Einpassen'), title: t('Zeigt das ganze Bild, leere Ränder bleiben schwarz') }
  ]
  return (
    <div className="faceswap-group">
      <SignalPath entry={entry} context={context} source={source} drop={drop} />
      {drop.fileInput}
      {images.preview && entry.resolved.preprocessor?.node && (
        <label className="check" title={t('Die Karte geht ohne erneute Vorverarbeitung an das Modell.')}>
          <input
            id={id + '-use-preview'}
            type="checkbox"
            checked={unit.usePreview}
            onChange={(event) => controlnet.update(index, { usePreview: event.currentTarget.checked })}
          />{' '}
          {t('Vorschau als Steuerbild verwenden')}
        </label>
      )}
      <div className="controlnet-rows">
        <Row id={id + '-source'} label={t('Quelle')} title={t('Woher das Steuerbild für diese Unit kommt')}>
          <Segmented
            id={id + '-source'}
            value={unit.source}
            options={sources}
            labelledBy={id + '-source-label'}
            onChange={(value) => controlnet.update(index, { source: value, usePreview: false })}
          />
        </Row>
        {(unit.source === 'image' || fitsInput) && (
          <Row
            id={id + '-resize'}
            label={t('Anpassen')}
            title={t('Wie das Steuerbild auf das Ausgabeformat angepasst wird')}
          >
            <Segmented
              id={id + '-resize'}
              value={unit.resize}
              options={resizes}
              labelledBy={id + '-resize-label'}
              onChange={(resize) => controlnet.update(index, { resize, usePreview: false })}
            />
          </Row>
        )}
      </div>
      {unit.source === 'image' && (
        <div className="controlnet-image-actions">
          <span className="controlnet-image-name">{images.image ? images.image.name : t('Kein Steuerbild')}</span>
          <Button
            id={id + '-pick'}
            className="quiet compact"
            icon="open"
            title={t('Eine Bilddatei als Steuerbild für diese Unit laden')}
            onClick={drop.pick}
          >
            {' '}
            {t('Bild wählen')}
          </Button>
          <Button
            id={id + '-current'}
            className="quiet compact"
            icon="image"
            disabled={!current}
            title={t('Die gewählte Variante oder das geöffnete Bild als Steuerbild verwenden')}
            onClick={() => current && controlnet.takeFrame(index, current, t('Aktuelles Bild'))}
          >
            {' '}
            {t('Aktuelles Bild')}
          </Button>
          {images.image && (
            <Button
              className="icon compact"
              icon="close"
              aria-label={t('Steuerbild entfernen')}
              title={t('Steuerbild entfernen')}
              onClick={() => controlnet.clearImage(index)}
            />
          )}
        </div>
      )}
    </div>
  )
}

function SliderField({
  id,
  slider,
  value,
  onChange
}: {
  id: string
  slider: ControlSlider
  value: number
  onChange: (value: number) => void
}) {
  const { t } = useTranslation()
  return (
    <NumberField
      id={id}
      label={t(slider.label)}
      title={slider.hint ? t(slider.hint) : undefined}
      value={value}
      min={slider.min}
      max={slider.max}
      step={slider.step}
      row
      slider
      onChange={onChange}
    />
  )
}

// Control type, preprocessor with its settings, and the model.
function ControlGroup({ entry, context }: { entry: Entry; context: UnitContext }) {
  const { t } = useTranslation()
  const { controlnet } = context
  const { options } = controlnet
  const { unit, index, resolved } = entry
  const id = 'controlnet-' + (index + 1)
  const preprocessor = resolved.preprocessor
  const sliders = sliderValues(unit, preprocessor)
  const family = options.point?.family
  const models = [...options.files]
    .sort((a, b) => Number(b.family === family) - Number(a.family === family))
    .map((file) => ({
      value: file.file,
      label: controlModelName(file.file),
      group: !file.family || file.family === family ? t('Passend zum Profil') : t('Weitere')
    }))
  const mismatch = options.files.find((file) => file.file === resolved.model && file.family && file.family !== family)
  return (
    <div className="faceswap-group">
      <h3>{t('Steuerung')}</h3>
      <div className="ratio-chips controlnet-types" role="group" aria-label={t('Steuerungsart')}>
        {[
          {
            id: allTypes,
            label: t('Alle'),
            hint: 'Zeigt alle Vorverarbeiter ohne Filterung nach Steuerungsart'
          },
          ...options.types
        ].map((type) => (
          <button
            key={type.id}
            id={id + '-type-' + type.id}
            type="button"
            title={type.hint ? t(type.hint) : undefined}
            aria-pressed={unit.type === type.id}
            onClick={() => controlnet.chooseType(index, type.id)}
          >
            {type.label}
          </button>
        ))}
      </div>
      <label className="stack" title={t('Wandelt das Steuerbild in eine Karte um, die das ControlNet-Modell versteht')}>
        <span>{t('Vorverarbeiter')}</span>
        <Combobox
          id={id + '-preprocessor'}
          value={preprocessor?.id ?? ''}
          options={options.preprocessors
            .filter((entry) => resolved.fits(entry) || entry.id === preprocessor?.id)
            .map((entry) => ({
              value: entry.id,
              label: t(entry.label),
              title: entry.hint ? t(entry.hint) : undefined
            }))}
          onChange={(value) => controlnet.choosePreprocessor(index, value)}
        />
      </label>
      {preprocessor?.download && (
        <p className="field-note">
          {t('Die Gewichte dieses Vorverarbeiters lädt ComfyUI beim ersten Einsatz herunter.')}
        </p>
      )}
      {preprocessor?.resolution && (
        <>
          <label className="check" title={t('Die Auflösung folgt der Generierungsgröße.')}>
            <input
              id={id + '-pixel-perfect'}
              type="checkbox"
              checked={unit.pixelPerfect}
              onChange={(event) => controlnet.update(index, { pixelPerfect: event.currentTarget.checked })}
            />{' '}
            {t('Pixel Perfect')}
          </label>
          {!unit.pixelPerfect && (
            <NumberField
              id={id + '-resolution'}
              label={t('Auflösung')}
              title={t('Kantenlänge, in der der Vorverarbeiter das Bild auswertet')}
              value={unit.resolution}
              min={64}
              max={2048}
              step={64}
              row
              slider
              suffix="px"
              onChange={(resolution) => controlnet.update(index, { resolution })}
            />
          )}
        </>
      )}
      {preprocessor?.a && sliders.a !== undefined && (
        <SliderField
          id={id + '-a'}
          slider={preprocessor.a}
          value={sliders.a}
          onChange={(a) => controlnet.update(index, { a })}
        />
      )}
      {preprocessor?.b && sliders.b !== undefined && (
        <SliderField
          id={id + '-b'}
          slider={preprocessor.b}
          value={sliders.b}
          onChange={(b) => controlnet.update(index, { b })}
        />
      )}
      <label className="stack" title={t('Das ControlNet-Modell, das die erzeugte Karte beim Generieren auswertet')}>
        <span>{t('Modell')}</span>
        <Combobox
          id={id + '-model'}
          value={resolved.model ?? ''}
          disabled={!models.length}
          clearable={Boolean(unit.model)}
          placeholder={models.length ? t('Kein passendes Modell') : t('Keine Modelle gefunden')}
          options={models}
          onChange={(model) => controlnet.update(index, { model })}
        />
      </label>
      {mismatch && (
        <p className="field-note warn">{t('Dieses Modell gehört vermutlich zu einer anderen Modellfamilie.')}</p>
      )}
    </div>
  )
}

// How strongly and when the unit guides the sampler.
function InfluenceGroup({ entry, context }: { entry: Entry; context: UnitContext }) {
  const { t } = useTranslation()
  const { controlnet, hiresActive } = context
  const { unit, index } = entry
  const id = 'controlnet-' + (index + 1)
  const hires: { value: HiresOption; label: string; title: string }[] = [
    { value: 'both', label: t('Beide'), title: t('Render und Hires-Fix folgen der Unit') },
    { value: 'low', label: t('Render'), title: t('Nur der erste Render folgt der Unit') },
    { value: 'high', label: t('Hires-Fix'), title: t('Nur der Hires-Fix folgt der Unit') }
  ]
  return (
    <div className="faceswap-group">
      <h3>{t('Einfluss')}</h3>
      <NumberField
        id={id + '-weight'}
        label={t('Gewicht')}
        title={t('Wie stark das Bild der Karte folgt')}
        value={unit.weight}
        min={0}
        max={2}
        step={0.05}
        row
        slider
        onChange={(weight) => controlnet.update(index, { weight })}
      />
      <NumberField
        id={id + '-start'}
        label={t('Beginn')}
        title={t('Ab welchem Anteil der Schritte die Unit wirkt')}
        value={unit.start}
        min={0}
        max={1}
        step={0.01}
        row
        slider
        onChange={(start) =>
          controlnet.update(index, { start: Math.max(0, Math.round(Math.min(start, unit.end - 0.01) * 100) / 100) })
        }
      />
      <NumberField
        id={id + '-end'}
        label={t('Ende')}
        title={t('Bis zu welchem Anteil der Schritte die Unit wirkt. Früher aufhören lässt dem Prompt mehr Freiheit.')}
        value={unit.end}
        min={0}
        max={1}
        step={0.01}
        row
        slider
        onChange={(end) =>
          controlnet.update(index, { end: Math.min(1, Math.round(Math.max(end, unit.start + 0.01) * 100) / 100) })
        }
      />
      {hiresActive && (
        <div className="controlnet-rows">
          <Row
            id={id + '-hires'}
            label={t('Wirkt in')}
            title={t('Legt fest, ob die Unit im ersten Render, im Hires-Fix oder in beiden Durchgängen wirkt')}
          >
            <Segmented
              id={id + '-hires'}
              value={unit.hires}
              options={hires}
              labelledBy={id + '-hires-label'}
              onChange={(value) => controlnet.update(index, { hires: value })}
            />
          </Row>
        </div>
      )}
    </div>
  )
}

/** One ControlNet unit: whether it is on, its control image, preprocessor, model and influence. */
export function ControlNetUnit({ index, context }: { index: number; context: UnitContext }) {
  const { t } = useTranslation()
  const { controlnet } = context
  const entry = controlnet.units[index]
  const family = controlnet.options.point?.family
  const hasMatchingModel = controlnet.options.files.some((file) => !file.family || file.family === family)
  return (
    <div className="faceswap-panel controlnet-unit">
      <label className="check" title={t('Diese ControlNet-Unit beim Generieren aktivieren')}>
        <input
          id={'controlnet-' + (index + 1) + '-on'}
          type="checkbox"
          checked={entry.unit.on}
          onChange={(event) => controlnet.update(index, { on: event.currentTarget.checked })}
        />{' '}
        {t('Beim Generieren anwenden')}
      </label>
      {/* Without a matching model the section already says so above the tabs. */}
      {entry.unit.on && entry.problem && (entry.resolved.model || hasMatchingModel) && (
        <p className="field-note warn">{t(entry.problem)}</p>
      )}
      <ImageGroup entry={entry} context={context} />
      <ControlGroup entry={entry} context={context} />
      <InfluenceGroup entry={entry} context={context} />
    </div>
  )
}
