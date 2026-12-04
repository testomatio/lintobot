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

/**
 * The files under the working directory that the change touches and that still exist, as paths from
 * the working directory. Against a ref: everything since the branch left it, committed or not, and
 * new files git does not track yet. Deleted files are left out.
 */
export function changedFiles(scope: DiffScope): string[] {
  try {
    git(['rev-parse', '--is-inside-work-tree'])
  } catch {
    throw new GitError('--diff and --staged need a git repository', 'Run inside the repository, or name the files instead')
  }
  const names = ['diff', '--name-only', '-z', '--relative', '--diff-filter=d']
  if (scope.staged) return list(git([...names, '--cached', '--']))

  let base = 'HEAD'
  if (scope.ref) {
    if (!isRevision(scope.ref)) throw new GitError(`--diff: git does not know "${scope.ref}"`, 'Give a branch, tag or commit, for example --diff origin/main')
    try {
      base = git(['merge-base', scope.ref, 'HEAD']).trim()
    } catch {
      throw new GitError(`--diff: no common history with "${scope.ref}"`, 'A shallow clone hides it: fetch more history (git fetch --unshallow, or fetch-depth: 0 in CI)')
    }
  }
  let tracked: string[]
  try {
    tracked = list(git([...names, base, '--']))
  } catch {
    // A repository with no commit yet: everything in it is new.
    tracked = list(git(['ls-files', '-z']))
  }
  const untracked = list(git(['ls-files', '-z', '--others', '--exclude-standard']))
  return [...new Set([...tracked, ...untracked])].sort()
}
