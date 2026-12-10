import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseConfig } from '../src/config/load.ts'
import { Cache } from '../src/engine/cache.ts'
import { fileVariables } from '../src/engine/context.ts'
import { planFile } from '../src/engine/plan.ts'
import { lint } from '../src/engine/run.ts'
import type { CheckRecord, Summary } from '../src/engine/types.ts'
import { cutPieces, lineRanges } from '../src/files/pieces.ts'
import { FakeClient } from '../src/model/fake.ts'
import { reportPlan } from '../src/report/plan.ts'

const home = process.cwd()
let dir: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lintobot-context-'))
  process.chdir(dir)
  fs.mkdirSync('lib/helper', { recursive: true })
  fs.mkdirSync('docs/helpers', { recursive: true })
  fs.writeFileSync('lib/helper/Files.js', CODE)
  fs.writeFileSync('docs/helpers/Files.md', '# Files\n\nseeFile, grabFile\n')
  fs.writeFileSync('docs/conventions.md', 'Use async functions.\n')
})
afterEach(() => {
  process.chdir(home)
  fs.rmSync(dir, { recursive: true, force: true })
})

const CODE = 'export function seeFile() {}\n\nexport function grabFile() {}\n'
const rules = (text: string, top = '') => `${top}files:\n  - pattern: "lib/**/*.js"\n${text}`
const states = (config: string, file = 'lib/helper/Files.js', shell = true) => {
  const parsed = parseConfig(config)
  parsed.shell = shell
  return planFile(file, fs.readFileSync(file, 'utf8'), parsed)!
}

async function run(config: string, options: { cache?: Cache } = {}) {
  const client = new FakeClient(() => 0.9)
  const records: CheckRecord[] = []
  let summary!: Summary
  await lint(['lib/helper/Files.js'], { config: parseConfig(config), client, ...options }, { file: result => void records.push(...(result.records as CheckRecord[])), end: s => void (summary = s) })
  return { client, records, summary }
}

describe('parts', () => {
  const block = (n: number, lines: number) => `function f${n}() {\n${'  work()\n'.repeat(lines - 3)}}\n\n`

  test('a file over max_lines is cut at top-level boundaries though it fits the bytes', () => {
    const text = [1, 2, 3, 4, 5].map(n => block(n, 100)).join('')
    expect(cutPieces(text, 1_000_000, 500)).toEqual([text])
    const pieces = cutPieces(text, 1_000_000, 300)
    expect(lineRanges(pieces)).toEqual([{ start: 1, end: 300 }, { start: 301, end: 500 }])
    expect(pieces.join('')).toBe(text)
  })

  test('a block longer than max_lines is cut at line ends', () => {
    const text = block(1, 700)
    expect(lineRanges(cutPieces(text, 1_000_000, 300))).toEqual([{ start: 1, end: 300 }, { start: 301, end: 600 }, { start: 601, end: 700 }])
  })

  test('the default and the top level', () => {
    const text = block(1, 100) + block(2, 100) + block(3, 100) + block(4, 100)
    fs.writeFileSync('lib/long.js', text)
    expect(states(rules('    rules: ["no magic numbers"]\n'), 'lib/long.js').parts).toBe(2)
    expect(states(rules('    rules: ["no magic numbers"]\n', 'parts: { max_lines: 100 }\n'), 'lib/long.js').parts).toBe(4)
  })

  test('bad settings are refused', () => {
    expect(() => parseConfig('parts: { max_line: 3 }')).toThrow(/lintobot.yml:1 .*unknown key "max_line"/)
    expect(() => parseConfig('parts: { max_lines: 0 }')).toThrow(/1 or more/)
    expect(() => parseConfig('model: { id: a/b, max_bytes: 100 }')).toThrow(/moved to parts.max_bytes/)
    expect(() => parseConfig('', { LINTOBOT_PART_LINES: 'many' })).toThrow(/LINTOBOT_PART_LINES/)
  })
})

describe('context config', () => {
  test('entries are files, commands, text, or a map with its own cap', () => {
    const config = parseConfig(
      'context:\n  style!file: docs/conventions.md\n  recent!sh: git log -1\n  glossary: A helper is a class.\n  big: { from!file: docs/big.md, max_bytes: 8000 }\n  note: { from: Short text }\nfiles: []\n',
    )
    expect(config.context).toEqual({
      style: { kind: 'file', source: 'docs/conventions.md', maxBytes: 4000 },
      recent: { kind: 'sh', source: 'git log -1', maxBytes: 4000 },
      glossary: { kind: 'text', source: 'A helper is a class.', maxBytes: 4000 },
      big: { kind: 'file', source: 'docs/big.md', maxBytes: 8000 },
      note: { kind: 'text', source: 'Short text', maxBytes: 4000 },
    })
  })

  test('refuses reserved names, bad names and markers that are not built yet', () => {
    for (const name of ['path', 'language', 'outline', 'code', 'part']) {
      expect(() => parseConfig(`context:\n  ${name}: text\n`)).toThrow(/pick another name/)
    }
    expect(() => parseConfig('context:\n  my-docs: text\n')).toThrow(/identifier/)
    expect(() => parseConfig('context:\n  api!mdq: docs/api.md section("Auth")\n')).toThrow(/!mdq is not supported yet/)
    expect(() => parseConfig('context:\n  shape!outline: lib/a.js\n')).toThrow(/!outline is not supported yet/)
    expect(() => parseConfig('context:\n  x!js: run()\n')).toThrow(/lintobot.yml:2 .*marker "js"/)
    expect(() => parseConfig('context:\n  x: { max_bytes: 10 }\n')).toThrow(/needs from/)
    expect(() => parseConfig('context: [a]\n')).toThrow(/map of named entries/)
    expect(() => parseConfig(rules('    rules:\n      - "a rule":\n          context: { code: text }\n'))).toThrow(/pick another name/)
  })

  test('variables of the linted file', () => {
    expect(fileVariables('lib/helper/Files.js')).toEqual({ FILE: 'lib/helper/Files.js', DIR: 'lib/helper', STEM: 'Files', EXT: 'js' })
  })
})

describe('context in calls', () => {
  const THREE_LEVELS = rules(
    '    context:\n      example: An exemplary helper.\n      style: null\n    rules:\n      - "documented in the `docs` section":\n          context:\n            docs!file: docs/helpers/$STEM.md\n      - "structured like the `example`"\n      - "no magic numbers"\n',
    'context:\n  style!file: docs/conventions.md\n  team: Platform\n',
  )

  test('levels merge by name, null removes, and each entry is its own section', () => {
    const plan = states(THREE_LEVELS)
    expect(plan.calls).toHaveLength(2)
    const [withDocs, plain] = plan.calls
    expect(withDocs.state).toEqual({
      path: 'lib/helper/Files.js', language: 'javascript', outline: ['export function seeFile() {}', 'export function grabFile() {}'],
      team: 'Platform', example: 'An exemplary helper.', docs: '# Files\n\nseeFile, grabFile\n', code: CODE,
    })
    expect(withDocs.planned.map(item => item.applied.rule.sentence)).toEqual(['documented in the `docs` section'])
    expect(Object.keys(plain.state)).toEqual(['path', 'language', 'outline', 'team', 'example', 'code'])
    expect(plain.planned).toHaveLength(2)
  })

  test('rules with the same context share one call', () => {
    const plan = states(rules('    rules: ["no magic numbers", "no secrets"]\n', 'context:\n  style!file: docs/conventions.md\n'))
    expect(plan.calls).toHaveLength(1)
    expect(plan.calls[0].state.style).toBe('Use async functions.\n')
  })

  test('a missing file skips the rule that asks for it, and is simply absent at group and top level', async () => {
    const config = rules(
      '    context:\n      example!file: lib/helper/Nope.js\n    rules:\n      - "documented in the `docs` section":\n          context:\n            docs!file: docs/helpers/$STEM.txt\n      - "no magic numbers"\n',
      'context:\n  style!file: docs/none.md\n',
    )
    const plan = states(config)
    expect(plan.calls).toHaveLength(1)
    expect(Object.keys(plan.calls[0].state)).toEqual(['path', 'language', 'outline', 'code'])
    const { records, client, summary } = await run(config)
    expect(records[0]).toMatchObject({ severity: 'skipped', reason: 'context "docs": no file docs/helpers/Files.txt' })
    expect(records[1]).toMatchObject({ rule: 'no magic numbers', severity: 'ok' })
    expect(client.calls).toHaveLength(1)
    expect(summary.skipped).toBe(1)
  })

  test('a command gets the file variables and runs in the folder of the config', () => {
    fs.mkdirSync('conf')
    fs.writeFileSync('conf/marker.txt', '')
    const config = parseConfig('context:\n  seen!sh: echo "$STEM.$EXT in $DIR ($FILE)"; ls\nfiles:\n  - pattern: "lib/**"\n    rules: ["no magic numbers"]\n', {}, 'conf/lintobot.yml')
    const plan = planFile('lib/helper/Files.js', CODE, config)!
    expect(plan.calls[0].state.seen).toBe('Files.js in lib/helper (lib/helper/Files.js)\nmarker.txt\n')
  })

  test('a failed command or --no-shell leaves the entry out; on a rule it skips the rule', () => {
    const config = rules('    rules:\n      - "follows the log":\n          context:\n            log!sh: exit 3\n      - "no magic numbers"\n', 'context:\n  top!sh: echo hello\n')
    const plan = states(config)
    expect(plan.unasked.map(item => item.reason)).toEqual(['context "log": the command failed with 3'])
    expect(plan.calls[0].state.top).toBe('hello\n')

    const off = states(config, 'lib/helper/Files.js', false)
    expect(off.unasked[0].reason).toBe('context "log": commands are off (--no-shell)')
    expect('top' in off.calls[0].state).toBe(false)
  })

  test('nothing runs when the config is loaded', () => {
    parseConfig('context:\n  made!sh: touch made.txt\nfiles: []\n')
    expect(fs.existsSync('made.txt')).toBe(false)
  })

  test('an entry is cut to its max_bytes and context counts against the call', () => {
    fs.writeFileSync('docs/long.md', 'a line of docs\n'.repeat(2000))
    fs.writeFileSync('lib/long.js', 'work()\n'.repeat(250))
    const config = (cap: string) => rules('    rules: ["no magic numbers"]\n', `parts: { max_bytes: 4000 }\ncontext:\n  docs: { from!file: docs/long.md${cap} }\n`)
    const capped = states(config(', max_bytes: 2000'), 'lib/long.js')
    expect(Buffer.byteLength(capped.calls[0].state.docs as string)).toBeLessThanOrEqual(2000)
    expect((capped.calls[0].state.docs as string).endsWith('docs\n')).toBe(true)
    expect(capped.parts).toBeGreaterThan(1)
    for (const call of capped.calls) {
      expect(Buffer.byteLength(JSON.stringify(call.state))).toBeLessThanOrEqual(4000)
      expect(call.state.docs).toBe(capped.calls[0].state.docs)
    }
    const byDefault = states(rules('    rules: ["no magic numbers"]\n', 'context:\n  docs!file: docs/long.md\n'), 'lib/long.js')
    expect(Buffer.byteLength(JSON.stringify(byDefault.calls[0].state.docs)) - 2).toBeLessThanOrEqual(4000)
  })

  test('the context text is part of the cache key', async () => {
    const config = rules('    rules: ["no magic numbers"]\n', 'context:\n  style!file: docs/conventions.md\n')
    const cache = new Cache('cache')
    expect((await run(config, { cache })).summary).toMatchObject({ calls: 1, cached: 0 })
    expect((await run(config, { cache })).summary).toMatchObject({ calls: 0, cached: 1 })
    fs.writeFileSync('docs/conventions.md', 'Use callbacks.\n')
    expect((await run(config, { cache })).summary).toMatchObject({ calls: 1, cached: 0 })
  })

  test('--dry-run lists the context entries of each call with their sizes', () => {
    let out = ''
    reportPlan([states(THREE_LEVELS)], 'jsonl', text => void (out += text))
    const [plan] = out.trim().split('\n').map(line => JSON.parse(line))
    expect(plan.sent).toEqual([
      { bytes: expect.any(Number), context: { team: 8, example: 20, docs: 27 }, rules: ['documented in the `docs` section'] },
      { bytes: expect.any(Number), context: { team: 8, example: 20 }, rules: ['structured like the `example`', 'no magic numbers'] },
    ])
    out = ''
    reportPlan([states(THREE_LEVELS)], 'pretty', text => void (out += text))
    expect(out).toContain('whole file · ')
    expect(out).toContain('· 1 question · context: team 8 bytes, example 20 bytes, docs 27 bytes\n')
  })
})
