import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseConfig } from '../src/config/load.ts'
import { planFile } from '../src/engine/plan.ts'
import { lint } from '../src/engine/run.ts'
import type { CheckRecord, FileResult, InfoRecord, Summary } from '../src/engine/types.ts'
import { type FakeAnswer, FakeClient } from '../src/model/fake.ts'
import { createReporter, type Format } from '../src/report/index.ts'
import { reportPlan } from '../src/report/plan.ts'
import { toQuestion, violation } from '../src/rules/question.ts'

const home = process.cwd()
let dir: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lintobot-info-'))
  process.chdir(dir)
})
afterEach(() => {
  process.chdir(home)
  fs.rmSync(dir, { recursive: true, force: true })
})

const entry = (body: string) => `files:\n  - pattern: "**/*.ts"\n${body}`
const CONFIG = entry(`    rules:
      - "no magic numbers"
    info:
      - "has I/O interactions"
      - "talks to the database":
          show: 0.8
          id: db
          ask: Does the code run a database query or open a connection?
      - "is a large module":
          show!: file.lines > 400
      - "no tests exist for it":
          show!: confidence > 0.5 and file.lines > 2
`)

async function run(config: string, text: string, answer: FakeAnswer, env: Record<string, string> = {}) {
  fs.writeFileSync('a.ts', text)
  const client = new FakeClient(answer)
  const results: FileResult[] = []
  let summary!: Summary
  await lint(['a.ts'], { config: parseConfig(config, env), client }, { file: result => void results.push(result), end: s => void (summary = s) })
  const records = results.flatMap(result => result.records)
  const info = (statement: string) => records.find(record => record.type === 'info' && record.statement === statement) as InfoRecord
  return { client, results, records, summary, info }
}

function report(format: Format, results: FileResult[], summary?: Summary, options: { quiet?: boolean } = {}): string {
  let out = ''
  const reporter = createReporter(format, text => void (out += text), options)
  results.forEach(result => reporter.file(result))
  if (summary) reporter.end(summary)
  return out
}

describe('info config', () => {
  test('bare, with show, with show!; kept apart from the rules', () => {
    const [group] = parseConfig(CONFIG).entries
    expect(group.rules.map(rule => rule.sentence)).toEqual(['no magic numbers'])
    expect(group.info.map(item => [item.sentence, item.info, item.asksModel, item.formulas.show])).toEqual([
      ['has I/O interactions', true, true, undefined],
      ['talks to the database', true, true, undefined],
      ['is a large module', true, false, 'file.lines > 400'],
      ['no tests exist for it', true, true, 'confidence > 0.5 and file.lines > 2'],
    ])
    expect(group.info[1]).toMatchObject({ id: 'db', ask: 'Does the code run a database query or open a connection?', options: { show: 0.8 } })
  })

  test('an entry may have only info, but needs rules or info', () => {
    expect(parseConfig(entry('    info: ["has I/O interactions"]\n')).entries[0]).toMatchObject({ rules: [], info: [{ sentence: 'has I/O interactions' }] })
    expect(() => parseConfig(entry('    max_lines: 100\n'))).toThrow(/an entry needs rules or info/)
  })

  test('error and warning are not for info, show is not for rules', () => {
    expect(() => parseConfig(entry('    info:\n      - "has I/O":\n          error: 0.9\n'))).toThrow(/lintobot\.yml:5 +"has I\/O"\S* +unknown key "error"/)
    expect(() => parseConfig(entry('    info:\n      - "has I/O":\n          warning!: confidence > 0.5\n'))).toThrow(/unknown key "warning"/)
    expect(() => parseConfig(entry('    rules:\n      - "no magic numbers":\n          show: 0.5\n'))).toThrow(/unknown key "show"/)
    expect(() => parseConfig(entry('    info:\n      - "has I/O": { show: 2 }\n'))).toThrow(/show must be a number from 0 to 1/)
    expect(() => parseConfig(entry('    info:\n      - "has I/O": { whole: true, max_lines: 50 }\n'))).toThrow(/give one of them/)
    expect(() => parseConfig(entry('    info:\n      - "has I/O":\n          show!: confidense > 1\n'))).toThrow(/lintobot\.yml:5 .*unknown name "confidense"/)
  })

  test('LINTOBOT_INFO gives statements for any file, with or without LINTOBOT_RULES', () => {
    const only = parseConfig('', { LINTOBOT_INFO: 'has I/O interactions; reads files\nuses the network' })
    expect(only.entries).toHaveLength(1)
    expect(only.entries[0]).toMatchObject({ patterns: null, rules: [] })
    expect(only.entries[0].info.map(item => item.sentence)).toEqual(['has I/O interactions', 'reads files', 'uses the network'])
    const both = parseConfig(CONFIG, { LINTOBOT_RULES: 'no secrets', LINTOBOT_INFO: 'reads files' })
    expect(both.entries[0].rules.map(rule => rule.sentence)).toEqual(['no secrets'])
    expect(both.entries[0].info.map(item => item.sentence)).toEqual(['reads files'])
  })
})

describe('info questions', () => {
  test('a statement is asked as it reads and confidence is P(yes), never inverted', () => {
    const asked = toQuestion('has I/O interactions', undefined, true)
    expect(asked.instructions).toBe('In the `code` section, does the code have I/O interactions?')
    expect(violation(asked, 0.9)).toBe(0.9)
  })

  test('a "no …" statement is not rewritten', () => {
    const asked = toQuestion('no tests exist for it', undefined, true)
    expect(asked.instructions).toBe('In the `code` section, does the code no tests exist for it?')
    expect(violation(asked, 0.8)).toBe(0.8)
    expect(toQuestion('no tests exist for it').instructions).toBe('In the `code` section, does the code contain tests exist for it?')
  })

  test('ask replaces the question, not the direction', () => {
    const asked = toQuestion('talks to the database', 'Does the code run a query?', true)
    expect(asked).toEqual({ instructions: 'Does the code run a query?', detects: true })
  })

  test('info items share the call of the rules with the same context and cutting', () => {
    const plan = planFile('a.ts', 'a()\n', parseConfig(CONFIG))!
    expect(plan.calls).toHaveLength(1)
    expect(Object.fromEntries(plan.calls[0].planned.map(item => [item.key, item.question.instructions]))).toEqual({
      no_magic_numbers: 'In the `code` section, does the code contain magic numbers?',
      has_i_o_interactions: 'In the `code` section, does the code have I/O interactions?',
      db: 'Does the code run a database query or open a connection?',
      no_tests_exist_for_it: 'In the `code` section, does the code no tests exist for it?',
    })
    const apart = planFile('a.ts', 'a()\n', parseConfig(entry('    rules: ["no magic numbers"]\n    info:\n      - "has I/O": { context: { note: Text } }\n')))!
    expect(apart.calls).toHaveLength(2)
  })

  test('--rule selects an info item by sentence or id', () => {
    const config = parseConfig(CONFIG)
    expect(planFile('a.ts', 'a()\n', config, ['db'])!.applied.map(item => item.rule.sentence)).toEqual(['talks to the database'])
    expect(planFile('a.ts', 'a()\n', config, ['has I/O interactions', 'no magic numbers'])!.applied).toHaveLength(2)
  })
})

describe('info results', () => {
  const yes = (values: Record<string, number>): FakeAnswer => key => values[key] ?? 0.1

  test('shown at or above the threshold: defaults.info (0.9), or its own show', async () => {
    const { info, records, summary } = await run(CONFIG, 'a()\n', yes({ has_i_o_interactions: 0.9, db: 0.79 }))
    expect(info('has I/O interactions')).toEqual({
      type: 'info', file: 'a.ts', statement: 'has I/O interactions', confidence: 0.9, shown: true,
      question: 'In the `code` section, does the code have I/O interactions?', model: 'fake-1',
    })
    expect(info('talks to the database')).toMatchObject({ id: 'db', confidence: 0.79, shown: false })
    expect(records.map(record => record.type)).toEqual(['check', 'info', 'info', 'info', 'info'])
    expect(summary).toMatchObject({ errors: 0, warnings: 0, skipped: 0, notes: 1, calls: 1 })

    const low = await run(CONFIG, 'a()\n', yes({ has_i_o_interactions: 0.89, db: 0.8 }))
    expect(low.info('has I/O interactions').shown).toBe(false)

    const global = await run(`defaults: { info: 0.5 }\n${CONFIG}`, 'a()\n', yes({ has_i_o_interactions: 0.5 }))
    expect(global.info('has I/O interactions').shown).toBe(true)
    const fromEnv = await run(CONFIG, 'a()\n', yes({ has_i_o_interactions: 0.6 }), { LINTOBOT_INFO_CONFIDENCE: '0.6' })
    expect(fromEnv.info('has I/O interactions').shown).toBe(true)
    expect(low.info('talks to the database').shown).toBe(true)
    const unmoved = await run(CONFIG, 'a()\n', yes({ has_i_o_interactions: 0.5 }), { LINTOBOT_WARNING: '0.4' })
    expect(unmoved.info('has I/O interactions').shown).toBe(false)
  })

  test('show! reads confidence and facts; one that reads only facts asks nothing', async () => {
    const small = await run(CONFIG, 'a()\n', yes({ no_tests_exist_for_it: 0.9 }))
    expect(small.info('no tests exist for it')).toMatchObject({ shown: false, confidence: 0.9 })
    expect(small.info('is a large module')).toEqual({ type: 'info', file: 'a.ts', statement: 'is a large module', shown: false, formula: 'file.lines > 400' })

    const big = await run(`parts: { max_lines: 1000 }\n${CONFIG}`, 'a()\n'.repeat(401), yes({ no_tests_exist_for_it: 0.9 }))
    expect(big.info('no tests exist for it')).toMatchObject({ shown: true, confidence: 0.9, formula: 'confidence > 0.5 and file.lines > 2' })
    expect(big.info('is a large module')).toMatchObject({ shown: true, formula: 'file.lines > 400' })
    expect(Object.keys(big.client.calls[0].questions)).not.toContain('is_a_large_module')
    expect(big.summary.notes).toBe(2)

    const facts = await run(entry('    info:\n      - "is a large module":\n          show!: file.lines > 0\n'), 'a()\n', () => 0)
    expect(facts.client.calls).toHaveLength(0)
    expect(facts.summary.notes).toBe(1)
  })

  test('on a file in parts: the highest confidence and the areas at or above the threshold', async () => {
    const block = (n: number) => `function f${n}() {\n${'  work()\n'.repeat(97)}}\n\n`
    const text = Array.from({ length: 6 }, (_, n) => block(n)).join('')
    const answer: FakeAnswer = (key, _question, state) => (key === 'reads_files' && /f[13]\(\)|f4\(\)/.test(state.code) ? 0.95 : 0.2)
    const config = entry('    max_lines: 100\n    rules: ["no magic numbers"]\n    info:\n      - "reads files"\n      - "uses the network"\n')
    const { info, results, summary } = await run(config, text, answer)
    expect(info('reads files')).toMatchObject({
      confidence: 0.95, shown: true, min: 0.2, max: 0.95, parts: 6,
      areas: [{ start: 101, end: 200 }, { start: 301, end: 500 }],
    })
    expect(info('uses the network')).toMatchObject({ confidence: 0.2, shown: false, min: 0.2, max: 0.2, areas: [], parts: 6 })
    expect(report('pretty', results, summary)).toBe(`a.ts  (600 lines, 6 parts)
Reads files
  ✅ no magic numbers                                     20%

1 file · 0 errors · 0 warnings · 1 note · 6 calls · ${summary.tokens < 1000 ? summary.tokens : `${Math.round(summary.tokens / 1000)}k`} tokens · 0.0s
`.replace('0.0s', `${(summary.ms / 1000).toFixed(1)}s`))
  })

  test('a failed piece skips the item unless it is already shown; a skipped item counts as skipped', async () => {
    const failing: FakeAnswer = () => {
      throw new Error('down')
    }
    const { info, summary, results } = await run(entry('    info: ["reads files"]\n'), 'a()\n', failing)
    expect(info('reads files')).toEqual({
      type: 'info', file: 'a.ts', statement: 'reads files', shown: false,
      question: 'In the `code` section, does the code reads files?', skipped: true, reason: 'down',
    })
    expect(summary).toMatchObject({ skipped: 1, notes: 0 })
    expect(report('pretty', results, undefined, { quiet: true })).toBe('a.ts\n  ⏭️  reads files  skipped: down\n\n')
  })
})

describe('info in reports', () => {
  const check = (rule: string, severity: CheckRecord['severity'], confidence: number): CheckRecord => ({ type: 'check', file: 'src/a.ts', rule, severity, confidence })
  const note = (statement: string, confidence: number, shown = true, more: Partial<InfoRecord> = {}): InfoRecord => ({
    type: 'info', file: 'src/a.ts', statement, confidence, shown, question: `Q: ${statement}?`, model: 'jev', ...more,
  })
  const file = (records: FileResult['records'], parts = 1): FileResult => ({ file: 'src/a.ts', lines: 80, parts, records })
  const SUMMARY: Summary = { type: 'summary', files: 1, errors: 1, warnings: 0, skipped: 0, notes: 3, calls: 2, cached: 0, tokens: 900, ms: 1200 }

  const MIXED = file([
    check('no magic numbers', 'error', 0.94),
    note('has I/O interactions', 0.9),
    check('file is focused', 'warning', 0.78),
    note('talks to the database', 0.3, false),
    check('no secrets', 'ok', 0.02),
    note('executes shell commands', 1, true, { id: 'shell' }),
    { type: 'check', file: 'src/a.ts', rule: 'names are clear', severity: 'skipped', reason: 'down' },
  ])

  test('the sentence starts in the same column for every mark, and the percent ends in the same one', () => {
    const out = report('pretty', [MIXED])
    expect(out).toBe(
      [
        'src/a.ts',
        'Has I/O interactions, executes shell commands (shell)',
        '  ❌ no magic numbers                                     94%',
        '  ⚠️  file is focused                                      78%',
        '  ✅ no secrets',
        '  ⏭️  names are clear  skipped: down',
        '',
        '',
      ].join('\n'),
    )
    // ❌ ✅ 😻 take two cells; ⚠ and ⏭ take one and carry a variation selector that takes none, hence their extra space.
    const cells = (text: string) => [...text].reduce((sum, char) => sum + (/[❌✅😻]/u.test(char) ? 2 : char === '️' ? 0 : 1), 0)
    const rows = out.split('\n').filter(row => row.startsWith('  '))
    expect(new Set(rows.map(row => cells(row.slice(0, row.search(/[a-z]/)))))).toEqual(new Set([5]))
    expect(new Set(rows.filter(row => row.endsWith('%')).map(cells))).toEqual(new Set([61]))
  })

  test('info is one line under the file name; a clean file collapses its rules and keeps its notes', () => {
    const clean = file([check('no magic numbers', 'ok', 0.1), note('has I/O interactions', 0.9), check('no secrets', 'ok', 0.1), note('talks to the database', 0.2, false)])
    expect(report('pretty', [clean])).toBe('src/a.ts\nHas I/O interactions\n  ✅ 2 rules\n\n')
    expect(report('pretty', [file([note('has I/O interactions', 0.9)])])).toBe('src/a.ts\nHas I/O interactions\n\n')
    expect(report('pretty', [file([note('has I/O interactions', 0.2, false)])])).toBe('')
  })

  test('--quiet hides notes', () => {
    const out = report('pretty', [MIXED], undefined, { quiet: true })
    expect(out).not.toContain('😻')
    expect(out).toContain('❌ no magic numbers')
    const clean = file([check('no magic numbers', 'ok', 0.1), note('has I/O interactions', 0.9)])
    expect(report('pretty', [clean], undefined, { quiet: true })).toBe('')
  })

  test('the summary counts notes only when there are some', () => {
    expect(report('pretty', [], SUMMARY)).toBe('1 file · 1 error · 0 warnings · 3 notes · 2 calls · 900 tokens · 1.2s\n')
    expect(report('pretty', [], { ...SUMMARY, notes: 1 })).toContain('0 warnings · 1 note · 2 calls')
    expect(report('pretty', [], { ...SUMMARY, notes: 0 })).toBe('1 file · 1 error · 0 warnings · 2 calls · 900 tokens · 1.2s\n')
  })

  test('jsonl has a record for every item, shown or not, and notes in the summary', () => {
    const lines = report('jsonl', [MIXED], SUMMARY).trim().split('\n').map(line => JSON.parse(line))
    expect(lines[1]).toEqual({ type: 'info', file: 'src/a.ts', statement: 'has I/O interactions', confidence: 0.9, shown: true, question: 'Q: has I/O interactions?', model: 'jev' })
    expect(lines[3]).toMatchObject({ type: 'info', statement: 'talks to the database', shown: false, confidence: 0.3 })
    expect(lines.at(-1)).toMatchObject({ type: 'summary', notes: 3 })
    const quiet = report('jsonl', [MIXED], SUMMARY, { quiet: true }).trim().split('\n').map(line => JSON.parse(line))
    expect(quiet.map(line => line.type)).toEqual(['check', 'check', 'check', 'summary'])
  })

  test('--dry-run tells info items from rules', () => {
    const plan = planFile('a.ts', 'a()\n', parseConfig(CONFIG))!
    let out = ''
    reportPlan([plan], 'jsonl', text => void (out += text))
    expect(JSON.parse(out.split('\n')[0]!).rules).toEqual([
      { rule: 'no magic numbers', question: 'In the `code` section, does the code contain magic numbers?' },
      { info: 'has I/O interactions', question: 'In the `code` section, does the code have I/O interactions?' },
      { info: 'talks to the database', question: 'Does the code run a database query or open a connection?' },
      { info: 'is a large module', formula: 'file.lines > 400' },
      { info: 'no tests exist for it', question: 'In the `code` section, does the code no tests exist for it?' },
    ])
    out = ''
    reportPlan([plan], 'pretty', text => void (out += text))
    expect(out).toContain('  info: has I/O interactions\n    In the `code` section, does the code have I/O interactions?\n')
    expect(out).toContain('  no magic numbers\n')
  })
})
