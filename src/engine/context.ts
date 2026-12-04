import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { ContextEntry, ContextMap } from '../config/context.ts'
import type { Applied, Config } from '../config/load.ts'
import { head } from '../files/pieces.ts'

const SHELL_TIMEOUT_MS = 10_000

/** `$FILE`, `$DIR`, `$STEM`, `$EXT` of the file being linted. */
export function fileVariables(file: string): Record<string, string> {
  const ext = path.extname(file)
  return { FILE: file, DIR: path.dirname(file), STEM: path.basename(file, ext), EXT: ext.slice(1) }
}

export interface RuleContext {
  /** The sections to add to the state, by name. */
  sections: Record<string, string>
  /** Why an entry the rule itself asks for could not be read: the rule cannot be judged without it. */
  missing?: string
}

/**
 * The context of each rule for one file: top level, then the rule's `files` entry, then the rule, merged by name.
 * An entry that cannot be read is left out; only one written on the rule itself is a reason to skip the rule.
 * Each entry is read once per file, whatever number of rules carry it.
 */
export function contextFor(file: string, config: Config) {
  const variables = fileVariables(file)
  const read = new Map<ContextEntry, string | Error>()
  const textOf = (entry: ContextEntry) => {
    if (!read.has(entry)) read.set(entry, attempt(() => head(load(entry, variables, config), entry.maxBytes)))
    return read.get(entry)!
  }

  return ({ rule, entry: group }: Applied): RuleContext => {
    const merged: ContextMap = { ...config.context, ...group.context, ...rule.context }
    const result: RuleContext = { sections: {} }
    for (const [name, entry] of Object.entries(merged)) {
      if (!entry) continue
      const text = textOf(entry)
      if (typeof text === 'string') result.sections[name] = text
      else if (rule.context[name] === entry) result.missing ??= `context "${name}": ${text.message}`
    }
    return result
  }
}

function attempt(read: () => string): string | Error {
  try {
    return read()
  } catch (error) {
    return error as Error
  }
}

function load(entry: ContextEntry, variables: Record<string, string>, config: Config): string {
  if (entry.kind === 'text') return entry.source
  const folder = path.dirname(config.file)

  if (entry.kind === 'file') {
    const name = entry.source.replace(/\$\{?(FILE|DIR|STEM|EXT)\b\}?/g, (_, variable) => variables[variable])
    const target = path.resolve(folder, name)
    if (!fs.statSync(target, { throwIfNoEntry: false })?.isFile()) throw new Error(`no file ${name}`)
    return fs.readFileSync(target, 'utf8')
  }

  if (!config.shell) throw new Error('commands are off (--no-shell)')
  const ran = spawnSync(entry.source, { shell: true, cwd: folder, env: { ...process.env, ...variables }, timeout: SHELL_TIMEOUT_MS, encoding: 'utf8' })
  if (ran.error) throw new Error(`the command did not finish: ${ran.error.message}`)
  if (ran.status !== 0) throw new Error(`the command failed with ${ran.status}: ${ran.stderr.trim().split('\n')[0] ?? ''}`.replace(/: $/, ''))
  return ran.stdout
}
