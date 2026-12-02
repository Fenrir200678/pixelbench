import { useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { context2d } from '../image/canvas.js'
import type { Frame } from '../types/image.js'
import { Button } from './Button.js'
import { Modal } from './Modal.js'
import { Thumbnail } from './Thumbnail.js'
import { useZoomPan } from './useZoomPan.js'

/** One image of a lightbox. label: its full name in the header. short: its name in the filmstrip, label if missing. */
export type LightboxItem = { frame: Frame; label: string; short?: string }

// The image at its own pixel size. The stage places and scales it.
function FullImage({ frame, style }: { frame: Frame; style: CSSProperties }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    context2d(canvas.current!).putImageData(new ImageData(new Uint8ClampedArray(frame.pixels), frame.w, frame.h), 0, 0)
  }, [frame])
  return <canvas ref={canvas} width={frame.w} height={frame.h} style={style} />
}

/**
 * Full-window view of small previews: the mouse wheel zooms around the pointer, dragging pans. From 200 % the pixels
 * stay sharp, so mask and line edges can be judged. Several images share one view, so switching between them with
 * the filmstrip or the arrow keys compares the same place, such as a control image and its map.
 */
export function Lightbox({
  items,
  index,
  onIndex,
  onClose
}: {
  items: LightboxItem[]
  index: number
  onIndex: (index: number) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const activeIndex = index >= 0 && index < items.length ? index : 0
  const item = items[activeIndex]
  const { setStage, view, panProps, dragging, fit, zoomTo, actual } = useZoomPan(item?.frame.w ?? 0, item?.frame.h ?? 0)
  if (!item) return null
  // Zoom in image pixels per screen pixel, so 100 % is the original size on any display.
  const percent = view ? Math.round(view.scale * window.devicePixelRatio * 100) : 0

  function keys(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (step && items.length > 1) onIndex((activeIndex + step + items.length) % items.length)
    else if (event.key === '0') fit()
    else if (event.key === '1') actual()
    else if (event.key === '+' || event.key === '=') zoomTo((scale) => scale * 1.25)
    else if (event.key === '-') zoomTo((scale) => scale / 1.25)
    else return
    event.preventDefault()
  }

  return (
    <Modal id="lightbox" className="lightbox" onClose={onClose}>
      {/* Focusable without a tab stop: a click on the image keeps the focus here, so the shortcuts keep working. */}
      <div className="lightbox-body" tabIndex={-1} onKeyDown={keys}>
        <header className="lightbox-head">
          <div className="lightbox-title">
            <h2 id="lightbox-title" title={item.label}>
              {item.label}
            </h2>
            <span className="lightbox-size">
              {item.frame.w} × {item.frame.h} px
            </span>
          </div>
          {items.length > 1 && (
            <span className="lightbox-count">
              {activeIndex + 1} / {items.length}
            </span>
          )}
          <div className="lightbox-zoom" role="group" aria-label={t('Zoom')}>
            <Button
              className="quiet compact"
              icon="fit"
              aria-pressed={Boolean(view?.fit)}
              title={t('Ins Fenster einpassen (0)')}
              onClick={fit}
            >
              {' '}
              {t('Einpassen')}
            </Button>
            <Button
              className="quiet compact"
              aria-pressed={percent === 100}
              title={t('Originalgröße: ein Bildpixel pro Bildschirmpixel (1)')}
              onClick={() => actual()}
            >
              100 %
            </Button>
            <output className="lightbox-percent" aria-label={t('Zoomstufe')}>
              {percent} %
            </output>
          </div>
          <Button
            className="icon"
            icon="close"
            aria-label={t('Schließen')}
            title={t('Schließen (Esc)')}
            onClick={onClose}
          />
        </header>
        <div
          ref={setStage}
          className="lightbox-stage"
          data-crisp={percent >= 200}
          data-dragging={dragging}
          title={t('Mausrad zoomt, Ziehen verschiebt, Doppelklick wechselt zwischen Einpassen und 100 %')}
          onDoubleClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect()
            if (view?.fit) actual({ x: event.clientX - box.left, y: event.clientY - box.top })
            else fit()
          }}
          {...panProps}
        >
          {view && (
            <FullImage
              frame={item.frame}
              style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
            />
          )}
        </div>
        {/* Several images: a filmstrip to pick one, as the arrow keys do. It scrolls when the images do not fit. */}
        {items.length > 1 && (
          <div className="lightbox-strip" role="group" aria-label={t('Bilder')}>
            {items.map((entry, at) => (
              <button
                key={at}
                type="button"
                aria-pressed={at === activeIndex}
                title={entry.label}
                onClick={() => onIndex(at)}
              >
                <Thumbnail frame={entry.frame} />
                <span>{entry.short ?? entry.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </Modal>
  )
}
