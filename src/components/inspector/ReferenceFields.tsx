import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Frame } from '../../types/image.js'
import { Button } from '../../ui/Button.js'
import { Icon } from '../../ui/Icon.js'
import { ZoomThumbnail } from '../../ui/Thumbnail.js'
import { useLightbox } from '../../ui/useLightbox.js'

const referenceDrag = 'application/x-pixelbench-reference'

type DisplayedImage = { id: string; frame: Frame; name: string }

/** Reference images grid for multi-image editing profiles (<image1>, <image2>, ...). */
export function ReferenceFields({
  image,
  images,
  count,
  limit,
  onAdd,
  onDrop,
  onRemove,
  onMove,
  onReplace
}: {
  image?: Frame
  images: DisplayedImage[]
  count: number
  limit: number
  onAdd: () => void
  onDrop: (files: File[]) => void
  onRemove: (id: string) => void
  onMove: (from: string, to: string) => void
  onReplace: (id: string, file: File) => void
}) {
  const { t } = useTranslation()
  const lightbox = useLightbox()
  const [dragging, setDragging] = useState(false)
  const [dropTarget, setDropTarget] = useState<string>()
  /** Reference count before the last removal for this image; the notice shows until a reference is added again. */
  const [removed, setRemoved] = useState<{ count: number; image?: Frame }>({ count: 0 })
  const removedFrom = removed.image === image ? removed.count : 0

  return (
    <details
      id="reference-settings"
      className="section reference-area collapsible-section"
      open
      data-dragging={dragging}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.stopPropagation()
        event.dataTransfer.dropEffect = count < limit ? 'copy' : 'none'
        setDragging(true)
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        event.stopPropagation()
        setDragging(false)
        onDrop(Array.from(event.dataTransfer.files).slice(0, Math.max(0, limit - count)))
      }}
    >
      <summary>
        <h2>{t('Referenz')}</h2>
        <span className="reference-count">
          {images.length} / {limit + 1}
        </span>
        <Icon name="chevron" />
      </summary>
      <div className="section-content">
        {lightbox.element}
        <div className="reference-grid">
          {images.map((item, i) => (
            <div
              key={item.id}
              className="reference-card"
              title={item.name}
              draggable={i > 0}
              data-target={dropTarget === item.id}
              onDragStart={(event) => {
                event.dataTransfer.setData(referenceDrag, item.id)
                event.dataTransfer.effectAllowed = 'move'
              }}
              onDragOver={(event) => {
                if (i === 0) return
                const types = event.dataTransfer.types
                if (!types.includes('Files') && !types.includes(referenceDrag)) return
                event.preventDefault()
                event.stopPropagation()
                event.dataTransfer.dropEffect = types.includes('Files') ? 'copy' : 'move'
                setDropTarget(item.id)
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(undefined)
              }}
              onDragEnd={() => setDropTarget(undefined)}
              onDrop={(event) => {
                if (i === 0) return
                event.preventDefault()
                event.stopPropagation()
                setDropTarget(undefined)
                setDragging(false)
                const from = event.dataTransfer.getData(referenceDrag)
                const file = event.dataTransfer.files[0]
                if (from) onMove(from, item.id)
                else if (file) onReplace(item.id, file)
              }}
            >
              <ZoomThumbnail
                frame={item.frame}
                label={`<image${i + 1}>`}
                onOpen={() =>
                  lightbox.open(
                    images.map((entry, at) => ({
                      frame: entry.frame,
                      label: `<image${at + 1}> ${entry.name}`,
                      short: `<image${at + 1}>`
                    })),
                    i
                  )
                }
              />
              <code>{`<image${i + 1}>`}</code>
              <span>{i === 0 ? t('Startbild') : item.name}</span>
              {i > 0 && (
                <Button
                  className="reference-remove icon compact"
                  icon="close"
                  aria-label={t('Referenzbild entfernen') + ` <image${i + 1}>`}
                  onClick={() => {
                    setRemoved({ count, image })
                    onRemove(item.id)
                  }}
                />
              )}
            </div>
          ))}
        </div>
        {count < removedFrom && (
          <p className="field-note reference-notice" role="status">
            {t('Referenz entfernt. Die Bildverweise im Prompt bleiben unverändert.')}
          </p>
        )}
        <Button
          id="ref-add"
          className="reference-add quiet compact"
          icon="plus"
          onClick={onAdd}
          disabled={count >= limit || !image}
        >
          {t('Referenzbilder hinzufügen')}
        </Button>
        <p className="field-note">{t('Bilder hierher ziehen · < im Prompt für Bildauswahl')}</p>
      </div>
    </details>
  )
}
