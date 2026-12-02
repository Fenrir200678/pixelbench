import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode
} from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { tools } from '../../editor/tools.js'
import { messageOf } from '../../helpers/async.js'
import { readStorage, writeStorage } from '../../helpers/storage.js'
import { useFormatTime } from '../../helpers/time.js'
import {
  removePrompt,
  restorePrompt,
  setPromptFavorite,
  usePromptHistory,
  type PromptEntry
} from '../../settings/promptHistory.js'
import type { Notice } from '../../types/editor.js'
import { Button } from '../../ui/Button.js'
import { Icon } from '../../ui/Icon.js'

// Filtering starts with the second character, so a single letter does not empty the list.
const minQuery = 2
const sortKey = 'pixelbench-prompt-history-sort'
type Sort = 'newest' | 'oldest'
type Tab = 'all' | 'favorites'
// Space between the panel and the inspector, and to the window edges.
const gap = 6
const panelWidth = 400
const minWidth = 300

/** Docks the panel to the left edge of the inspector, level with the prompt section. */
function dock(button: HTMLElement): CSSProperties {
  const inspector = button.closest('.inspector')?.getBoundingClientRect()
  const anchor = (button.closest('#prompt-settings') ?? button).getBoundingClientRect()
  const edge = inspector?.left ?? anchor.left
  // As wide as the space next to the inspector allows; in a narrow window it overlaps the inspector instead.
  const width = Math.min(panelWidth, Math.max(minWidth, edge - gap * 2), window.innerWidth - gap * 2)
  const right = Math.min(window.innerWidth - edge + gap, window.innerWidth - width - gap)
  const top = Math.max(gap, Math.min(anchor.top, window.innerHeight - 240))
  return { top, right, width, maxHeight: window.innerHeight - top - gap * 2 }
}

/** Submitted prompts, newest first. A click puts one back into the prompt field. */
export function PromptHistory({ onApply, notice }: { onApply: (entry: PromptEntry) => void; notice: Notice }) {
  const { t } = useTranslation()
  const formatTime = useFormatTime()
  const history = usePromptHistory()
  const [position, setPosition] = useState<CSSProperties>()
  const [tab, setTab] = useState<Tab>('all')
  const [query, setQuery] = useState('')
  const [activeId, setActiveId] = useState<string>()
  const [sort, setSort] = useState<Sort>(() =>
    readStorage<unknown>(sortKey, 'newest') === 'oldest' ? 'oldest' : 'newest'
  )
  // The last deleted entry, until the panel closes, the tab changes, or another one is deleted.
  const [removed, setRemoved] = useState<{ entry: PromptEntry; index: number; tabIndex: number }>()
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const tabList = useRef<HTMLDivElement>(null)
  const open = Boolean(history?.enabled) && position !== undefined

  function close(focus = false) {
    setPosition(undefined)
    setQuery('')
    setActiveId(undefined)
    setRemoved(undefined)
    if (focus) button.current?.focus()
  }

  useLayoutEffect(() => {
    if (!open) return
    const place = () => button.current && setPosition(dock(button.current))
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [open])

  useEffect(() => {
    if (!open) return
    // Focus moves into the panel without marking an entry; Tab reaches the search field or the first entry.
    const start = panel.current?.querySelector<HTMLElement>('#prompt-history-search') ?? panel.current
    start?.focus()
    const outside = (event: PointerEvent) => {
      const target = event.target as Node
      if (!panel.current?.contains(target) && !button.current?.contains(target)) close()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      close(true)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open])

  const entries = history?.enabled ? history.entries : []
  const favorites = entries.filter((entry) => entry.favorite)
  const scoped = tab === 'favorites' ? favorites : entries
  const trimmed = query.trim()
  const search = trimmed.length >= minQuery ? trimmed.toLowerCase() : ''
  const ordered = sort === 'newest' ? scoped : [...scoped].reverse()
  const shown = search
    ? ordered.filter((entry) => (entry.prompt + '\n' + entry.negative).toLowerCase().includes(search))
    : ordered
  // While searching, the first match is ready for Enter; ArrowDown/ArrowUp move through any visible list.
  const activeEntry =
    (activeId ? shown.find((entry) => entry.id === activeId) : undefined) ?? (search ? shown[0] : undefined)
  const activeEntryId = activeEntry?.id

  useLayoutEffect(() => {
    if (!open || !activeEntryId) return
    panel.current?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [open, activeEntryId])

  if (!history?.enabled) return null

  async function remove(entry: PromptEntry) {
    const index = entries.indexOf(entry)
    const tabIndex = scoped.indexOf(entry)
    try {
      await removePrompt(entry.id)
      setRemoved({ entry, index, tabIndex })
    } catch (error) {
      notice(messageOf(error))
    }
  }

  async function toggleFavorite(entry: PromptEntry) {
    try {
      await setPromptFavorite(entry.id, !entry.favorite)
    } catch (error) {
      notice(messageOf(error))
    }
  }

  async function undo() {
    if (!removed) return
    try {
      await restorePrompt(removed.entry, removed.index)
      setRemoved(undefined)
    } catch (error) {
      notice(messageOf(error))
    }
  }

  function selectTab(next: Tab) {
    if (next === tab) return
    setTab(next)
    setActiveId(undefined)
    setRemoved(undefined)
  }

  function applyEntry(entry: PromptEntry) {
    close()
    onApply(entry)
  }

  function handleSearchKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || !shown.length) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const currentIndex = activeEntry ? shown.indexOf(activeEntry) : -1
      const nextIndex =
        currentIndex === -1
          ? event.key === 'ArrowDown'
            ? 0
            : shown.length - 1
          : (currentIndex + (event.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length
      setActiveId(shown[nextIndex].id)
    } else if (event.key === 'Enter' && activeEntry) {
      event.preventDefault()
      applyEntry(activeEntry)
    }
  }

  function moveTab(event: ReactKeyboardEvent, current: Tab) {
    const order: Tab[] = ['all', 'favorites']
    let nextIndex = -1
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      const step = event.key === 'ArrowRight' ? 1 : -1
      nextIndex = (order.indexOf(current) + step + order.length) % order.length
    } else if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = order.length - 1
    if (nextIndex === -1) return
    event.preventDefault()
    selectTab(order[nextIndex])
    tabList.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex]?.focus()
  }

  function toggleSort() {
    const next = sort === 'newest' ? 'oldest' : 'newest'
    setSort(next)
    writeStorage(sortKey, next)
  }

  // Without a search, the undo row stays where the entry was, in either order.
  const undoAt = !removed
    ? -1
    : search
      ? 0
      : sort === 'newest'
        ? Math.min(removed.tabIndex, shown.length)
        : Math.max(0, shown.length - removed.tabIndex)

  const undoRow = removed && (
    <li key="removed" className="prompt-history-removed" role="status">
      <span>{t('Prompt gelöscht.')}</span>
      <Button id="prompt-history-undo" className="quiet compact" icon="undo" onClick={() => void undo()}>
        {t('Rückgängig')}
      </Button>
    </li>
  )

  return (
    <>
      <Button
        ref={button}
        id="prompt-history-button"
        className="quiet compact"
        icon="restore-session"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={t('Prompt-Verlauf')}
        onClick={() => (open ? close() : button.current && setPosition(dock(button.current)))}
      >
        {t('Verlauf')}
      </Button>
      {open &&
        createPortal(
          <div
            ref={panel}
            className="prompt-history-panel"
            role="dialog"
            tabIndex={-1}
            aria-labelledby="prompt-history-title"
            style={position}
          >
            <header>
              <h2 id="prompt-history-title">{t('Prompt-Verlauf')}</h2>
              <span className="prompt-history-count">
                {search ? t('{{shown}} von {{total}}', { shown: shown.length, total: scoped.length }) : ''}
              </span>
              <Button
                id="prompt-history-sort"
                className="quiet compact icon"
                icon={sort === 'newest' ? 'sort-newest' : 'sort-oldest'}
                aria-label={t('Sortierung umkehren')}
                title={t(sort === 'newest' ? 'Neueste zuerst' : 'Älteste zuerst')}
                onClick={toggleSort}
              />
              <Button
                className="quiet compact icon"
                icon="close"
                aria-label={t('Schließen')}
                onClick={() => close(true)}
              />
            </header>
            <div
              ref={tabList}
              className="prompt-history-tabs"
              role="tablist"
              aria-label={t('Ansicht im Prompt-Verlauf')}
            >
              <button
                id="prompt-history-tab-all"
                type="button"
                role="tab"
                aria-selected={tab === 'all'}
                aria-controls="prompt-history-tabpanel"
                tabIndex={tab === 'all' ? 0 : -1}
                onClick={() => selectTab('all')}
                onKeyDown={(event) => moveTab(event, 'all')}
              >
                <span>{t('Alle')}</span>
                <span className="prompt-history-tab-count">{entries.length}</span>
              </button>
              <button
                id="prompt-history-tab-favorites"
                type="button"
                role="tab"
                data-tab="favorites"
                aria-selected={tab === 'favorites'}
                aria-controls="prompt-history-tabpanel"
                tabIndex={tab === 'favorites' ? 0 : -1}
                onClick={() => selectTab('favorites')}
                onKeyDown={(event) => moveTab(event, 'favorites')}
              >
                <Icon name="star" />
                <span>{t('Favoriten')}</span>
                <span className="prompt-history-tab-count">{favorites.length}</span>
              </button>
            </div>
            <div
              id="prompt-history-tabpanel"
              className="prompt-history-body"
              role="tabpanel"
              aria-labelledby={tab === 'all' ? 'prompt-history-tab-all' : 'prompt-history-tab-favorites'}
            >
              {(scoped.length > 0 || query.length > 0) && (
                <div className="prompt-history-search">
                  <Icon name="search" />
                  <input
                    id="prompt-history-search"
                    type="search"
                    placeholder={t('Prompts durchsuchen')}
                    aria-label={t('Prompts durchsuchen')}
                    aria-controls="prompt-history-list"
                    aria-activedescendant={activeEntryId ? `prompt-history-entry-${activeEntryId}` : undefined}
                    autoComplete="off"
                    spellCheck={false}
                    value={query}
                    onChange={(event) => {
                      setQuery(event.target.value)
                      setActiveId(undefined)
                    }}
                    onKeyDown={handleSearchKeyDown}
                  />
                </div>
              )}
              <ul id="prompt-history-list" data-searching={Boolean(search) || undefined}>
                {shown.map((entry, index) => (
                  <HistoryEntry
                    key={entry.id}
                    before={index === undoAt ? undoRow : undefined}
                    entry={entry}
                    active={entry.id === activeEntryId}
                    search={search}
                    time={formatTime(entry.at, { date: true })}
                    onApply={() => applyEntry(entry)}
                    onToggleFavorite={() => void toggleFavorite(entry)}
                    onRemove={() => void remove(entry)}
                  />
                ))}
                {undoAt === shown.length && undoRow}
              </ul>
              {!shown.length && !removed && (
                <p className="prompt-history-empty">
                  {t(
                    search
                      ? 'Kein passender Prompt.'
                      : tab === 'favorites'
                        ? 'Noch keine Favoriten. Markiere einen Prompt mit dem Stern, um ihn hier zu behalten.'
                        : 'Noch keine Prompts. Jede Generierung speichert ihren Prompt hier.'
                  )}
                </p>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  )
}

/** Wraps every case-insensitive occurrence of the search term in <mark>. */
function Highlight({ text, search }: { text: string; search: string }) {
  if (!search) return text
  const parts: ReactNode[] = []
  const lower = text.toLowerCase()
  let from = 0
  for (let at = lower.indexOf(search); at !== -1; at = lower.indexOf(search, from)) {
    if (at > from) parts.push(text.slice(from, at))
    parts.push(<mark key={at}>{text.slice(at, at + search.length)}</mark>)
    from = at + search.length
  }
  parts.push(text.slice(from))
  return parts
}

function HistoryEntry({
  entry,
  active,
  search,
  time,
  before,
  onApply,
  onToggleFavorite,
  onRemove
}: {
  entry: PromptEntry
  active: boolean
  search: string
  time: string
  before?: ReactNode
  onApply: () => void
  onToggleFavorite: () => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  const tool = tools[entry.tool]
  const favoriteLabel = t(entry.favorite ? 'Aus Favoriten entfernen' : 'Als Favorit markieren')
  return (
    <>
      {before}
      <li
        id={`prompt-history-entry-${entry.id}`}
        className="prompt-history-entry"
        data-active={active || undefined}
        data-favorite={entry.favorite || undefined}
      >
        <button type="button" className="prompt-history-apply" title={entry.prompt} onClick={onApply}>
          <span className="prompt-history-text">
            <Highlight text={entry.prompt} search={search} />
          </span>
          {entry.negative && (
            <span className="prompt-history-negative">
              <em>{t('Negativ')}</em> <Highlight text={entry.negative} search={search} />
            </span>
          )}
          <span className="prompt-history-meta">
            <span className="prompt-history-tool">
              <Icon name={tool.glyph} />
              {t(tool.label)}
            </span>
            <time dateTime={entry.at}>{time}</time>
          </span>
        </button>
        <Button
          className="quiet compact icon prompt-history-favorite"
          icon="star"
          aria-pressed={Boolean(entry.favorite)}
          aria-label={favoriteLabel}
          title={favoriteLabel}
          onClick={onToggleFavorite}
        />
        <Button
          className="quiet compact icon prompt-history-remove"
          icon="trash"
          aria-label={t('Prompt aus dem Verlauf löschen')}
          title={t('Prompt aus dem Verlauf löschen')}
          onClick={onRemove}
        />
      </li>
    </>
  )
}
