import { describe, expect, test } from 'bun:test'
import type { CheckRecord, FileResult, Summary } from '../src/engine/types.ts'
import { createReporter, type Format } from '../src/report/index.ts'

const check = (file: string, rule: string, severity: CheckRecord['severity'], confidence?: number, more: Partial<CheckRecord> = {}): CheckRecord => ({
  type: 'check', file, rule, severity, ...(confidence !== undefined && { confidence }), question: `Q: ${rule}?`, model: 'jev-1.14.0', ...more,
})

const ORDERS: FileResult = {
  file: 'app/controllers/orders_controller.rb',
  lines: 120,
  parts: 1,
  records: [
    check('app/controllers/orders_controller.rb', 'no magic numbers', 'error', 0.94),
    check('app/controllers/orders_controller.rb', 'file is focused on a single thing', 'warning', 0.78),
    check('app/controllers/orders_controller.rb', 'no secret values exposed', 'ok', 0.02, { id: 'secrets' }),
    check('app/controllers/orders_controller.rb', 'comments actually explain intent', 'skipped', undefined, { reason: 'the model gave no answer' }),
  ],
}
const PLAYWRIGHT: FileResult = {
  file: 'lib/helper/Playwright.js',
  lines: 5026,
  parts: 7,
  records: [
    check('lib/helper/Playwright.js', 'no direct CDP access', 'error', 0.84, { min: 0.06, max: 0.84, parts: 7, areas: [{ start: 1260, end: 2074 }, { start: 3639, end: 4377 }] }),
    check('lib/helper/Playwright.js', 'no confusing duplicate commands', 'warning', 0.81, { min: 0.1, max: 0.81, parts: 7, areas: [{ start: 2917, end: 4377 }] }),
    check('lib/helper/Playwright.js', 'no secret values exposed', 'ok', 0.1, { min: 0.03, max: 0.1, parts: 7, areas: [] }),
    check('lib/helper/Playwright.js', 'file is focused on a single thing', 'ok', 0.2),
  ],
}
const USER: FileResult = {
  file: 'src/user.js',
  lines: 40,
  parts: 1,
  records: ['a', 'b', 'c', 'd', 'e'].map(rule => check('src/user.js', rule, 'ok', 0.1)),
}
const CLEAN_PARTS: FileResult = { ...PLAYWRIGHT, records: PLAYWRIGHT.records.slice(2) }
const SUMMARY: Summary = { type: 'summary', files: 3, errors: 2, warnings: 2, skipped: 1, notes: 0, calls: 14, cached: 0, tokens: 38_200, cost: 0.00153, ms: 3120 }

function report(format: Format, options: { quiet?: boolean } = {}, files = [ORDERS, PLAYWRIGHT, USER], summary = SUMMARY): string {
  let out = ''
  const reporter = createReporter(format, text => void (out += text), options)
  files.forEach(file => reporter.file(file))
  reporter.end(summary)
  return out
}

describe('pretty', () => {
  test('one line per check; areas for failed checks of a file in parts; a clean file is one line', () => {
    expect(report('pretty')).toBe(`app/controllers/orders_controller.rb
  ❌ no magic numbers                                     94%
  ⚠️  file is focused on a single thing                    78%
  ✅ no secret values exposed (secrets)
  ⏭️  comments actually explain intent  skipped: the model gave no answer

lib/helper/Playwright.js  (5026 lines, 7 parts)
  ❌ no direct CDP access                                 84%   lines 1260–2074, 3639–4377
  ⚠️  no confusing duplicate commands                      81%   lines 2917–4377
  ✅ no secret values exposed                           3–10%
  ✅ file is focused on a single thing

src/user.js
  ✅ 5 rules

3 files · 2 errors · 2 warnings · 1 skipped · 14 calls · 38k tokens · $0.0015 · 3.1s
`)
  })

  test('a clean file in parts still shows how close each check came', () => {
    expect(report('pretty', {}, [CLEAN_PARTS])).toStartWith(`lib/helper/Playwright.js  (5026 lines, 7 parts)
  ✅ no secret values exposed                           3–10%
  ✅ file is focused on a single thing
`)
  })

  test('--quiet drops passed checks and clean files', () => {
    const out = report('pretty', { quiet: true })
    expect(out).not.toContain('✅')
    expect(out).not.toContain('src/user.js')
    expect(out).toContain('❌ no magic numbers')
    expect(out).toContain('⏭️  comments actually explain intent')
  })

  test('the summary leaves out what is not known and counts in the singular', () => {
    const summary = { ...SUMMARY, files: 1, errors: 1, warnings: 0, skipped: 0, calls: 1, tokens: 640, cost: undefined, ms: 420 }
    expect(report('pretty', {}, [], summary)).toBe('1 file · 1 error · 0 warnings · 1 call · 640 tokens · 0.4s\n')
  })

  test('never colours text that is not for a terminal', () => {
    expect(report('pretty')).not.toContain('\u001b[')
  })
})

describe('jsonl and json', () => {
  test('jsonl is one record per line, then the summary', () => {
    const lines = report('jsonl').trimEnd().split('\n').map(line => JSON.parse(line))
    expect(lines).toHaveLength(14)
    expect(lines[0]).toEqual({
      type: 'check', file: 'app/controllers/orders_controller.rb', rule: 'no magic numbers', severity: 'error', confidence: 0.94,
      question: 'Q: no magic numbers?', model: 'jev-1.14.0',
    })
    expect(lines[4]).toMatchObject({ min: 0.06, max: 0.84, parts: 7, areas: [{ start: 1260, end: 2074 }, { start: 3639, end: 4377 }] })
    expect(lines.at(-1)).toEqual(SUMMARY)
  })

  test('json is the same records in one document', () => {
    const document = JSON.parse(report('json'))
    expect(document.results).toHaveLength(13)
    expect(document.results[2]).toMatchObject({ id: 'secrets', severity: 'ok' })
    expect(document.summary).toEqual(SUMMARY)
  })

  test('--quiet keeps problems only', () => {
    const lines = report('jsonl', { quiet: true }).trimEnd().split('\n').map(line => JSON.parse(line))
    expect(lines.map(line => line.severity ?? line.type)).toEqual(['error', 'warning', 'skipped', 'error', 'warning', 'summary'])
  })
})
