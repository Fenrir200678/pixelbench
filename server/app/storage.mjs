import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/** Serializes async operations on one resource while keeping the chain healthy after errors. */
export function createQueue() {
  let pending = Promise.resolve()
  return (run) => {
    const operation = pending.then(run)
    pending = operation.catch(() => {})
    return operation
  }
}

/** Writes a file via a temporary sibling so readers never observe partial content. */
export async function writeAtomic(file, content, options) {
  await mkdir(dirname(file), { recursive: true })
  const temporary = file + '.next'
  await writeFile(temporary, content, options)
  await rename(temporary, file)
}

/** Reads and parses a JSON file, returning fallback if missing or malformed. */
export async function readJsonSafe(file, fallback = null) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return fallback
  }
}
