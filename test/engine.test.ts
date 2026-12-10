import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseConfig } from '../src/config/load.ts'
import { areas } from '../src/engine/areas.ts'
import { Cache } from '../src/engine/cache.ts'
import { planFile } from '../src/engine/plan.ts'
import { pool } from '../src/engine/pool.ts'
import { lint } from '../src/engine/run.ts'
import { verdict } from '../src/engine/severity.ts'
import type { CheckRecord, CompositionRecord, FileResult, Reporter, Summary } from '../src/engine/types.ts'
import { lineRanges } from '../src/files/pieces.ts'
import { type FakeAnswer, FakeClient } from '../src/model/fake.ts'

const home = process.cwd()
let dir: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lintobot-'))
  process.chdir(dir)
})
afterEach(() => {
  process.chdir(home)
  fs.rmSync(dir, { recursive: true, force: true })
})

function write(name: string, text: string): string {
  fs.writeFileSync(name, text)
  return name
}

async function run(files: string[], env: Record<string, string>, answer?: FakeAnswer, options: { cache?: Cache; only?: string[]; config?: string } = {}) {
  const config = parseConfig(options.config ?? '', env)
  const client = new FakeClient(answer)
  const results: FileResult[] = []
  let summary!: Summary
  const reporter: Reporter = { file: result => void results.push(result), end: s => void (summary = s) }
  await lint(files, { config, client, cache: options.cache, only: options.only }, reporter)
  const records = results.flatMap(result => result.records)
  const rule = (name: string) => (records as CheckRecord[]).find(record => record.rule === name) as CheckRecord
  return { client, results, records, summary, rule }
}

const block = (n: number, body = 'work()') => `function f${n}() {\n${`  ${body}\n`.repeat(100)}}\n\n`
const BIG = Array.from({ length: 6 }, (_, n) => block(n, n === 2 || n === 3 ? 'retry(3)' : 'work()')).join('')
const SMALL_BUDGET = 'parts: { max_bytes: 1700 }\n'

describe('severity', () => {
  const rule = { sentence: 's', info: false, whole: false, except: [], asksModel: true, formulas: {}, options: {}, context: {} }
  const entry = { patterns: null, except: [], conditions: {}, rules: [], info: [], context: {} }
  const defaults = { error: 0.9, warning: 0.7 }

  test('default thresholds', () => {
    expect(verdict({ rule, entry }, 0.95, defaults).severity).toBe('error')
    expect(verdict({ rule, entry }, 0.9, defaults).severity).toBe('error')
    expect(verdict({ rule, entry }, 0.75, defaults).severity).toBe('warning')
    expect(verdict({ rule, entry }, 0.69, defaults).severity).toBe('ok')
  })

  test('a rule threshold replaces the default for its level only', () => {
    expect(verdict({ rule, entry, error: 0.6 }, 0.65, defaults).severity).toBe('error')
    expect(verdict({ rule, entry, warning: 0.2 }, 0.3, defaults).severity).toBe('warning')
  })

  test('a formula result is taken as it is and names its formula', () => {
    const withFormula = { ...rule, formulas: { error: 'confidence > 0.5 and file.lines > 300' } }
    expect(verdict({ entry, rule: withFormula, error: true }, 0.55, defaults)).toEqual({ severity: 'error', formula: withFormula.formulas.error })
    expect(verdict({ entry, rule: withFormula, error: false }, 0.95, defaults).severity).toBe('warning')
  })

  test('a rule settled from facts has no default threshold', () => {
    const facts = { ...rule, asksModel: false, formulas: { error: 'file.lines > 800' } }
    expect(verdict({ entry, rule: facts, error: false }, undefined, defaults).severity).toBe('ok')
    expect(verdict({ entry, rule: facts, error: true }, undefined, defaults).severity).toBe('error')
  })
})

describe('areas', () => {
  const parts = [0.1, 0.8, 0.95, 0.2, 0.7, 0.3].map((confidence, i) => ({ start: i * 100 + 1, end: (i + 1) * 100, confidence }))

  test('neighbouring parts at or above the threshold merge into one range', () => {
    expect(areas(parts, 0.7)).toEqual([{ start: 101, end: 300 }, { start: 401, end: 500 }])
    expect(areas(parts, 0.9)).toEqual([{ start: 201, end: 300 }])
    expect(areas(parts, 0.99)).toEqual([])
    expect(areas(parts, 0)).toEqual([{ start: 1, end: 600 }])
  })

  test('parts are read in file order whatever order they were answered in', () => {
    expect(areas([parts[2], parts[4], parts[1]], 0.7)).toEqual([{ start: 101, end: 300 }, { start: 401, end: 500 }])
  })

  test('line ranges of pieces', () => {
    expect(lineRanges(['a\nb\n', 'c\n', 'd'])).toEqual([{ start: 1, end: 2 }, { start: 3, end: 3 }, { start: 4, end: 4 }])
    expect(lineRanges(['a\nlong li', 'ne\nb\n'])).toEqual([{ start: 1, end: 2 }, { start: 2, end: 3 }])
  })
})

describe('plan', () => {
  test('a small file is one call carrying every question, with path, language, outline and code', () => {
    const plan = planFile('src/a.js', 'export function a() {}\n', parseConfig('', { LINTOBOT_RULES: 'no magic numbers;names are clear' }))!
    expect(plan.calls).toHaveLength(1)
    expect(plan.calls[0].state).toEqual({ path: 'src/a.js', language: 'javascript', outline: ['export function a() {}'], code: 'export function a() {}\n' })
    expect(plan.calls[0].planned.map(planned => planned.key)).toEqual(['no_magic_numbers', 'names_are_clear'])
    expect(plan.calls[0].lines).toBeUndefined()
  })

  test('context none sends no outline', () => {
    const plan = planFile('a.js', 'a()\n', parseConfig('defaults: { context: none }\n', { LINTOBOT_RULES: 'no magic numbers' }))!
    expect(plan.calls[0].state).toEqual({ path: 'a.js', language: 'javascript', code: 'a()\n' })
  })

  test('a big file is cut; every call stays under the budget; whole rules are asked once', () => {
    const config = parseConfig(`${SMALL_BUDGET}files:\n  - pattern: "*.js"\n    rules:\n      - "no magic numbers"\n      - "file is focused": { whole: true }\n`)
    const plan = planFile('big.js', BIG, config)!
    expect(plan.parts).toBeGreaterThan(2)
    expect(plan.calls).toHaveLength(plan.parts! + 1)
    for (const call of plan.calls) expect(Buffer.byteLength(JSON.stringify(call.state))).toBeLessThanOrEqual(1700)
    const pieces = plan.calls.slice(0, -1)
    expect(pieces.map(call => call.state.code).join('')).toBe(BIG)
    expect(pieces.every(call => call.planned.length === 1 && call.planned[0].key === 'no_magic_numbers')).toBe(true)
    expect(pieces[0].lines!.start).toBe(1)
    expect(pieces.at(-1)!.lines!.end).toBe(plan.facts.lines)
    const whole = plan.calls.at(-1)!
    expect(whole.planned.map(planned => planned.key)).toEqual(['file_is_focused'])
    expect(whole.lines).toBeUndefined()
    expect(BIG.startsWith(whole.state.code as string)).toBe(true)
  })

  test('--rule keeps a rule by id or sentence', () => {
    const config = parseConfig('files:\n  - pattern: "*.js"\n    rules:\n      - "no magic numbers": { id: magic }\n      - "no secrets"\n      - "short"\n')
    expect(planFile('a.js', 'a()\n', config, ['magic', 'short'])!.applied.map(item => item.rule.sentence)).toEqual(['no magic numbers', 'short'])
    expect(planFile('a.js', 'a()\n', config, ['nothing'])).toBeNull()
  })
})

describe('run', () => {
  test('confidence is 1 − P(yes): how sure the model is that the rule is not followed', async () => {
    const file = write('a.js', 'const a = 1\n')
    const { rule, summary } = await run([file], { LINTOBOT_RULES: 'no magic numbers;names are clear;no secrets' }, key => ({ no_magic_numbers: 0.05, no_secrets: 0.2 })[key] ?? 0.95)
    expect(rule('no magic numbers')).toMatchObject({ severity: 'error', confidence: 0.95, question: 'A code rule says: "no magic numbers". Does the code in the `code` section follow this rule?', model: 'fake-1' })
    expect(rule('names are clear')).toMatchObject({ severity: 'ok', confidence: 0.05 })
    expect(rule('no secrets')).toMatchObject({ severity: 'warning', confidence: 0.8 })
    expect(rule('no magic numbers').areas).toBeUndefined()
    expect(summary).toMatchObject({ files: 1, errors: 1, warnings: 1, skipped: 0, calls: 1 })
    expect(summary.tokens).toBeGreaterThan(0)
  })

  test('pieces are squashed into one record: highest confidence, lowest and highest, failed area', async () => {
    const file = write('big.js', BIG)
    const answer: FakeAnswer = (_key, _q, state) => (state.code.includes('retry(3)') ? 0.07 : 0.9)
    const { results, records, rule, client } = await run([file], { LINTOBOT_RULES: 'no magic numbers' }, answer, { config: SMALL_BUDGET })
    const [result] = results
    expect(result.parts).toBe(6)
    expect(result.lines).toBe(6 * 103)
    expect(client.calls).toHaveLength(6)
    expect(records).toHaveLength(1)
    expect(rule('no magic numbers')).toMatchObject({
      severity: 'error', confidence: 0.93, min: 0.1, max: 0.93, parts: 6,
      areas: [{ start: 2 * 103 + 1, end: 4 * 103 }],
    })
  })

  test('a passed check on a file in parts keeps its lowest and highest and has no area', async () => {
    const file = write('big.js', BIG)
    const answer: FakeAnswer = (_key, _q, state) => (state.code.includes('retry(3)') ? 0.6 : 0.97)
    const { rule } = await run([file], { LINTOBOT_RULES: 'no magic numbers' }, answer, { config: SMALL_BUDGET })
    expect(rule('no magic numbers')).toMatchObject({ severity: 'ok', confidence: 0.4, min: 0.03, max: 0.4, areas: [], parts: 6 })
  })

  test('the area follows the rule\'s own threshold, and a whole rule never has one', async () => {
    const file = write('big.js', BIG)
    const config = `${SMALL_BUDGET}files:\n  - pattern: "**/*.js"\n    rules:\n      - "no secrets": { error: 0.3 }\n      - "file is focused": { whole: true }\n`
    const answer: FakeAnswer = (key, _q, state) => (key === 'file_is_focused' ? 0.02 : state.code.includes('retry(3)') ? 0.6 : 0.97)
    const { rule } = await run([file], {}, answer, { config })
    expect(rule('no secrets')).toMatchObject({ severity: 'error', areas: [{ start: 207, end: 412 }] })
    expect(rule('file is focused')).toMatchObject({ severity: 'error', confidence: 0.98 })
    expect(rule('file is focused').areas).toBeUndefined()
    expect(rule('file is focused').min).toBeUndefined()
  })

  test('formulas see confidence and facts; a facts rule makes no call', async () => {
    const file = write('a.js', 'a()\n'.repeat(50))
    const config = 'files:\n  - pattern: "**/*.js"\n    rules:\n      - "no magic numbers":\n          error!: confidence > 0.5 and file.lines > 10\n      - "file is too long":\n          warning!: file.lines > 20\n      - "file is huge":\n          error!: file.lines > 800\n'
    const { rule, client } = await run([file], {}, () => 0.4, { config })
    expect(rule('no magic numbers')).toMatchObject({ severity: 'error', confidence: 0.6, formula: 'confidence > 0.5 and file.lines > 10' })
    expect(rule('file is too long')).toMatchObject({ severity: 'warning', formula: 'file.lines > 20' })
    expect(rule('file is too long').question).toBeUndefined()
    expect(rule('file is huge')).toMatchObject({ severity: 'ok', formula: 'file.lines > 800' })
    expect(Object.keys(client.calls[0].questions)).toEqual(['no_magic_numbers'])
  })

  test('criteria travel with the question', async () => {
    const file = write('a.js', 'a()\n')
    const config = 'files:\n  - pattern: "**/*.js"\n    rules:\n      - "no secrets":\n          criteria: { yes: A literal key or password, no: Names of variables only }\n'
    const { client } = await run([file], {}, () => 0, { config })
    expect(client.calls[0].questions.no_secrets.criteria).toEqual({ true: 'Names of variables only', false: 'A literal key or password' })
  })

  test('a failed call is skipped, never passed', async () => {
    const file = write('a.js', 'a()\n')
    const { rule, summary } = await run([file], { LINTOBOT_RULES: 'no magic numbers' }, () => {
      throw new Error('boom')
    })
    expect(rule('no magic numbers')).toMatchObject({ severity: 'skipped', reason: 'boom' })
    expect(rule('no magic numbers').confidence).toBeUndefined()
    expect(summary).toMatchObject({ skipped: 1, errors: 0, calls: 0 })
  })

  test('an unanswered question is skipped; a failed piece skips a pass but not a finding', async () => {
    const small = write('a.js', 'a()\n')
    expect((await run([small], { LINTOBOT_RULES: 'no magic numbers' }, () => null)).rule('no magic numbers')).toMatchObject({ severity: 'skipped', reason: 'the model gave no answer' })

    const big = write('big.js', BIG)
    const failing = (found: number): FakeAnswer => (_key, _q, state) => {
      if (state.code.includes('f5()')) throw new Error('down')
      return state.code.includes('retry(3)') ? 1 - found : 0.9
    }
    const passed = await run([big], { LINTOBOT_RULES: 'no magic numbers' }, failing(0.2), { config: SMALL_BUDGET })
    expect(passed.rule('no magic numbers')).toMatchObject({ severity: 'skipped', reason: 'down' })
    const found = await run([big], { LINTOBOT_RULES: 'no magic numbers' }, failing(0.95), { config: SMALL_BUDGET })
    expect(found.rule('no magic numbers')).toMatchObject({ severity: 'error', confidence: 0.95, parts: 5 })
  })

  test('cached answers cost no call and give the same result', async () => {
    const file = write('a.js', 'const a = 1\n')
    const cache = new Cache('cache')
    const first = await run([file], { LINTOBOT_RULES: 'no magic numbers;no secrets' }, undefined, { cache })
    const second = await run([file], { LINTOBOT_RULES: 'no magic numbers;no secrets' }, undefined, { cache })
    expect(first.summary).toMatchObject({ calls: 1, cached: 0 })
    expect(second.summary).toMatchObject({ calls: 0, cached: 2, tokens: 0 })
    expect(second.records).toEqual(first.records)

    const third = await run([file], { LINTOBOT_RULES: 'no magic numbers;no secrets;no globals' }, undefined, { cache })
    expect(third.summary).toMatchObject({ calls: 1, cached: 2 })
    expect(Object.keys(third.client.calls[0].questions)).toEqual(['no_globals'])
  })

  test('binary files and files without rules are left out', async () => {
    const binary = write('a.bin', 'a\0b')
    const { summary } = await run([binary], { LINTOBOT_RULES: 'no magic numbers' })
    expect(summary.files).toBe(0)
  })
})

test('pool never runs more than its limit', async () => {
  const run = pool(3)
  let running = 0
  let most = 0
  await Promise.all(
    Array.from({ length: 20 }, () =>
      run(async () => {
        most = Math.max(most, ++running)
        await new Promise(resolve => setTimeout(resolve, 1))
        running--
      }),
    ),
  )
  expect(most).toBe(3)
})

test('error: false switches the error level off and keeps the warning', () => {
  const rule = { rule: { asksModel: true, formulas: {} }, error: false, warning: undefined } as never
  expect(verdict(rule, 0.99, { error: 0.9, warning: 0.7 }).severity).toBe('warning')
  expect(verdict(rule, 0.5, { error: 0.9, warning: 0.7 }).severity).toBe('ok')
})

describe('composition', () => {
  const SQL = '  db.execute("SELECT * FROM users")\n'
  const CODE = '  total = total + 1\n'
  /** 40 lines: lines 1-10 SQL, the rest code. Pieces of 10 lines. */
  const FILE = SQL.repeat(10) + CODE.repeat(30)
  const config = (formulas = '') => `files:
  - pattern: "*.rb"
    rules:
      - composition:
          code:
          sql: Raw SQL strings
          max_lines: 10
${formulas}`
  const bySight: FakeAnswer = (_key, question, state) => {
    if (!question.options) return 0.9
    return state.code.includes('SELECT') ? { code: 0.2, sql: 0.8, other: 0 } : { code: 1, sql: 0, other: 0 }
  }
  const mix = (records: unknown[]) => records.find(record => (record as CompositionRecord).type === 'composition') as CompositionRecord

  test('shares are the probabilities weighted by the size of each piece', async () => {
    write('a.rb', FILE)
    const { client, records, summary } = await run(['a.rb'], {}, bySight, { config: config() })
    expect(client.calls).toHaveLength(4)
    expect(client.calls[0].questions.code_sql).toMatchObject({ options: { code: '', sql: 'Raw SQL strings', other: 'None of the other options' } })
    expect(client.calls[0].state.outline).toBeUndefined()
    expect(mix(records)).toMatchObject({
      rule: 'code|sql',
      severity: 'ok',
      share: { code: 0.8, sql: 0.2, other: 0 },
      areas: { sql: [{ start: 1, end: 10 }], code: [{ start: 11, end: 40 }] },
      pieces: 4,
    })
    expect(summary).toMatchObject({ errors: 0, warnings: 0, skipped: 0 })
  })

  test('a formula over share gives the severity, with file facts beside it', async () => {
    write('a.rb', FILE)
    const error = await run(['a.rb'], {}, bySight, { config: config('          error!: share.sql > 0.1 and file.lines > 20\n') })
    expect(mix(error.records)).toMatchObject({ severity: 'error', formula: 'share.sql > 0.1 and file.lines > 20' })
    expect(error.summary.errors).toBe(1)
    const warning = await run(['a.rb'], {}, bySight, { config: config('          error!: share.sql > 0.5\n          warning!: share.code < 0.9\n') })
    expect(mix(warning.records)).toMatchObject({ severity: 'warning', formula: 'share.code < 0.9' })
  })

  test('blank lines weigh nothing and a blank piece is not asked', async () => {
    write('a.rb', SQL.repeat(10) + '\n'.repeat(10) + CODE.repeat(10))
    const { client, records } = await run(['a.rb'], {}, bySight, { config: config() })
    expect(client.calls).toHaveLength(2)
    expect(mix(records).share).toEqual({ code: 0.6, sql: 0.4, other: 0 })
  })

  test('checks keep their own cutting and share nothing with the composition', async () => {
    write('a.rb', FILE)
    const { client, results, rule } = await run(['a.rb'], {}, bySight, { config: `${config()}      - "no magic numbers"\n` })
    expect(client.calls).toHaveLength(5)
    expect(results[0]!.parts).toBe(1)
    expect(rule('no magic numbers')).toMatchObject({ severity: 'ok', confidence: 0.1 })
  })

  test('a piece without an answer leaves the composition skipped, never measured on the rest', async () => {
    write('a.rb', FILE)
    const { records, summary } = await run(['a.rb'], {}, (_key, _question, state) => (state.code.includes('SELECT') ? null : { code: 1, sql: 0, other: 0 }), { config: config('          error!: share.sql > 0.1\n') })
    expect(mix(records)).toMatchObject({ severity: 'skipped', reason: 'the model gave no answer' })
    expect(mix(records).share).toBeUndefined()
    expect(summary.skipped).toBe(1)
  })

  test('answers come from the cache on the second run', async () => {
    write('a.rb', FILE)
    const cache = new Cache('.cache')
    const first = await run(['a.rb'], {}, bySight, { config: config(), cache })
    const second = await run(['a.rb'], {}, bySight, { config: config(), cache })
    expect(second.client.calls).toHaveLength(0)
    expect(second.summary.cached).toBe(4)
    expect(mix(second.records).share).toEqual(mix(first.records).share)
  })

  test('--dry-run plans one call per piece', () => {
    const plan = planFile('a.rb', FILE, parseConfig(config()))!
    expect(plan.calls.map(call => call.lines)).toEqual([{ start: 1, end: 10 }, { start: 11, end: 20 }, { start: 21, end: 30 }, { start: 31, end: 40 }])
    expect(plan.calls.every(call => call.weight === 10)).toBe(true)
  })
})
