import { useEffect, useRef, useState } from 'react'
import { readStorage, writeStorage } from '../helpers/storage.js'
import type { Notice } from '../types/editor.js'

/** State backed by localStorage with a single failure notice when persistence is blocked. */
export function usePersistedState<T extends object>(
  key: string,
  initial: T | ((stored: Partial<T>) => T),
  notice: Notice
) {
  const [value, setValue] = useState<T>(() => {
    const stored = readStorage<Partial<T>>(key, {})
    return typeof initial === 'function' ? initial(stored) : { ...initial, ...stored }
  })
  const stored = useRef(true)
  useEffect(() => {
    const ok = writeStorage(key, value)
    if (!ok && stored.current) notice('Einstellungen konnten in diesem Browser nicht gespeichert werden.')
    stored.current = ok
  }, [key, value, notice])
  return [value, setValue] as const
}
