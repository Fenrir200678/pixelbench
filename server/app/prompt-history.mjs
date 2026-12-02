import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { json, readJson, reject } from './http.mjs'
import { createQueue, writeAtomic } from './storage.mjs'

const endpoint = '/api/prompt-history'
const actions = ['record', 'remove', 'restore', 'clear', 'settings', 'favorite']
const tools = ['create', 'edit', 'inpaint', 'outpaint', 'upscale']
const textLimit = 16000
const limitRange = { min: 1, max: 500 }
const defaults = { enabled: true, limit: 100 }
const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/

const validLimit = (value) => Number.isInteger(value) && value >= limitRange.min && value <= limitRange.max
const validText = (value) => typeof value === 'string' && value.length <= textLimit
const validEntry = (entry) =>
  entry &&
  idPattern.test(entry.id) &&
  validText(entry.prompt) &&
  entry.prompt.trim() !== '' &&
  validText(entry.negative) &&
  tools.includes(entry.tool) &&
  Number.isFinite(Date.parse(entry.at)) &&
  (entry.favorite === undefined || typeof entry.favorite === 'boolean')
// Case and whitespace do not make a prompt new: "A  Fox" and "a fox" are the same entry.
const sameText = (text) => text.replace(/\s+/g, ' ').toLowerCase()
const entryKey = ({ prompt, negative }) => JSON.stringify([sameText(prompt), sameText(negative)])
const pick = ({ id, prompt, negative, tool, at, favorite }) =>
  favorite ? { id, prompt, negative, tool, at, favorite: true } : { id, prompt, negative, tool, at }

/** Keeps favorites safe when trimming to the limit by dropping the oldest non-favorites first. */
function trim(entries, limit) {
  let excess = entries.length - limit
  if (excess <= 0) return entries
  const kept = []
  for (let i = entries.length - 1; i >= 0; i--) {
    if (excess > 0 && !entries[i].favorite) {
      excess--
      continue
    }
    kept.push(entries[i])
  }
  return kept.reverse()
}

/** Parses a stored history. Anything unreadable starts over instead of blocking the editor. */
function parse(raw) {
  try {
    const stored = JSON.parse(raw)
    const entries = Array.isArray(stored?.entries) ? stored.entries.filter(validEntry).map(pick) : []
    const limit = validLimit(stored?.limit) ? stored.limit : defaults.limit
    const enabled = typeof stored?.enabled === 'boolean' ? stored.enabled : defaults.enabled
    return { enabled, limit, entries: trim(entries, limit) }
  } catch {
    return { ...defaults, entries: [] }
  }
}

export function createPromptHistory(runtime, origin) {
  const file = join(runtime, 'prompt-history.json')
  let state
  // One write at a time, so quick deletions and recordings never overwrite each other.
  const serialize = createQueue()

  async function load() {
    if (state) return state
    const raw = await readFile(file, 'utf8').catch((error) => {
      if (error.code !== 'ENOENT') throw error
    })
    return (state = raw === undefined ? { ...defaults, entries: [] } : parse(raw))
  }

  async function store(next) {
    await writeAtomic(file, JSON.stringify({ version: 1, ...next }), { mode: 0o600, flush: true })
    state = next
    return next
  }

  function record(current, input) {
    if (!current.enabled) return current
    if (!validText(input?.prompt) || !validText(input?.negative ?? '') || !tools.includes(input?.tool))
      reject('Invalid prompt history entry.')
    const prompt = input.prompt.trim()
    const negative = (input.negative ?? '').trim()
    if (!prompt) return current
    // The same prompt moves to the top with its latest wording, so repeated runs do not fill the list.
    const key = entryKey({ prompt, negative })
    const existing = current.entries.find((entry) => entryKey(entry) === key)
    const others = current.entries.filter((entry) => entryKey(entry) !== key)
    const entry = pick({
      id: randomUUID(),
      prompt,
      negative,
      tool: input.tool,
      at: new Date().toISOString(),
      favorite: existing?.favorite
    })
    return { ...current, entries: trim([entry, ...others], current.limit) }
  }

  function restore(current, input) {
    const entry = input?.entry
    if (!validEntry(entry) || !Number.isInteger(input.index) || input.index < 0) reject('Invalid prompt history entry.')
    if (current.entries.some((item) => item.id === entry.id)) return current
    const entries = [...current.entries]
    entries.splice(Math.min(input.index, entries.length), 0, pick(entry))
    return { ...current, entries: trim(entries, current.limit) }
  }

  function favorite(current, input) {
    if (typeof input?.id !== 'string' || typeof input?.favorite !== 'boolean') reject('Invalid prompt history entry.')
    const index = current.entries.findIndex((entry) => entry.id === input.id)
    if (index === -1 || Boolean(current.entries[index].favorite) === input.favorite) return current
    const entries = [...current.entries]
    entries[index] = pick({ ...entries[index], favorite: input.favorite })
    return { ...current, entries: trim(entries, current.limit) }
  }

  function settings(current, input) {
    const enabled = input?.enabled ?? current.enabled
    const limit = input?.limit ?? current.limit
    if (typeof enabled !== 'boolean') reject('Invalid prompt history setting.')
    if (!validLimit(limit)) reject(`The prompt history limit must be between ${limitRange.min} and ${limitRange.max}.`)
    const entries = trim(current.entries, limit)
    if (enabled === current.enabled && limit === current.limit && entries === current.entries) return current
    return { enabled, limit, entries }
  }

  function change(current, action, input) {
    if (action === 'record') return record(current, input)
    if (action === 'restore') return restore(current, input)
    if (action === 'favorite') return favorite(current, input)
    if (action === 'settings') return settings(current, input)
    if (action === 'clear') return current.entries.length ? { ...current, entries: [] } : current
    const entries = current.entries.filter((entry) => entry.id !== input?.id)
    return entries.length === current.entries.length ? current : { ...current, entries }
  }

  return async function handlePromptHistory(req, res, url) {
    const path = url.pathname
    const action = path.slice(endpoint.length + 1)
    if (path !== endpoint && !(path.startsWith(endpoint + '/') && actions.includes(action)))
      reject('Prompt history address not found.', 404)
    if (req.method === 'GET' && path === endpoint) return json(res, 200, await serialize(load))
    if (req.method !== 'POST' || path === endpoint) reject('Unsupported prompt history request.', 405)
    if (req.headers.origin !== origin) reject('This action requires a same-origin request.', 403)
    const input = await readJson(req, 64 * 1024)
    return json(
      res,
      200,
      await serialize(async () => {
        const current = await load()
        const next = change(current, action, input)
        return next === current ? current : store(next)
      })
    )
  }
}
