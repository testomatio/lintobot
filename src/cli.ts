#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { Command, CommanderError } from 'commander'
import pkg from '../package.json' with { type: 'json' }
import { starterConfig } from './config/init.ts'
import { ConfigError, loadConfig } from './config/load.ts'
import { Cache } from './engine/cache.ts'
import { planFile } from './engine/plan.ts'
import { lint } from './engine/run.ts'
import { changes, GitError, isRevision } from './files/diff.ts'
import { DEFAULT_IGNORE, findFiles } from './files/find.ts'
import { createClient, type DecisionClient } from './model/client.ts'
import { debugClient } from './model/debug.ts'
import { parseModel } from './model/providers.ts'
import { createReporter, type Format, FORMATS } from './report/index.ts'
import { reportPlan } from './report/plan.ts'
import skill from './skill/SKILL.md' with { type: 'text' }
import lintoLintSkill from './skill/linto-lint/SKILL.md' with { type: 'text' }

interface Flags {
  model?: string
  format?: string
  output?: string
  rule: string[]
  files: string[]
  diff?: string | boolean
  staged?: boolean
  dryRun?: boolean
  quiet?: boolean
  verbose?: boolean
  debug?: boolean
  cache: boolean
  shell: boolean
  concurrency?: string
  config?: string
  cwd?: string
  maxWarnings?: string
}

const EXIT = { clean: 0, problems: 1, usage: 2, model: 3 }

class UsageError extends Error {
  constructor(message: string, readonly hint?: string) {
    super(message)
  }
}

function count(value: string | undefined, flag: string): number | undefined {
  if (value === undefined) return undefined
  if (!/^\d+$/.test(value)) throw new UsageError(`${flag} must be a whole number, got "${value}"`)
  return Number(value)
}

const CONFIG_NAME = 'lintobot.yml'

/** `process.loadEnvFile` is missing in Bun. Variables already set are kept. */
function loadEnv(file: string): void {
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line)
    if (!match || process.env[match[1]!]) continue
    process.env[match[1]!] = match[2]!.replace(/^(['"])(.*)\1$/, '$2')
  }
}

function findUp(dir: string): string | undefined {
  for (;;) {
    if (fs.existsSync(path.join(dir, CONFIG_NAME))) return dir
    const parent = path.dirname(dir)
    if (parent === dir) return undefined
    dir = parent
  }
}

/**
 * The config's folder is the project: patterns, context, cache and reported paths are relative to it.
 * `lintobot path/to/lintobot.yml` and `lintobot path/to/project` name it without -c.
 * --cwd names the project apart from the config: the config is then looked for from there, or taken from -c.
 */
function projectRoot(args: string[], flags: Flags): { cwd: string } {
  const cwd = process.cwd()
  const dir = flags.cwd ? path.resolve(flags.cwd) : undefined
  if (dir && !fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw new UsageError(`No folder ${flags.cwd}`)
  const first = args[0]
  if (!flags.config) {
    if (first && /\.ya?ml$/.test(first) && fs.existsSync(first) && fs.statSync(first).isFile()) flags.config = args.shift()
    else if (dir) {
      const found = findUp(dir)
      if (found) flags.config = path.join(found, CONFIG_NAME)
    } else {
      // Like git: the nearest lintobot.yml above the first target, or above here.
      const start = first && fs.existsSync(first) ? path.resolve(first) : cwd
      const found = findUp(fs.statSync(start).isDirectory() ? start : path.dirname(start))
      if (found) flags.config = path.join(found, CONFIG_NAME)
      if (found && first && found === start && found !== cwd) args.shift()
    }
  }
  if (!flags.config && !dir) return { cwd }

  const config = flags.config ? path.resolve(flags.config) : undefined
  if (config && !fs.existsSync(config)) throw new UsageError(`No config file ${flags.config}`)
  const root = dir ?? path.dirname(config!)
  args.splice(0, args.length, ...args.map(arg => path.relative(root, path.resolve(cwd, arg)) || '.'))
  if (flags.output) flags.output = path.resolve(cwd, flags.output)
  process.chdir(root)
  if (config) flags.config = path.relative(root, config)
  return { cwd }
}

async function main(args: string[], flags: Flags): Promise<number> {
  if (flags.diff && flags.staged) throw new UsageError('--diff and --staged do not go together')
  // `lintobot --diff src` means the folder, not a branch called src.
  if (typeof flags.diff === 'string' && fs.existsSync(flags.diff) && !isRevision(flags.diff)) {
    args.unshift(flags.diff)
    flags.diff = true
  }
  const root = projectRoot(args, flags)
  args.push(...flags.files)
  // Variables already set win over the files; the project's .env wins over the caller's.
  for (const file of new Set([path.resolve('.env'), path.join(root.cwd, '.env')])) {
    if (fs.existsSync(file)) loadEnv(file)
  }
  const env = process.env
  const format = (flags.format ?? env.LINTOBOT_FORMAT ?? (process.stdout.isTTY ? 'pretty' : 'jsonl')) as Format
  if (!FORMATS.includes(format)) throw new UsageError(`Unknown format "${format}"`, `Formats: ${FORMATS.join(', ')}`)
  const maxWarnings = count(flags.maxWarnings, '--max-warnings')

  const config = loadConfig(flags.config)
  config.concurrency = count(flags.concurrency, '--concurrency') ?? config.concurrency
  config.model = flags.model ?? config.model
  config.shell = flags.shell
  if (config.concurrency < 1) throw new UsageError('Concurrency must be at least 1')
  for (const warning of config.warnings) process.stderr.write(`warning: ${warning}\n`)

  const fromConfig = config.entries.every(entry => entry.patterns)
  const change = flags.diff || flags.staged ? changes({ ref: typeof flags.diff === 'string' ? flags.diff : undefined, staged: flags.staged }) : null
  const changed = change && new Set(change.files)
  if (!fromConfig && !args.length && !changed) {
    throw new UsageError('Nothing to lint: no files were given', `Name files or folders (lintobot src/), or list patterns under files: in ${config.file}`)
  }
  const found = findFiles(args, fromConfig ? config.entries.flatMap(entry => entry.patterns!) : null, config.ignore)
  // Changed files that the patterns and the named paths also cover. No change means no file, never the whole project.
  const files = changed ? found.filter(file => changed.has(file)) : found

  const chunks: string[] = []
  const write = flags.output ? (text: string) => void chunks.push(text) : (text: string) => void process.stdout.write(text)
  const save = () => flags.output && fs.writeFileSync(flags.output, chunks.join(''))

  if (flags.dryRun) {
    const plans = files.flatMap(file => planFile(file, fs.readFileSync(file, 'utf8'), config, flags.rule, change?.added(file) ?? undefined) ?? [])
    reportPlan(plans, format, write)
    save()
    return EXIT.clean
  }

  // The model and its key are needed only once a question is really asked: a config of facts rules runs without them.
  let connected: DecisionClient | undefined
  const connect = () => (connected ??= createClient(parseModel(config.model)))
  const lazy: DecisionClient = {
    get model() {
      return connect().model
    },
    decide: (state, questions) => connect().decide(state, questions),
  }
  // On stderr, so the report on stdout stays readable by a program.
  const client = flags.verbose || flags.debug ? debugClient(lazy, text => void process.stderr.write(text)) : lazy
  const cache = flags.cache ? new Cache(env.LINTOBOT_CACHE_DIR || '.lintobot/cache') : undefined
  const reporter = createReporter(format, write, { quiet: flags.quiet, color: !flags.output && process.stdout.isTTY })
  const summary = await lint(files, { config, client, cache, only: flags.rule, added: change?.added }, reporter)
  save()

  if (summary.errors > 0 || (maxWarnings !== undefined && summary.warnings > maxWarnings)) return EXIT.problems
  return summary.skipped > 0 ? EXIT.model : EXIT.clean
}

/** A person reads a sentence; a program reading stderr gets one JSON line. */
function fail(message: string, hint?: string): number {
  if (process.stderr.isTTY) process.stderr.write(`lintobot: ${message}\n${hint ? `  ${hint}\n` : ''}`)
  else process.stderr.write(`${JSON.stringify({ type: 'error', code: 'usage', message, ...(hint && { hint }) })}\n`)
  return EXIT.usage
}

// A reader that stops early (`lintobot | head`) is not an error.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code !== 'EPIPE') throw error
})

const ABOUT = `
What to expect:
  Rules are intentions: lintobot.yml describes what good code is for you, in plain sentences.
  Results are signals, not problems: a finding is advice to look, not a call to action.
    Pass findings to an agent or a reviewer to judge against the code.
  Results are not deterministic: the model answers with a probability, which can move
    a few points between runs.
  Each rule is as strict as you make it: lower its \`error\` threshold to enforce it harder,
    raise it or set it to false to keep it as a hint.
  It checks what a linter cannot (a comment matching its code, a function belonging in its
    file) and costs far less than a subagent. Run it from an agent hook or on a pull request:
    lintobot --diff               lines added since the last commit
    lintobot --diff origin/main   lines this branch adds
  Rules that must hold exactly belong in a real linter: the linto-lint skill moves them
    (lintobot skill --install).
`

const program = new Command()
  .name('lintobot')
  .description('A code linter whose rules are plain-language sentences answered by a decision model')
  .version(pkg.version)
  .argument('[files...]', 'files, folders or globs; all files matched by lintobot.yml when omitted. A first argument that is a config file, or a folder holding lintobot.yml, selects that project')
  .option('--model <provider/model>', 'model to ask, over LINTOBOT_MODEL and the config; with init, the one to write')
  .option('--format <format>', `output format: ${FORMATS.join(', ')} (pretty on a terminal, jsonl otherwise)`)
  .option('-o, --output <file>', 'write the report to a file')
  .option('--files <path>', 'file, folder or glob relative to the project, i.e. to the config (repeatable)', (value, list: string[]) => [...list, value], [])
  .option('--rule <id>', 'run only this rule, by id or sentence (repeatable)', (value, list: string[]) => [...list, value], [])
  .option('--diff [ref]', 'only lines added since the branch left <ref> (a branch, tag or commit), uncommitted and new files included; without <ref>, since the last commit')
  .option('--staged', 'only lines staged for the next commit')
  .option('--dry-run', 'show what would be sent to the model, send nothing')
  .option('--quiet', 'report problems only')
  .option('--verbose', 'print every request to the model and its answer on stderr (answers from the cache are not asked: add --no-cache)')
  .option('--debug', 'same as --verbose')
  .option('--no-cache', 'ask the model again for pieces already answered')
  .option('--no-shell', 'do not run the !sh commands of the config')
  .option('--concurrency <n>', 'model calls at a time')
  .option('-c, --config <path>', 'config file (default: lintobot.yml); its folder becomes the working directory, unless --cwd is given')
  .option('--cwd <dir>', 'project folder to lint: patterns, cache and reported paths are relative to it; the config is -c, or the nearest lintobot.yml at or above it')
  .option('--max-warnings <n>', 'exit with 1 when there are more warnings than this')
  .addHelpText('after', ABOUT)
  .exitOverride()
  .action(async (args: string[], flags: Flags) => {
    process.exitCode = await main(args, flags)
  })

const SKILLS: Record<string, string> = { lintobot: skill, 'linto-lint': lintoLintSkill }

program
  .command('init')
  .description(`write a starter ${CONFIG_NAME} into the current folder`)
  .option('--force', `replace an existing ${CONFIG_NAME}`)
  .action((flags: { force?: boolean }) => {
    if (fs.existsSync(CONFIG_NAME) && !flags.force) {
      throw new UsageError(`${CONFIG_NAME} already exists here`, 'Use --force to replace it')
    }
    const files = findFiles(['.'], null, DEFAULT_IGNORE)
    fs.writeFileSync(CONFIG_NAME, starterConfig(files, program.opts<Flags>().model || process.env.LINTOBOT_MODEL || undefined))
    process.stdout.write(
      `Created ${CONFIG_NAME} for ${files.length} code file${files.length === 1 ? "" : "s"}.\n` +
        `  Edit its rules, then run: lintobot --dry-run\n` +
        `  Add .lintobot/ to .gitignore: it holds the cache of answers.\n`,
    )
  })

program
  .command('skill [name]')
  .description(`print an agent skill (${Object.keys(SKILLS).join(', ')}), or install them all into .claude/skills/`)
  .option('--install', 'write every SKILL.md into .claude/skills/<name>/')
  .action((name: string | undefined, flags: { install?: boolean }) => {
    if (!flags.install) {
      const text = SKILLS[name ?? 'lintobot']
      if (!text) program.error(`Unknown skill "${name}". Available: ${Object.keys(SKILLS).join(', ')}`, { exitCode: EXIT.usage })
      return void process.stdout.write(text)
    }
    for (const [dir, text] of Object.entries(SKILLS)) {
      if (name && name !== dir) continue
      const file = path.join('.claude', 'skills', dir, 'SKILL.md')
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, text)
      process.stdout.write(`Installed ${file}\n`)
    }
  })

try {
  await program.parseAsync()
} catch (error) {
  if (error instanceof CommanderError) process.exitCode = error.exitCode === 0 ? EXIT.clean : EXIT.usage
  else if (error instanceof UsageError || error instanceof GitError) process.exitCode = fail(error.message, error.hint)
  else if (error instanceof ConfigError) process.exitCode = fail(error.message)
  else process.exitCode = fail((error as Error).message)
}
