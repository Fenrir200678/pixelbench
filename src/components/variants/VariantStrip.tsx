import { useTranslation } from 'react-i18next'
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type Ref } from 'react'
import { seedless, type Variant } from '../../editor/generation.js'
import { sizeLabel } from '../../editor/geometry.js'
import { applyVariantKey, clearVariantsKey, toggleVariantsKey } from '../../editor/tools.js'
import type { Status } from '../../types/api.js'
import type { Frame } from '../../types/image.js'
import { Button } from '../../ui/Button.js'
import { Icon } from '../../ui/Icon.js'
import { Thumbnail } from '../../ui/Thumbnail.js'

export type VariantMenuActions = {
  canSave: boolean
  canReplay: (variant: Variant) => boolean
  onApply: (variant: Variant) => void
  onSave: (variant: Variant) => void
  onCopy: (variant: Variant) => void
  onBaseline: (variant: Variant) => void
  onUseSeed: (seed: number) => void
  onReplay: (variant: Variant) => void
  onRemove: (index: number) => void
}

function VariantCard({
  item,
  index,
  selected,
  baseline,
  status,
  buttonRef,
  onSelect,
  onContextMenu
}: {
  item: Variant
  index: number
  selected: boolean
  baseline: boolean
  status?: Status
  buttonRef?: Ref<HTMLButtonElement>
  onSelect: (index: number) => void
  onContextMenu?: (event: MouseEvent<HTMLButtonElement>, index: number) => void
}) {
  const { t } = useTranslation()
  const run = item.prepared.request
  // Plain Extras jobs have no seed. Their variants show the result size instead.
  const detail = seedless(run) ? sizeLabel(...run.size) + ' px' : 'Seed ' + run.seed
  const name = t('Variante ') + (index + 1) + ' · ' + detail
  const workflow = status?.profiles.find((p) => p.id === run.profile)
  const title = [
    name,
    (workflow?.name ?? run.profile) + ' · ' + sizeLabel(...run.size) + ' px',
    ...Object.entries(run.parameters).map(([key, val]) => t(workflow?.parameters[key]?.label ?? key) + ' ' + val),
    ...Object.values(run.models ?? {})
  ].join('\n')
  // Cards follow the image shape within limits, so very wide or tall results stay readable in the strip.
  const ratio = Math.min(2, Math.max(0.6, item.frame.w / item.frame.h))
  return (
    <Button
      className="variant-card"
      data-baseline={baseline}
      title={title}
      aria-label={name}
      aria-pressed={selected}
      aria-description={baseline ? t('Aktuelles Startbild') : undefined}
      style={{ aspectRatio: ratio }}
      ref={buttonRef}
      onClick={() => onSelect(index)}
      onContextMenu={onContextMenu ? (event) => onContextMenu(event, index) : undefined}
    >
      <Thumbnail frame={item.frame} />
      <span className="variant-index" aria-hidden="true">
        {index + 1}
      </span>
      <span className="variant-detail">{detail}</span>
    </Button>
  )
}

/**
 * The open image that the next job starts from, pinned before the variants. A variant only becomes the source
 * through Apply or Set as starting image, so this card shows what Img2Img, Edit and Inpaint really use.
 */
function SourceCard({
  frame,
  shown,
  unused,
  onShow
}: {
  frame: Frame
  shown: boolean
  unused: boolean
  onShow: () => void
}) {
  const { t } = useTranslation()
  const ratio = Math.min(2, Math.max(0.6, frame.w / frame.h))
  return (
    <>
      <Button
        id="variant-source"
        className="variant-card variant-source"
        data-unused={unused || undefined}
        title={
          unused
            ? t('Quellbild · Erstellen ohne Img2Img verwendet es nicht')
            : t('Quellbild · Der nächste Job startet von diesem Bild')
        }
        aria-label={t('Quellbild anzeigen')}
        aria-pressed={shown}
        style={{ aspectRatio: ratio }}
        onClick={onShow}
      >
        <Thumbnail frame={frame} />
        <span className="variant-badge variant-source-badge">{t('Quelle')}</span>
        <span className="variant-detail">{sizeLabel(frame.w, frame.h)} px</span>
      </Button>
      <span className="variant-divider" aria-hidden="true" />
    </>
  )
}

/** Stands in for the variant that is being rendered, at the end of the strip. */
function PendingCard({ progress, preview }: { progress?: number; preview?: string }) {
  const { t } = useTranslation()
  // The card takes the shape of the live preview once the first frame arrives.
  const [ratio, setRatio] = useState(1)
  const percent = progress ? Math.round(progress * 100) : undefined
  return (
    <div
      id="variant-pending"
      className="variant-card variant-pending"
      role="status"
      aria-label={t('Variante wird erstellt')}
      data-preview={Boolean(preview) || undefined}
      style={{ aspectRatio: ratio }}
    >
      {preview && (
        <img
          src={preview}
          alt=""
          onLoad={(event) => {
            const { naturalWidth: w, naturalHeight: h } = event.currentTarget
            if (w && h) setRatio(Math.min(2, Math.max(0.6, w / h)))
          }}
        />
      )}
      <span className="variant-pending-label">{percent !== undefined ? percent + ' %' : t('Startet …')}</span>
      <progress max={1} value={progress ?? undefined} aria-hidden="true" />
    </div>
  )
}

/** Opens and closes the variant strip and clears all previews. Sits at the left of the canvas toolbar. */
export function VariantsToggle({
  open,
  count,
  position,
  disabled,
  canClear,
  onToggle,
  onClear
}: {
  open: boolean
  count: number
  /** 1-based position of the shown variant, if one is shown. */
  position?: number
  disabled: boolean
  canClear: boolean
  onToggle: () => void
  onClear: () => void
}) {
  const { t } = useTranslation()
  return (
    <>
      <Button
        id="variants-toggle"
        className="quiet compact workspace-panel-toggle"
        icon="image"
        aria-label={t('Varianten')}
        aria-expanded={open}
        aria-controls={open ? 'variants-panel' : undefined}
        title={`${t('Varianten')} (${toggleVariantsKey.replace('Shift', t('Umschalt'))})`}
        aria-keyshortcuts={toggleVariantsKey}
        disabled={disabled}
        onClick={onToggle}
      >
        <span>{t('Varianten')}</span>
        {count > 0 && (
          <span id="variant-counter" className="toggle-count">
            {position ? position + '/' : ''}
            {count}
          </span>
        )}
      </Button>
      <Button
        id="clear-variants"
        className="icon quiet compact"
        icon="trash"
        title={`${t('Alle Vorschauen löschen')} (${clearVariantsKey.replace('Shift', t('Umschalt'))})`}
        aria-label={t('Alle Vorschauen löschen')}
        aria-keyshortcuts={clearVariantsKey}
        disabled={disabled || !canClear}
        onClick={onClear}
      />
    </>
  )
}

type QuickAction = { label: string; disabled: boolean; run: () => void }

/** Variant actions live in the canvas toolbar, so they stay reachable while the strip is collapsed. */
export function VariantActions({
  selected,
  canReplay,
  canSave,
  quickUpscale,
  quickDetail,
  onReplay,
  onSave,
  onDismiss,
  onRemove,
  onApply
}: {
  selected: boolean
  canReplay: boolean
  canSave: boolean
  quickUpscale?: QuickAction
  quickDetail?: QuickAction
  onReplay: () => void
  onSave: () => void
  onDismiss: () => void
  onRemove: () => void
  onApply: () => void
}) {
  const { t } = useTranslation()
  return (
    <>
      <Button
        id="replay"
        className="icon"
        icon="repeat"
        title={t('Mit diesen Einstellungen erneut ausführen')}
        aria-label={t('Mit diesen Einstellungen erneut ausführen')}
        disabled={!canReplay}
        onClick={onReplay}
      />
      <Button
        id="save-variant"
        className="icon"
        icon="save"
        title={t('Variante speichern')}
        aria-label={t('Variante speichern')}
        disabled={!selected || !canSave}
        onClick={onSave}
      />
      <Button
        id="dismiss-preview"
        className="icon"
        icon="close"
        title={t('Arbeitsbild anzeigen (Esc)')}
        aria-label={t('Vorschau schließen')}
        disabled={!selected}
        onClick={onDismiss}
      />
      <Button
        id="delete-variant"
        className="icon"
        icon="trash"
        title={t('Variante entfernen (Entf)')}
        aria-label={t('Variante entfernen')}
        disabled={!selected}
        onClick={onRemove}
      />
      {quickUpscale && (
        <Button
          id="quick-upscale"
          className="secondary compact"
          icon="upscale"
          title={t('Mit Seed, Prompt und Profil dieser Variante hochskalieren und Details nachrendern')}
          disabled={quickUpscale.disabled}
          onClick={quickUpscale.run}
        >
          {' '}
          {quickUpscale.label}
        </Button>
      )}
      {quickDetail && (
        <Button
          id="quick-detail"
          className="secondary compact"
          icon="detail"
          title={t('Detailer mit den aktuellen Detailer-Einstellungen auf diese Variante anwenden')}
          disabled={!selected || quickDetail.disabled}
          onClick={quickDetail.run}
        >
          {' '}
          {quickDetail.label}
        </Button>
      )}
      <Button
        id="apply"
        className="primary compact"
        icon="check"
        title={`${t('Variante als Arbeitsbild übernehmen')} (${applyVariantKey})`}
        aria-keyshortcuts={applyVariantKey}
        disabled={!selected}
        onClick={onApply}
      >
        {' '}
        {t('Übernehmen')}
      </Button>
    </>
  )
}

function VariantContextMenu({
  variant,
  index,
  x,
  y,
  actions,
  onClose
}: {
  variant: Variant
  index: number
  x: number
  y: number
  actions: VariantMenuActions
  onClose: () => void
}) {
  const { t } = useTranslation()
  const menuRef = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ left: x, top: y })

  useLayoutEffect(() => {
    const el = menuRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const margin = 8
    const left = Math.max(margin, Math.min(x, window.innerWidth - rect.width - margin))
    const top = Math.max(margin, Math.min(y, window.innerHeight - rect.height - margin))
    setPosition({ left, top })
  }, [x, y])

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) onClose()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    window.addEventListener('resize', onClose)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
      window.removeEventListener('resize', onClose)
    }
  }, [onClose])

  const run = (fn: () => void) => {
    onClose()
    fn()
  }
  const hasSeed = !seedless(variant.prepared.request)
  return (
    <div
      ref={menuRef}
      className="menu variant-context-menu"
      role="menu"
      aria-label={t('Variante ') + (index + 1)}
      style={{ left: position.left, top: position.top }}
    >
      <button type="button" role="menuitem" onClick={() => run(() => actions.onApply(variant))}>
        <Icon name="check" />
        <span>{t('Übernehmen')}</span>
      </button>
      <button
        type="button"
        role="menuitem"
        disabled={!actions.canSave}
        onClick={() => run(() => actions.onSave(variant))}
      >
        <Icon name="save" />
        <span>{t('Variante speichern')}</span>
      </button>
      <button type="button" role="menuitem" onClick={() => run(() => actions.onCopy(variant))}>
        <Icon name="copy" />
        <span>{t('Bild kopieren')}</span>
      </button>
      <button type="button" role="menuitem" onClick={() => run(() => actions.onBaseline(variant))}>
        <Icon name="baseline" />
        <span>{t('Als Startbild setzen')}</span>
      </button>
      {hasSeed && (
        <button
          type="button"
          role="menuitem"
          onClick={() => run(() => actions.onUseSeed(variant.prepared.request.seed))}
        >
          <Icon name="lock" />
          <span>{t('Seed übernehmen')}</span>
        </button>
      )}
      <button
        type="button"
        role="menuitem"
        disabled={!actions.canReplay(variant)}
        onClick={() => run(() => actions.onReplay(variant))}
      >
        <Icon name="repeat" />
        <span>{t('Erneut ausführen')}</span>
      </button>
      <hr />
      <button type="button" role="menuitem" onClick={() => run(() => actions.onRemove(index))}>
        <Icon name="trash" />
        <span>{t('Entfernen')}</span>
      </button>
    </div>
  )
}

export function VariantStrip({
  items,
  selected,
  index,
  baseline,
  status,
  onSelect,
  menuActions,
  pending,
  source
}: {
  items: Variant[]
  selected?: Variant
  index: number
  baseline?: Frame
  status?: Status
  onSelect: (index: number) => void
  menuActions?: VariantMenuActions
  /** Progress of a running generation, shown as a placeholder card. */
  pending?: { progress?: number; preview?: string }
  /** The open image the next job starts from. */
  source?: { frame: Frame; unused: boolean; shown: boolean; onShow: () => void }
}) {
  const { t } = useTranslation()
  const activeCard = useRef<HTMLButtonElement>(null)
  const [contextMenu, setContextMenu] = useState<{ index: number; x: number; y: number }>()
  useLayoutEffect(() => {
    activeCard.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [selected, items, source?.frame])
  const strip = useRef<HTMLDivElement>(null)
  const rendering = Boolean(pending)
  useLayoutEffect(() => {
    if (rendering) strip.current?.scrollTo({ left: strip.current.scrollWidth })
  }, [rendering])
  const menuVariant = contextMenu ? items[contextMenu.index] : undefined

  return (
    <section
      id="variants"
      className="variants"
      aria-label={t('Varianten')}
      hidden={!items.length && !pending && !source}
    >
      <div
        id="variant-strip"
        ref={strip}
        className="variant-strip"
        aria-label={t('Vorschläge auswählen')}
        onScroll={() => setContextMenu(undefined)}
      >
        {source && (
          <SourceCard frame={source.frame} shown={source.shown} unused={source.unused} onShow={source.onShow} />
        )}
        {items.map((item, i) => (
          <VariantCard
            key={item.id}
            item={item}
            index={i}
            selected={i === index || (index < 0 && Boolean(source?.shown) && item.frame === source?.frame)}
            baseline={baseline === item.frame}
            status={status}
            buttonRef={i === index || (index < 0 && item.frame === source?.frame) ? activeCard : undefined}
            onSelect={onSelect}
            onContextMenu={
              menuActions
                ? (event, cardIndex) => {
                    event.preventDefault()
                    setContextMenu({ index: cardIndex, x: event.clientX, y: event.clientY })
                  }
                : undefined
            }
          />
        ))}
        {pending && <PendingCard progress={pending.progress} preview={pending.preview} />}
      </div>
      {menuActions && menuVariant && contextMenu && (
        <VariantContextMenu
          variant={menuVariant}
          index={contextMenu.index}
          x={contextMenu.x}
          y={contextMenu.y}
          actions={menuActions}
          onClose={() => setContextMenu(undefined)}
        />
      )}
    </section>
  )
}
