import fs from 'node:fs'
import path from 'node:path'
import picomatch from 'picomatch'
import { languageOf } from '../facts/language.ts'

export const DEFAULT_IGNORE = ['**/node_modules/**', '**/.git/**', '**/.lintobot/**', '**/.env*', '**/*.pem', '**/*.key', '**/*.min.js']
const SKIP_DIRS = new Set(['node_modules', '.git', '.lintobot'])

export function matcher(patterns: string[]): (file: string) => boolean {
  const matches = picomatch(patterns, { dot: true })
  return file => matches(file)
}

function walk(dir: string): string[] {
  const found: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.posix.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) found.push(...walk(file))
    } else if (entry.isFile()) {
      found.push(file)
    }
  }
  return found
}

const isCode = (file: string) => languageOf(path.extname(file).slice(1).toLowerCase()) !== undefined

/**
 * The files to lint, as paths from the working directory. `args` are files, directories or globs;
 * with none, everything under the working directory. `patterns` are the config's own; without them
 * (no config file) a named file is taken as it is and a directory or glob gives its code files.
 */
export function findFiles(args: string[], patterns: string[] | null, ignore: string[]): string[] {
  const ignored = matcher([...DEFAULT_IGNORE, ...ignore])
  const wanted = patterns ? matcher(patterns) : null
  const files = new Set<string>()
  const add = (file: string, named = false) => {
    const relative = path.posix.normalize(file.split(path.sep).join('/'))
    if (ignored(relative)) return
    if (wanted ? wanted(relative) : named || isCode(relative)) files.add(relative)
  }

  if (args.length === 0) walk('.').forEach(file => add(file))
  for (const arg of args) {
    const stat = fs.statSync(arg, { throwIfNoEntry: false })
    if (stat?.isFile()) add(arg, true)
    else if (stat?.isDirectory()) walk(arg).forEach(file => add(file))
    else walk('.').filter(matcher([arg])).forEach(file => add(file))
  }
  return [...files].sort()
}
