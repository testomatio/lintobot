import { describe, expect, test } from 'bun:test'
import type { CheckRecord, CompositionRecord, FileResult, Summary } from '../src/engine/types.ts'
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

describe('composition', () => {
  const categories = { code: '', sql: 'Raw SQL strings or query fragments', template: 'HTML built in code', other: 'None of the other options' }
  const mix = (more: Partial<CompositionRecord>): CompositionRecord => ({ type: 'composition', file: 'app/orders.rb', rule: 'code|sql|template', severity: 'ok', categories, question: 'Q?', model: 'jev', ...more })
  const share = { code: 0.81, sql: 0.14, template: 0.05, other: 0 }
  const file = (record: CompositionRecord, checks: CheckRecord[] = []): FileResult => ({ file: 'app/orders.rb', lines: 120, parts: 1, records: [...checks, record] })
  const lines = (result: FileResult, options: { quiet?: boolean } = {}) => report('pretty', options, [result]).split('\n')

  test('one line: what the largest category means, its percent, then the names of the others', () => {
    const passed = mix({ share: { code: 0.05, sql: 0.93, template: 0.02, other: 0 } })
    expect(lines(file(passed))[1]).toBe('  ✅ Raw SQL strings or query fragments (93%)  code|template')
  })

  test('a category without a description, and `other` left as it comes, are named by their key', () => {
    expect(lines(file(mix({ share })))[1]).toBe('  ✅ code (81%)  sql|template')
    expect(lines(file(mix({ share: { code: 0.4, sql: 0, template: 0, other: 0.6 }, id: 'mix' })))[1]).toBe('  ✅ other (60%)  code|sql|template (mix)')
    const own = mix({ share: { code: 0.4, sql: 0, template: 0, other: 0.6 }, categories: { ...categories, other: 'Plumbing' } })
    expect(lines(file(own))[1]).toBe('  ✅ Plumbing (60%)  code|sql|template')
  })

  test('a failed one adds the comparison that is true and where the category is', () => {
    const failed = mix({ severity: 'error', share, formula: 'share.sql > 0.1 or share.template > 0.5', areas: { sql: [{ start: 40, end: 54 }, { start: 90, end: 104 }], code: [{ start: 1, end: 39 }] } })
    const out = lines(file(failed))
    expect(out[1]).toBe('  ❌ code (81%)  sql|template  sql 14% > 10%   lines 40–54, 90–104')
    expect(out[2]).toBe('')
  })

  test('a passed one is listed under the collapsed checks; --quiet drops it', () => {
    const passed = file(mix({ share }), [check('app/orders.rb', 'a', 'ok', 0.1)])
    expect(lines(passed).slice(1, 3)).toEqual(['  ✅ 1 rule', '  ✅ code (81%)  sql|template'])
    expect(lines(passed, { quiet: true })[0]).not.toContain('app/orders.rb')
  })

  test('a share just over the limit is not printed as equal to it; another kind of formula is shown as written', () => {
    expect(lines(file(mix({ severity: 'warning', share: { code: 0.896, sql: 0.104, other: 0 }, formula: 'share.sql > 0.1' })))[1]).toContain('sql 10.4% > 10%')
    expect(lines(file(mix({ severity: 'error', share, formula: 'share.sql > share.template' })))[1]).toContain('share.sql > share.template')
  })

  test('skipped says why; jsonl carries the record as it is', () => {
    const skipped = mix({ severity: 'skipped', reason: 'the model gave no answer' })
    expect(lines(file(skipped))[1]).toContain('skipped: the model gave no answer')
    const record = mix({ severity: 'error', share, formula: 'share.sql > 0.1' })
    expect(JSON.parse(report('jsonl', {}, [file(record)]).split('\n')[0]!)).toEqual(record)
  })
})

test('a hint is printed under a failed rule only, and is never sent to the model', async () => {
  const { parseConfig } = await import('../src/config/load.ts')
  const { lint } = await import('../src/engine/run.ts')
  const { FakeClient } = await import('../src/model/fake.ts')
  const { createReporter } = await import('../src/report/index.ts')
  const fs = await import('node:fs')
  const os = await import('node:os')
  const path = await import('node:path')
  const config = parseConfig(`
files:
  - pattern: "**/*.js"
    rules:
      - "no magic numbers":
          hint: |
            Move the number into
            a named constant.
      - "no secrets":
          hint: Use the vault.
      - "file is short":
          warning!: file.lines > 0
          hint: Split it.
`)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lintobot-hint-'))
  const file = path.join(dir, 'a.js')
  fs.writeFileSync(file, 'x = 42\n')
  const run = async (format: 'pretty' | 'markdown' | 'jsonl') => {
    const out: string[] = []
    const client = new FakeClient(key => (key === 'no_magic_numbers' ? 0.95 : 0.05))
    await lint([file], { config, client }, createReporter(format, text => void out.push(text), {}))
    return { text: out.join(''), client }
  }
  const pretty = await run('pretty')
  expect(pretty.text).toContain('95%\n     Hint: Move the number into a named constant.\n')
  expect(pretty.text).toContain('file is short\n     Hint: Split it.\n')
  expect(pretty.text).not.toContain('Use the vault')
  expect(JSON.stringify(pretty.client.calls)).not.toContain('named constant')
  expect((await run('markdown')).text).toContain('| ❌ | **no magic numbers**<br>Hint: Move the number into a named constant. | 95% |')
  const records = (await run('jsonl')).text.trim().split('\n').map(line => JSON.parse(line))
  expect(records.map(record => record.hint)).toEqual(['Move the number into a named constant.', undefined, 'Split it.', undefined])
  fs.rmSync(dir, { recursive: true, force: true })
  expect(() => parseConfig('files:\n  - pattern: "*.js"\n    rules:\n      - "no x":\n          hint: [a]\n')).toThrow()
  expect(() => parseConfig('files:\n  - pattern: "*.js"\n    info:\n      - "reads files":\n          hint: a\n')).toThrow('unknown key "hint"')
})
