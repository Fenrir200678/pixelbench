import { useTranslation } from 'react-i18next'
import type { ControlNet } from '../../hooks/useControlNet.js'
import type { Frame } from '../../types/image.js'
import { Button } from '../../ui/Button.js'
import type { LightboxItem } from '../../ui/Lightbox.js'
import { useLightbox } from '../../ui/useLightbox.js'
import { ZoomThumbnail } from '../../ui/Thumbnail.js'
import type { useImageDrop } from './useImageDrop.js'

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
export function SignalPath({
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
