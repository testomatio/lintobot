import fs from 'node:fs'
import { type Applied, type Config, resolveRules, type Rule } from '../config/load.ts'
import { type Answer, type DecisionClient, ModelError } from '../model/client.ts'
import { compositionQuestion, toQuestion, violation } from '../rules/question.ts'
import type { Lines } from '../files/pieces.ts'
import { areas, type Part } from './areas.ts'
import { Cache } from './cache.ts'
import { type Call, type Planned, planFile } from './plan.ts'
import { pool } from './pool.ts'
import { verdict } from './severity.ts'
import type { CheckRecord, CompositionRecord, FileResult, InfoRecord, Reporter, Summary } from './types.ts'

export interface Engine {
  config: Config
  client: DecisionClient
  cache?: Cache
  /** Ids or sentences of the only rules to run; empty runs all. */
  only?: string[]
  /** In a run on a change: the lines it adds to a file, the only ones asked about. Null or absent: the whole file. */
  added?: (file: string) => (Lines & { text: string })[] | null
}

/** What the model said about one rule over a file's pieces. */
interface Tally {
  /** The highest confidence that the rule is broken among the pieces answered. */
  confidence?: number
  /** Why a piece has no answer. */
  missing?: string
  model?: string
  /** One entry per answered piece of a file sent in several parts. */
  parts: Part[]
  /** For a composition: the answered pieces, each with its weight and the probability of every category. */
  mix?: Piece[]
}

interface Piece extends Lines {
  weight: number
  probabilities: Record<string, number>
}

interface Run extends Engine {
  calls: ReturnType<typeof pool>
  stats: { calls: number; cached: number; tokens: number; cost?: number }
  /** Calls that failed one after another, retries included. */
  failures: number
  /** Why no more calls are made: the provider refuses the key, or it keeps failing. */
  stopped?: string
}

const FAILURES_TO_STOP = 3

const isBinary = (text: string) => text.includes('\0')
const round = (value: number) => Math.round(value * 1e4) / 1e4

export async function lint(files: string[], engine: Engine, reporter: Reporter): Promise<Summary> {
  const started = performance.now()
  const run: Run = { ...engine, calls: pool(engine.config.concurrency), stats: { calls: 0, cached: 0, tokens: 0 }, failures: 0 }
  const files_ = pool(engine.config.concurrency * 2)
  const results = files.map(file => files_(() => lintFile(file, run)))
  for (const result of results) result.catch(() => {})

  const count = { files: 0, errors: 0, warnings: 0, skipped: 0, notes: 0 }
  for (const pending of results) {
    const result = await pending
    if (!result) continue
    count.files++
    for (const record of result.records) {
      if (record.type === 'info') {
        if (record.shown) count.notes++
        if (record.skipped) count.skipped++
        continue
      }
      if (record.severity === 'error') count.errors++
      if (record.severity === 'warning') count.warnings++
      if (record.severity === 'skipped') count.skipped++
    }
    reporter.file(result)
  }
  const cost = run.stats.cost === undefined ? {} : { cost: Math.round(run.stats.cost * 1e6) / 1e6 }
  const summary: Summary = { type: 'summary', ...count, ...run.stats, ...cost, ms: Math.round(performance.now() - started) }
  reporter.end(summary)
  return summary
}

async function lintFile(file: string, run: Run): Promise<FileResult | null> {
  const text = fs.readFileSync(file, 'utf8')
  if (isBinary(text)) return null
  const plan = planFile(file, text, run.config, run.only, run.added?.(file) ?? undefined)
  if (!plan) return null

  const tallies = new Map<Rule, Tally>(plan.unasked.map(({ applied, reason }) => [applied.rule, { missing: reason, parts: [] }]))
  await Promise.all(plan.calls.map(call => ask(call, run, tallies)))

  // A composition with a piece left unanswered has no shares: they would describe another file.
  const shares = new Map<Rule, Record<string, number>>()
  for (const [rule, tally] of tallies) {
    if (rule.composition && tally.mix?.length && tally.missing === undefined) shares.set(rule, sharesOf(rule, tally.mix))
  }

  let applied = plan.applied
  if (applied.some(({ rule }) => rule.formulas.error || rule.formulas.warning || rule.formulas.show)) {
    const confidences = new Map<Rule, number>()
    for (const [rule, tally] of tallies) if (tally.confidence !== undefined) confidences.set(rule, tally.confidence)
    const final = new Map(resolveRules(run.config, plan.facts, confidences, shares).map(item => [item.rule, item]))
    applied = applied.map(item => final.get(item.rule) ?? item)
  }
  const records = applied.map(item => {
    if (item.rule.composition) return hinted(composition(file, item, tallies.get(item.rule), shares.get(item.rule)), item.rule)
    return item.rule.info ? note(file, item, tallies.get(item.rule), run.config) : hinted(record(file, item, tallies.get(item.rule), run.config), item.rule)
  })
  return { file, lines: plan.facts.lines, parts: plan.parts, ...(plan.added !== undefined && { added: plan.added }), records }
}

/** share[c] = Σ over pieces (weight × P(c | piece)) / Σ weight. A piece that is half SQL, half code counts as half each. */
function sharesOf(rule: Rule, pieces: Piece[]): Record<string, number> {
  const total = pieces.reduce((sum, piece) => sum + piece.weight, 0)
  const share = Object.fromEntries(Object.keys(rule.composition!.categories).map(name => [name, 0]))
  for (const piece of pieces) {
    const sum = Object.keys(share).reduce((all, name) => all + (piece.probabilities[name] ?? 0), 0)
    if (!sum) continue
    for (const name of Object.keys(share)) share[name]! += ((piece.probabilities[name] ?? 0) / sum) * (piece.weight / total)
  }
  return Object.fromEntries(Object.entries(share).map(([name, value]) => [name, round(value)]))
}

const topPick = (piece: Piece) => Object.entries(piece.probabilities).reduce((best, entry) => (entry[1] > best[1] ? entry : best))[0]

function composition(file: string, applied: Applied, tally: Tally | undefined, share: Record<string, number> | undefined): CompositionRecord {
  const { rule } = applied
  const base = { type: 'composition' as const, file, rule: rule.sentence, ...(rule.id && { id: rule.id }) }
  const question = compositionQuestion(rule.composition!.categories, rule.ask).instructions
  if (!share || !tally?.mix) {
    return { ...base, severity: 'skipped', question, ...(tally?.model && { model: tally.model }), reason: tally?.missing ?? 'the file has no code to ask about' }
  }
  const severity = applied.error === true ? 'error' : applied.warning === true ? 'warning' : 'ok'
  const where: Record<string, Lines[]> = {}
  for (const name of Object.keys(share)) {
    const mostly = areas(tally.mix.map(piece => ({ start: piece.start, end: piece.end, confidence: topPick(piece) === name ? 1 : 0 })), 1)
    if (mostly.length) where[name] = mostly
  }
  return {
    ...base,
    severity,
    share,
    categories: rule.composition!.categories,
    areas: where,
    pieces: tally.mix.length,
    question,
    ...(severity !== 'ok' && { formula: rule.formulas[severity] }),
    ...(tally.model && { model: tally.model }),
  }
}

/** A failed rule carries its hint: the config author's advice, not the model's. */
function hinted<T extends CheckRecord | CompositionRecord>(result: T, rule: Rule): T {
  const failed = result.severity === 'error' || result.severity === 'warning'
  return failed && rule.hint ? { ...result, hint: rule.hint } : result
}

function record(file: string, applied: Applied, tally: Tally | undefined, config: Config): CheckRecord {
  const { rule } = applied
  const base = { type: 'check' as const, file, rule: rule.sentence, ...(rule.id && { id: rule.id }) }
  if (!rule.asksModel) {
    const { severity, formula } = verdict(applied, undefined, config.defaults)
    return { ...base, severity, formula: formula ?? rule.formulas.error ?? rule.formulas.warning }
  }

  const result = tally?.confidence === undefined ? undefined : verdict(applied, tally.confidence, config.defaults)
  // A finding stands whatever the unanswered pieces hold; a pass needs every piece.
  const skipped = !result || (tally?.missing !== undefined && result.severity === 'ok')
  return {
    ...base,
    severity: skipped ? 'skipped' : result.severity,
    ...(!skipped && { confidence: round(tally!.confidence!) }),
    ...(!skipped && tally!.parts.length > 0 && squashed(tally!.parts, result.severity === 'ok' ? [] : areas(tally!.parts, areaThreshold(applied, config.defaults)))),
    question: toQuestion(rule.sentence, rule.ask).instructions,
    ...(!skipped && result.formula && { formula: result.formula }),
    ...(tally?.model && { model: tally.model }),
    ...(skipped && { reason: tally?.missing ?? 'not asked' }),
  }
}

/** An info item is shown when its statement is true enough; it has no severity. */
function note(file: string, applied: Applied, tally: Tally | undefined, config: Config): InfoRecord {
  const { rule } = applied
  const base = { type: 'info' as const, file, statement: rule.sentence, ...(rule.id && { id: rule.id }) }
  if (!rule.asksModel) return { ...base, shown: applied.show === true, formula: rule.formulas.show }

  const threshold = typeof applied.show === 'number' ? applied.show : config.defaults.info
  const confidence = tally?.confidence
  const shown = confidence !== undefined && (typeof applied.show === 'boolean' ? applied.show : confidence >= threshold)
  // As for a check: what was found stands, but "not there" needs every piece.
  const skipped = confidence === undefined || (tally?.missing !== undefined && !shown)
  return {
    ...base,
    ...(!skipped && { confidence: round(confidence) }),
    shown,
    ...(!skipped && tally!.parts.length > 0 && squashed(tally!.parts, shown ? areas(tally!.parts, threshold) : [])),
    question: toQuestion(rule.sentence, rule.ask, true).instructions,
    ...(shown && rule.formulas.show && { formula: rule.formulas.show }),
    ...(tally?.model && { model: tally.model }),
    ...(skipped && { skipped: true as const, reason: tally?.missing ?? 'not asked' }),
  }
}

function squashed(parts: Part[], failed: Lines[]) {
  const values = parts.map(part => part.confidence)
  return { min: round(Math.min(...values)), max: round(Math.max(...values)), areas: failed, parts: parts.length }
}

async function ask(call: Call, run: Run, tallies: Map<Rule, Tally>) {
  const tally = (rule: Rule) => tallies.get(rule) ?? tallies.set(rule, { parts: [] }).get(rule)!
  const state = JSON.stringify(call.state)
  const pending: { planned: Planned; key: string }[] = []
  const count = (planned: Planned, answer: Answer, model: string) => {
    const into = tally(planned.applied.rule)
    if (typeof answer === 'number') return tallyUp(into, violation(planned.asked, answer), model, call)
    into.model = model
    ;(into.mix ??= []).push({ ...call.lines!, weight: call.weight ?? 1, probabilities: answer })
  }

  for (const planned of call.planned) {
    const key = Cache.key(run.client.model, planned.question, state)
    const hit = run.cache?.get(key)
    const known = planned.question.options ? hit?.options : hit?.yes
    if (!hit || known === undefined) {
      pending.push({ planned, key })
      continue
    }
    run.stats.cached++
    count(planned, known, hit.model)
  }
  if (!pending.length) return

  const fail = (reason: string) => pending.forEach(({ planned }) => (tally(planned.applied.rule).missing = reason))
  try {
    const decision = await run.calls(() => {
      if (run.stopped) throw new ModelError(run.stopped)
      return run.client.decide(call.state, Object.fromEntries(pending.map(({ planned }) => [planned.key, planned.question])))
    })
    run.failures = 0
    run.stats.calls++
    run.stats.tokens += decision.usage.input_tokens + decision.usage.output_tokens
    if (decision.usage.cost !== undefined) run.stats.cost = (run.stats.cost ?? 0) + decision.usage.cost
    for (const { planned, key } of pending) {
      const answer = decision.answers[planned.key]
      const choice = planned.question.options !== undefined
      if (answer === null || answer === undefined || (typeof answer === 'object') !== choice) {
        tally(planned.applied.rule).missing = 'the model gave no answer'
        continue
      }
      run.cache?.set(key, typeof answer === 'object' ? { options: answer, model: decision.model } : { yes: answer, model: decision.model })
      count(planned, answer, decision.model)
    }
  } catch (error) {
    const { status, message } = error as ModelError
    if (status === 401 || status === 403 || ++run.failures >= FAILURES_TO_STOP) run.stopped ??= message
    fail(message)
  }
}

function tallyUp(tally: Tally, confidence: number, model: string, call: Call) {
  tally.confidence = Math.max(tally.confidence ?? 0, confidence)
  tally.model = model
  for (const lines of call.added ?? (call.lines ? [call.lines] : [])) tally.parts.push({ ...lines, confidence })
}

/** Where the area starts: the lowest threshold on confidence the rule has, so a failed check always has one. */
function areaThreshold(applied: Applied, defaults: Config['defaults']): number {
  const thresholds = [applied.warning ?? defaults.warning, applied.error ?? defaults.error].filter(value => typeof value === 'number')
  return Math.min(defaults.warning, ...thresholds)
}
