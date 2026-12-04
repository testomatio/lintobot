import { execFileSync } from 'node:child_process'

export interface DiffScope {
  /** A branch, tag or commit: files changed since the current branch left it. Without it, since the last commit. */
  ref?: string
  /** Only what is staged for the next commit. */
  staged?: boolean
}

export class GitError extends Error {
  constructor(message: string, readonly hint?: string) {
    super(message)
  }
}

/** Room for the file list of a very large change. */
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024

function git(args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: MAX_OUTPUT_BYTES })
}

const list = (output: string) => output.split('\0').filter(Boolean)

/** True when `ref` names a commit in the repository of the working directory. */
export function isRevision(ref: string): boolean {
  try {
    git(['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`])
    return true
  } catch {
    return false
  }
}

/** Lines a change adds to a file, as they are after the change. `start` and `end` count from 1. */
export interface Hunk {
  start: number
  end: number
  text: string
}

export interface Change {
  /** The files the change touches and that still exist, as paths from the working directory. Deleted files are left out. */
  files: string[]
  /** The lines the change adds to a file; null when the whole file is new. Empty when it only removes lines. */
  added(file: string): Hunk[] | null
}

/** The added lines of a `git diff -U0` of one file. Null for a file that did not exist before. */
export function addedLines(patch: string): Hunk[] | null {
  const body = patch.search(/^@@ /m)
  if (body < 0) return []
  if (/^--- \/dev\/null$/m.test(patch.slice(0, body))) return null
  const hunks: Hunk[] = []
  let lines: string[] | undefined
  for (const line of patch.slice(body).split('\n')) {
    const [, start, count = '1'] = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line) ?? []
    if (start) {
      lines = undefined
      if (count === '0') continue
      lines = []
      hunks.push({ start: Number(start), end: Number(start) + Number(count) - 1, text: '' })
    } else if (lines && line.startsWith('+')) {
      lines.push(line.slice(1))
      hunks.at(-1)!.text = `${lines.join('\n')}\n`
    }
  }
  return hunks
}

/**
 * What a change touches under the working directory. Against a ref: everything since the branch left
 * it, committed or not, and new files git does not track yet.
 */
export function changes(scope: DiffScope): Change {
  try {
    git(['rev-parse', '--is-inside-work-tree'])
  } catch {
    throw new GitError('--diff and --staged need a git repository', 'Run inside the repository, or name the files instead')
  }
  const names = ['diff', '--name-only', '-z', '--relative', '--diff-filter=d']
  const patch = ['diff', '-U0', '--no-color', '--no-ext-diff', '--relative']
  const lines = (against: string) => (file: string) => addedLines(git([...patch, against, '--', file]))
  if (scope.staged) return { files: list(git([...names, '--cached', '--'])), added: lines('--cached') }

  let base = 'HEAD'
  if (scope.ref) {
    if (!isRevision(scope.ref)) throw new GitError(`--diff: git does not know "${scope.ref}"`, 'Give a branch, tag or commit, for example --diff origin/main')
    try {
      base = git(['merge-base', scope.ref, 'HEAD']).trim()
    } catch {
      throw new GitError(`--diff: no common history with "${scope.ref}"`, 'A shallow clone hides it: fetch more history (git fetch --unshallow, or fetch-depth: 0 in CI)')
    }
  }
  const untracked = list(git(['ls-files', '-z', '--others', '--exclude-standard']))
  let tracked: string[]
  try {
    tracked = list(git([...names, base, '--']))
  } catch {
    // A repository with no commit yet: everything in it is new.
    return { files: [...new Set([...list(git(['ls-files', '-z'])), ...untracked])].sort(), added: () => null }
  }
  const fresh = new Set(untracked)
  const added = lines(base)
  return { files: [...new Set([...tracked, ...untracked])].sort(), added: file => (fresh.has(file) ? null : added(file)) }
}
