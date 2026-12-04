import { ConfigError } from './error.ts'

export interface ContextEntry {
  kind: 'file' | 'sh' | 'text'
  /** A path, a command or the text itself, as written. */
  source: string
  maxBytes: number
}

/** Entries by name. Null removes an entry a wider level gave. */
export type ContextMap = Record<string, ContextEntry | null>

export const ENTRY_MAX_BYTES = 4000
export const CONTEXT_MARKERS = ['file', 'sh']
const LATER = ['mdq', 'outline']
const RESERVED = ['path', 'language', 'outline', 'code', 'part']

const isMap = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Reads a `context:` map: `name!file: path`, `name!sh: command`, `name: text`, `name: { from!file: path, max_bytes: n }`, `name: null`. */
export function contextOf(value: unknown, where: string): ContextMap {
  if (value === undefined || value === null) return {}
  if (!isMap(value)) throw new ConfigError(`${where}: context must be a map of named entries`)
  const entries: ContextMap = {}
  for (const [key, written] of Object.entries(value)) {
    const [name, marker] = split(key)
    const at = `${where}: context "${key}"`
    if (!/^[A-Za-z_]\w*$/.test(name)) throw new ConfigError(`${at}: the name must be an identifier, it becomes a section of the state`)
    if (RESERVED.includes(name)) throw new ConfigError(`${at}: "${name}" is a section lintobot sends itself; pick another name`)
    if (name in entries) throw new ConfigError(`${at}: "${name}" is given twice`)

    if (marker === undefined && written === null) {
      entries[name] = null
    } else if (marker === undefined && isMap(written)) {
      const { max_bytes = ENTRY_MAX_BYTES, ...rest } = written
      const [[fromKey, source] = []] = Object.entries(rest)
      const [from, fromMarker] = split(fromKey ?? '')
      if (Object.keys(rest).length !== 1 || from !== 'from') throw new ConfigError(`${at}: a map needs from (or from!file, from!sh) and may set max_bytes`)
      if (typeof max_bytes !== 'number' || max_bytes <= 0) throw new ConfigError(`${at}: max_bytes must be a positive number`)
      entries[name] = entry(fromMarker, source, max_bytes, at)
    } else {
      entries[name] = entry(marker, written, ENTRY_MAX_BYTES, at)
    }
  }
  return entries
}

function split(key: string): [string, string | undefined] {
  const mark = key.indexOf('!')
  return mark < 0 ? [key, undefined] : [key.slice(0, mark), key.slice(mark + 1)]
}

function entry(marker: string | undefined, source: unknown, maxBytes: number, at: string): ContextEntry {
  if (marker !== undefined && LATER.includes(marker)) throw new ConfigError(`${at}: !${marker} is not supported yet; use !file, !sh or plain text`)
  if (marker !== undefined && !CONTEXT_MARKERS.includes(marker)) throw new ConfigError(`${at}: unknown marker !${marker}; use !file, !sh or plain text`)
  if (typeof source !== 'string' || !source.trim()) throw new ConfigError(`${at}: the value must be text`)
  return { kind: (marker as 'file' | 'sh' | undefined) ?? 'text', source, maxBytes }
}
