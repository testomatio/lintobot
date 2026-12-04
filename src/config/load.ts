import fs from 'node:fs'
import YAML from 'yaml'
import { type Problem, ScriptedYaml, ScriptedYamlError } from 'scripted-yaml'
import { type Facts, PLACEHOLDER_FACTS } from '../facts/facts.ts'
import { matcher } from '../files/find.ts'
import type { Env } from '../model/providers.ts'
import { CONTEXT_MARKERS, type ContextMap, contextOf } from './context.ts'
import { RULE_KEY, withSchema } from './schema.ts'
import { ConfigError } from './error.ts'
import { RECOMMENDED } from './preset.ts'
import { compositionQuestion } from '../rules/question.ts'

export { ConfigError }

export type Context = 'none' | 'outline'

/** A rule, which must hold, or an info item (`info: true`), a statement worth showing when it is true. */
export interface Rule {
  sentence: string
  info: boolean
  id?: string
  ask?: string
  /** Printed under the rule when it fails: what to do about it, in the config author's words. Never sent to the model. */
  hint?: string
  criteria?: { true: string; false: string }
  whole: boolean
  /** Globs of files the rule does not apply to. */
  except: string[]
  /** The rule's own part size: it is then asked on its own cutting of the file. */
  maxLines?: number
  /** Context entries written on the rule itself. */
  context: ContextMap
  /** False for a rule its formulas settle from file facts alone. */
  asksModel: boolean
  /** The `error!`, `warning!` and `show!` formulas as written. */
  formulas: { error?: string; warning?: string; show?: string }
  /** What scripted-yaml computes for this rule: thresholds, formulas, `$if!`. */
  options: Record<string, unknown>
  /** Set on a composition: what the file is made of. Its `sentence` is the category names joined by `|`. */
  composition?: Composition
}

/** A rule that measures the share of the file per category; its formulas read `share.<category>`. */
export interface Composition {
  /** Each category with what counts as it, for the model; empty when the name says enough. `other` is always among them. */
  categories: Record<string, string>
  /** The size of the pieces the file is cut into: a share is only as fine as the pieces. */
  maxLines: number
}

export interface Entry {
  /** Null applies to every file given: the rules came from LINTOBOT_RULES or the preset. */
  patterns: string[] | null
  /** Globs of files that are not part of this entry, whatever its patterns say. */
  except: string[]
  /** Keys beside `pattern` and `rules`, such as `$if!`. */
  conditions: Record<string, unknown>
  rules: Rule[]
  /** Observations: asked like rules, shown when true, never a problem. */
  info: Rule[]
  context: ContextMap
  /** The part size for this entry's rules; the top level's when not set. */
  maxLines?: number
}

/** A file over either limit is sent in several parts. `maxBytes` is the ceiling of one call: code and context together. */
export interface Parts {
  maxLines: number
  maxBytes: number
}

export interface Config {
  file: string
  model?: string
  concurrency: number
  parts: Parts
  /** Context entries for every file. */
  context: ContextMap
  /** False under --no-shell: `!sh` entries are not run. */
  shell: boolean
  /** `info`: how sure the model must be that a statement is true for it to be shown. */
  defaults: { error: number; warning: number; info: number; context: Context }
  ignore: string[]
  entries: Entry[]
  /** The user's other top-level keys, which formulas may read: `$functions`, `$import`, plain keys. */
  top: Record<string, unknown>
  /** Every `env.NAME` a formula reads, with its value: a name that is not set must still be a key. */
  env: Record<string, string | null>
  warnings: string[]
}

export const CONFIG_FILE = 'lintobot.yml'
const RESERVED = ['file', 'env', 'confidence', 'share']
const OWN_KEYS = ['$dsl', 'model', 'defaults', 'ignore', 'files', 'parts', 'context']
const COMPUTED = ['error', 'warning', 'error!', 'warning!', 'show', 'show!', '$if!', '$unless!']
const MIN_PART_LINES = 20
/** Keys of a composition that are not categories. */
const COMPOSITION_KEYS = ['error!', 'warning!', '$if!', '$unless!', 'id', 'ask', 'hint', 'context', 'except', 'max_lines']
const COMPOSITION_LINES = 15
const MIN_COMPOSITION_LINES = 5
const CATEGORY_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

const isMap = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
/** Rules then info items: the order they have in the document formulas are computed in. */
const itemsOf = (entry: Entry) => [...entry.rules, ...entry.info]
const sentences = (value: string | undefined) => (value ?? '').split(/[\n;]/).map(item => item.trim()).filter(Boolean)

/** Reads lintobot.yml (when there is one) and the LINTOBOT_* variables into one checked config. */
export function loadConfig(file: string | undefined, env: Env = process.env): Config {
  const explicit = file !== undefined
  file ??= CONFIG_FILE
  let text = ''
  if (fs.existsSync(file)) text = fs.readFileSync(file, 'utf8')
  else if (explicit) throw new ConfigError(`Config file ${file} not found`)
  return parseConfig(text, env, file)
}

export function parseConfig(text: string, env: Env = {}, file = CONFIG_FILE): Config {
  let data: unknown
  try {
    data = YAML.parse(text) ?? {}
  } catch (error) {
    throw new ConfigError(`${file}: ${(error as Error).message}`)
  }
  if (!isMap(data)) throw new ConfigError(`${file}: the config must be a map of keys`)
  for (const key of RESERVED) if (key in data) throw new ConfigError(`${file}: "${key}" is a name lintobot provides; rename the key`)
  if ('$extends' in data) throw new ConfigError(`${file}: $extends is not supported yet`)

  const names = [...text.matchAll(/\benv\.([A-Za-z_]\w*)/g)].map(match => match[1])
  const envKeys = Object.fromEntries(names.map(name => [name, env[name] || null]))
  const warnings = validateText(text, file, envKeys, data)
  const config: Config = {
    file,
    model: env.LINTOBOT_MODEL || modelOf(data.model, file).id,
    concurrency: number(env.LINTOBOT_CONCURRENCY, 'LINTOBOT_CONCURRENCY') ?? modelOf(data.model, file).concurrency ?? 8,
    parts: { maxLines: 300, maxBytes: 30_000, ...partsOf(data.parts, `${file}: parts`) },
    context: contextOf(data.context, file),
    shell: true,
    defaults: defaultsOf(data.defaults, env, file),
    ignore: strings(data.ignore, `${file}: ignore`),
    entries: [],
    top: Object.fromEntries(Object.entries(data).filter(([key]) => !OWN_KEYS.includes(key))),
    env: envKeys,
    warnings,
  }

  const partLines = number(env.LINTOBOT_PART_LINES, 'LINTOBOT_PART_LINES')
  if (partLines !== undefined && !(partLines >= 1)) throw new ConfigError('LINTOBOT_PART_LINES must be 1 or more')

  const implicit = (rules: Rule[], info: Rule[] = []): Entry => ({ patterns: null, except: [], conditions: {}, rules, info, context: {} })
  const rulesFromEnv = sentences(env.LINTOBOT_RULES)
  const infoFromEnv = sentences(env.LINTOBOT_INFO)
  if (rulesFromEnv.length || infoFromEnv.length) {
    config.entries = [implicit(rulesOf(rulesFromEnv, config, 'LINTOBOT_RULES'), rulesOf(infoFromEnv, config, 'LINTOBOT_INFO', true))]
  } else if (data.files !== undefined) {
    if (!Array.isArray(data.files)) throw new ConfigError(`${file}: files must be a list`)
    config.entries = data.files.map((entry, n) => entryOf(entry, config, `${file}: files[${n + 1}]`))
  } else {
    config.entries = [implicit(rulesOf(YAML.parse(RECOMMENDED), config, 'lintobot/recommended'))]
  }

  if (partLines !== undefined) config.parts.maxLines = partLines

  inspectFormulas(config)
  return config
}

function partsOf(value: unknown, where: string): Partial<Parts> {
  if (value === undefined || value === null) return {}
  if (!isMap(value)) throw new ConfigError(`${where} must be a map with max_lines and max_bytes`)
  const { max_lines, max_bytes } = value
  for (const [key, limit] of Object.entries({ max_lines, max_bytes })) {
    if (limit !== undefined && !(typeof limit === 'number' && limit >= 1)) throw new ConfigError(`${where}.${key} must be a number, 1 or more`)
  }
  return { ...(max_lines !== undefined && { maxLines: max_lines as number }), ...(max_bytes !== undefined && { maxBytes: max_bytes as number }) }
}

/** A part size on a `files` entry or a rule. Under 20 lines a part says too little to judge. */
function maxLinesOf(value: unknown, where: string): number | undefined {
  if (value === undefined) return undefined
  if (!Number.isInteger(value) || (value as number) < MIN_PART_LINES) throw new ConfigError(`${where}: max_lines must be a whole number, ${MIN_PART_LINES} or more`)
  return value as number
}

function modelOf(value: unknown, file: string): { id?: string; concurrency?: number } {
  if (value === undefined || value === null) return {}
  if (typeof value === 'string') return { id: value }
  if (!isMap(value) || typeof value.id !== 'string') throw new ConfigError(`${file}: model must be "<provider>/<model>" or a map with id`)
  if ('max_bytes' in value) throw new ConfigError(`${file}: model.max_bytes moved to parts.max_bytes`)
  const { concurrency } = value
  if (concurrency !== undefined && !(typeof concurrency === 'number' && concurrency > 0)) throw new ConfigError(`${file}: model.concurrency must be a positive number`)
  return value
}

function defaultsOf(value: unknown, env: Env, file: string): Config['defaults'] {
  if (value !== undefined && !isMap(value)) throw new ConfigError(`${file}: defaults must be a map`)
  const error = number(env.LINTOBOT_ERROR, 'LINTOBOT_ERROR') ?? value?.error ?? 0.9
  const warning = number(env.LINTOBOT_WARNING, 'LINTOBOT_WARNING') ?? value?.warning ?? 0.7
  const info = number(env.LINTOBOT_INFO_CONFIDENCE, 'LINTOBOT_INFO_CONFIDENCE') ?? value?.info ?? 0.9
  const context = value?.context ?? 'outline'
  for (const [key, threshold] of Object.entries({ error, warning, info })) {
    if (typeof threshold !== 'number' || threshold < 0 || threshold > 1) throw new ConfigError(`${file}: defaults.${key} must be a number from 0 to 1`)
  }
  if (context !== 'none' && context !== 'outline' && context !== 'full') throw new ConfigError(`${file}: defaults.context must be none, outline or full`)
  // `full` puts the whole file beside a piece when it fits; only a file over the budget has pieces, so it never fits.
  return { error: error as number, warning: warning as number, info: info as number, context: context === 'none' ? 'none' : 'outline' }
}

function number(value: string | undefined, name: string): number | undefined {
  if (!value) return undefined
  if (Number.isNaN(Number(value))) throw new ConfigError(`${name} must be a number, got "${value}"`)
  return Number(value)
}

function strings(value: unknown, where: string): string[] {
  if (value === undefined || value === null) return []
  const list = Array.isArray(value) ? value : [value]
  if (!list.every(item => typeof item === 'string')) throw new ConfigError(`${where} must be text or a list of texts`)
  return list
}

function entryOf(entry: unknown, config: Config, where: string): Entry {
  if (!isMap(entry)) throw new ConfigError(`${where} must be a map with pattern and rules`)
  const { pattern, except, rules = [], info = [], context, max_lines, ...conditions } = entry
  const patterns = strings(pattern, `${where}.pattern`)
  if (!patterns.length) throw new ConfigError(`${where} needs a pattern`)
  if ('parts' in conditions) throw new ConfigError(`${where}: parts belongs to the top level; on a files entry write max_lines: N`)
  if (!Array.isArray(rules)) throw new ConfigError(`${where}.rules must be a list`)
  if (!Array.isArray(info)) throw new ConfigError(`${where}.info must be a list`)
  return {
    patterns,
    except: strings(except, `${where}.except`),
    conditions,
    rules: rulesOf(rules, config, where),
    info: rulesOf(info, config, where, true),
    context: contextOf(context, where),
    maxLines: maxLinesOf(max_lines, where),
  }
}

function rulesOf(items: unknown[], config: Config, where: string, info = false): Rule[] {
  const rules: Rule[] = []
  for (const item of items) {
    if (typeof item === 'string') {
      rules.push(ruleOf(item, {}, where, info))
      continue
    }
    const keys = isMap(item) ? Object.keys(item) : []
    if (keys.length !== 1) throw new ConfigError(`${where}: a rule is a sentence, or a sentence with its options under it`)
    const [sentence] = keys
    const options = (item as Record<string, unknown>)[sentence] ?? {}
    if (!isMap(options)) throw new ConfigError(`${where}: the options of "${sentence}" must be a map`)
    if (sentence === 'composition') {
      if (info) throw new ConfigError(`${where}: a composition belongs under rules; without error! or warning! it only shows what the file is made of`)
      rules.push(compositionOf(options, where))
      continue
    }
    rules.push(ruleOf(sentence, options, where, info))
  }
  return rules
}

function ruleOf(sentence: string, options: Record<string, unknown>, where: string, info: boolean): Rule {
  const at = `${where}: "${sentence}"`
  for (const key of info ? ['show'] : ['error', 'warning']) {
    const value = options[key]
    const off = !info && value === false
    if (value !== undefined && !off && !(typeof value === 'number' && value >= 0 && value <= 1)) {
      throw new ConfigError(`${at}: ${key} must be a number from 0 to 1${info ? '' : ', or false to switch it off'}; for a formula write ${key}!`)
    }
    if (value !== undefined && options[`${key}!`] !== undefined) throw new ConfigError(`${at}: give ${key} or ${key}!, not both`)
  }
  for (const key of info ? ['id', 'ask'] : ['id', 'ask', 'hint']) {
    if (options[key] !== undefined && typeof options[key] !== 'string') throw new ConfigError(`${at}: ${key} must be text`)
  }
  if (options.whole !== undefined && typeof options.whole !== 'boolean') throw new ConfigError(`${at}: whole must be true or false`)
  if (options.whole === true && options.max_lines !== undefined) {
    throw new ConfigError(`${at}: whole: true asks about the file as a whole, max_lines about its parts; give one of them`)
  }

  return {
    sentence,
    info,
    id: options.id as string | undefined,
    ask: options.ask as string | undefined,
    hint: hintOf(options.hint),
    criteria: criteriaOf(options.criteria, at),
    whole: options.whole === true,
    except: strings(options.except, `${at}: except`),
    maxLines: maxLinesOf(options.max_lines, at),
    context: contextOf(options.context, at),
    asksModel: true,
    formulas: {},
    options: Object.fromEntries(Object.entries(options).filter(([key]) => COMPUTED.includes(key))),
  }
}

/** A hint is shown on one line, whatever way it is written in YAML. */
const hintOf = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim().replace(/\s+/g, ' ') : undefined)

/** `composition:` — a map of categories, each with an optional description, beside the few keys of COMPOSITION_KEYS. */
function compositionOf(options: Record<string, unknown>, where: string): Rule {
  const at = `${where}: composition`
  for (const key of ['error', 'warning']) {
    if (key in options) throw new ConfigError(`${at}: a composition has no thresholds; write a formula, for example ${key}!: share.sql > 0.1 (a category cannot be called ${key})`)
  }
  const names = Object.keys(options).filter(key => !COMPOSITION_KEYS.includes(key))
  const categories: Record<string, string> = {}
  for (const name of names) {
    if (!CATEGORY_NAME.test(name)) throw new ConfigError(`${at}: "${name}" is not a category name; use letters, digits and _ (raw_sql, not raw-sql)`)
    const description = options[name]
    if (description !== null && typeof description !== 'string') throw new ConfigError(`${at}: the description of "${name}" must be text, or left empty`)
    categories[name] = description ?? ''
  }
  if (!names.length) throw new ConfigError(`${at} needs at least one category`)
  for (const key of ['id', 'ask', 'hint']) {
    if (options[key] !== undefined && typeof options[key] !== 'string') throw new ConfigError(`${at}: ${key} must be text`)
  }
  const { max_lines = COMPOSITION_LINES } = options
  if (!Number.isInteger(max_lines) || (max_lines as number) < MIN_COMPOSITION_LINES) {
    throw new ConfigError(`${at}: max_lines must be a whole number, ${MIN_COMPOSITION_LINES} or more`)
  }
  const question = compositionQuestion(categories, options.ask as string | undefined)
  return {
    sentence: names.join('|'),
    info: false,
    id: options.id as string | undefined,
    ask: options.ask as string | undefined,
    hint: hintOf(options.hint),
    whole: true,
    except: strings(options.except, `${at}: except`),
    context: contextOf(options.context, at),
    asksModel: true,
    formulas: {},
    options: Object.fromEntries(Object.entries(options).filter(([key]) => COMPUTED.includes(key))),
    composition: { categories: question.options, maxLines: max_lines as number },
  }
}

/** What counts as yes and as no, for the question as it is asked. YAML reads `yes:` as text and `true:` as a boolean key; both are taken. */
function criteriaOf(value: unknown, at: string): Rule['criteria'] {
  if (value === undefined) return undefined
  const yes = isMap(value) ? (value.yes ?? value.true) : undefined
  const no = isMap(value) ? (value.no ?? value.false) : undefined
  if (typeof yes !== 'string' || typeof no !== 'string') throw new ConfigError(`${at}: criteria needs two texts, yes and no`)
  return { true: yes, false: no }
}

const isUnknownField = (problem: Problem) => problem.message.includes('is not a field of the schema')

/**
 * scripted-yaml checks the file as written, against lintobot's schema, so problems keep their line.
 * The names lintobot provides are appended as top-level keys: a bare name is looked up to the top
 * of the file. Returns the warnings.
 */
function validateText(text: string, file: string, env: Config['env'], data: Record<string, unknown>): string[] {
  if (!text.trim()) return []
  const placeholders = { file: PLACEHOLDER_FACTS, env, confidence: 0 }
  const checked = `${withSchema(text.replace(/^\$dsl:.*$/m, ''))}\n${YAML.stringify(placeholders)}`
  // !mdq and !outline are known names here so that the loader can say they are not built yet.
  const problems = new ScriptedYaml({ markers: [...CONTEXT_MARKERS, 'mdq', 'outline'] })
    .validateText(checked, { file })
    .filter(problem => !/\.composition(\.|$)/.test(problem.key))
    // A top-level key the schema does not know is the user's own, for formulas to read.
    .filter(problem => !(isUnknownField(problem) && !/[.[]/.test(problem.key)))

  const sentence = (n: number, list: 'rules' | 'info', i: number) => {
    const rule = (data.files as Record<string, unknown[] | undefined>[] | undefined)?.[n - 1]?.[list]?.[i - 1]
    return typeof rule === 'string' ? rule : isMap(rule) ? Object.keys(rule)[0] : undefined
  }
  const named = (problem: Problem) =>
    String(problem).replace(new RegExp(`files\\[(\\d+)\\]\\.(rules|info)\\[(\\d+)\\](\\.${RULE_KEY})?`), (path, n, list, i) => {
      const text = sentence(Number(n), list, Number(i))
      return text === undefined ? path : `"${text}"`
    }).replace(/"([^"]+)" is not a field of the schema$/, 'unknown key "$1"')

  const errors = problems.filter(problem => problem.severity === 'error' || isUnknownField(problem))
  if (errors.length) throw new ConfigError(`${file} has problems:\n${errors.map(problem => `  ${named(problem)}`).join('\n')}`)
  return problems.map(named)
}

/** The config as one scripted-yaml document about one file. Rules keep their place, so results are read back by index. */
function documentFor(config: Config, entries: Entry[], file: unknown, confidence: (rule: Rule) => number, shares?: Map<Rule, Record<string, number>>) {
  // A composition reads `share.<category>` where a check reads `confidence`; before the model answered every share is 0.
  const measured = (rule: Rule) =>
    rule.composition ? { share: shares?.get(rule) ?? Object.fromEntries(Object.keys(rule.composition.categories).map(name => [name, 0])) } : { confidence: confidence(rule) }
  const data = {
    ...config.top,
    file: literal(file),
    env: literal(config.env),
    files: entries.map((entry, n) => ({
      ...entry.conditions,
      n,
      rules: itemsOf(entry).map((rule, i) => ({ [`r${i}`]: { ...rule.options, ...measured(rule) } })),
    })),
  }
  try {
    return new ScriptedYaml().loadTextSync(data, { file: config.file })
  } catch (error) {
    throw asConfigError(error, config)
  }
}

/**
 * Facts come from the code under review and scripted-yaml computes `{{ }}` in any text of the document:
 * the braces are parted so a path or an import is never read as a formula.
 */
function literal(value: unknown): unknown {
  if (typeof value === 'string') return value.replaceAll('{{', '{ {')
  if (Array.isArray(value)) return value.map(literal)
  if (isMap(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, literal(item)]))
  return value
}

function asConfigError(error: unknown, config: Config): Error {
  if (!(error instanceof ScriptedYamlError)) return error as Error
  // Problems name a rule by its place (`r2`); the sentence says more.
  const named = error.problems.map(problem =>
    String(problem).replace(/files\[(\d+)\]\.rules\[\d+\]\.r(\d+)/, (_, n, i) => `"${itemsOf(config.entries[n - 1]!)[i]?.sentence}"`),
  )
  return new ConfigError(`${config.file} has problems:\n${named.map(line => `  ${line}`).join('\n')}`)
}

/** Reads what each formula reads: whether a rule needs the model, and that `$if!` is settled before any call. */
function inspectFormulas(config: Config) {
  const document = documentFor(config, config.entries, PLACEHOLDER_FACTS, () => 0)
  config.entries.forEach((entry, n) => {
    itemsOf(entry).forEach((rule, i) => {
      const loaded = document.data.files[n].rules[i][`r${i}`]
      for (const key of ['$if', '$unless']) {
        if (loaded[key]?.reads.includes('confidence')) {
          throw new ConfigError(`${config.file}: "${rule.sentence}": ${key}! decides before the model is asked, so it cannot read confidence`)
        }
      }
      if (rule.composition) {
        for (const key of ['$if', '$unless']) {
          if (loaded[key]?.reads.some((name: string) => name === 'share' || name.startsWith('share.'))) {
            throw new ConfigError(`${config.file}: composition "${rule.sentence}": ${key}! decides before the model is asked, so it cannot read share`)
          }
        }
        rule.formulas = { error: rule.options['error!'] as string | undefined, warning: rule.options['warning!'] as string | undefined }
        return
      }
      const levels = rule.info ? (['show'] as const) : (['error', 'warning'] as const)
      const formulas = levels.map(level => rule.options[`${level}!`] && loaded[level]).filter(Boolean)
      rule.formulas = Object.fromEntries(levels.map(level => [level, rule.options[`${level}!`]]))
      const numbers = levels.some(level => typeof rule.options[level] === 'number')
      rule.asksModel = numbers || formulas.length === 0 || formulas.some(formula => formula.reads.includes('confidence'))
    })
  })
}

const matchers = new WeakMap<string[], (file: string) => boolean>()

function matchesAny(globs: string[], file: string): boolean {
  if (!globs.length) return false
  if (!matchers.has(globs)) matchers.set(globs, matcher(globs))
  return matchers.get(globs)!(file)
}

const matches = (entry: Entry, file: string) => (!entry.patterns || matchesAny(entry.patterns, file)) && !matchesAny(entry.except, file)

export interface Applied {
  rule: Rule
  /** The `files` entry the rule was written in. */
  entry: Entry
  /** A number is a threshold on confidence; true or false is what a formula gave; undefined takes the default. */
  error?: number | boolean
  warning?: number | boolean
  /** For an info item: when to show it, read like `warning`. */
  show?: number | boolean
}

/**
 * The rules that apply to a file, `except` and `$if!` settled. With `confidences`, `error` and `warning` are final;
 * without, formulas that read `confidence` were computed with 0 and only say which rules exist.
 */
export function resolveRules(config: Config, file: Facts, confidences?: Map<Rule, number>, shares?: Map<Rule, Record<string, number>>): Applied[] {
  const entries = config.entries.filter(entry => matches(entry, file.path))
  if (!entries.length) return []
  let resolved: any
  try {
    resolved = documentFor(config, entries, file, rule => confidences?.get(rule) ?? 0, shares).resolve({ vars: {} })
  } catch (error) {
    throw asConfigError(error, config)
  }
  // A later entry's rule replaces the same sentence of an earlier one; an info item only another info item.
  const applied = new Map<string, Applied>()
  for (const entry of resolved.files) {
    entry.rules.forEach((item: Record<string, any>, i: number) => {
      const options = item[`r${i}`]
      const rule = itemsOf(entries[entry.n]!)[i]!
      if (!options || matchesAny(rule.except, file.path)) return
      applied.set(`${rule.info}:${rule.sentence}`, { rule, entry: entries[entry.n]!, error: options.error, warning: options.warning, show: options.show })
    })
  }
  return [...applied.values()]
}
