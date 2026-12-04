import { describe, expect, test } from 'bun:test'
import { parseConfig, resolveRules } from '../src/config/load.ts'
import { planFile } from '../src/engine/plan.ts'
import { lint } from '../src/engine/run.ts'
import type { FileResult } from '../src/engine/types.ts'
import { computeFacts } from '../src/facts/facts.ts'
import { FakeClient } from '../src/model/fake.ts'
import { createReporter } from '../src/report/index.ts'
import { reportPlan } from '../src/report/plan.ts'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const sentences = (config: string, file: string) => resolveRules(parseConfig(config), computeFacts(file, 'x = 1\n')).map(item => item.rule.sentence)
const block = (n: number) => `function f${n}() {\n${'  work()\n'.repeat(97)}}\n\n`
const LONG = Array.from({ length: 6 }, (_, n) => block(n)).join('')
const ranges = (config: string, file: string, env = {}) =>
  planFile(file, LONG, parseConfig(config, env))!.calls.map(call => ({
    rules: call.planned.map(item => item.applied.rule.sentence),
    lines: call.lines ? `${call.lines.start}–${call.lines.end}` : 'whole',
  }))

describe('except', () => {
  const CONFIG = `
files:
  - pattern: "app/controllers/**/*.rb"
    except: "app/controllers/legacy/**"
    rules:
      - "no magic numbers":
          except: ["app/controllers/api/**", "**/*_concern.rb"]
      - "no secrets":
          except: "**/health_controller.rb"
      - "thin controller"
  - pattern: "app/**/*.rb"
    except: ["app/models/**", "app/jobs/**"]
    rules: ["no global state"]
`

  test('on a rule: the rule does not apply to matching files (a list or one glob)', () => {
    expect(sentences(CONFIG, 'app/controllers/orders_controller.rb')).toEqual(['no magic numbers', 'no secrets', 'thin controller', 'no global state'])
    expect(sentences(CONFIG, 'app/controllers/api/orders_controller.rb')).toEqual(['no secrets', 'thin controller', 'no global state'])
    expect(sentences(CONFIG, 'app/controllers/paging_concern.rb')).toEqual(['no secrets', 'thin controller', 'no global state'])
    expect(sentences(CONFIG, 'app/controllers/health_controller.rb')).toEqual(['no magic numbers', 'thin controller', 'no global state'])
  })

  test('on a files entry: matching files are not part of the entry (one glob or a list)', () => {
    expect(sentences(CONFIG, 'app/controllers/legacy/old_controller.rb')).toEqual(['no global state'])
    expect(sentences(CONFIG, 'app/models/user.rb')).toEqual([])
    expect(sentences(CONFIG, 'app/jobs/mail_job.rb')).toEqual([])
    expect(sentences(CONFIG, 'app/services/pay.rb')).toEqual(['no global state'])
  })

  test('an excepted entry gives the file neither its context nor its part size', () => {
    const config = 'files:\n  - pattern: "lib/**"\n    rules: ["no magic numbers"]\n  - pattern: "lib/**"\n    except: "lib/gen/**"\n    max_lines: 100\n    context: { note: Hand written. }\n    rules: ["no secrets"]\n'
    expect(planFile('lib/gen/a.js', LONG, parseConfig(config))!.calls.map(call => Object.keys(call.state))).toEqual([
      ['path', 'language', 'outline', 'code'], ['path', 'language', 'outline', 'code'],
    ])
    expect(planFile('lib/a.js', LONG, parseConfig(config))!.calls.some(call => call.state.note === 'Hand written.')).toBe(true)
  })

  test('is decided before any model call', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lintobot-except-'))
    const home = process.cwd()
    process.chdir(dir)
    try {
      fs.mkdirSync('lib/gen', { recursive: true })
      fs.writeFileSync('lib/gen/a.js', 'a()\n')
      const config = parseConfig('files:\n  - pattern: "lib/**"\n    rules:\n      - "no magic numbers": { except: "lib/gen/**" }\n')
      const client = new FakeClient()
      const summary = await lint(['lib/gen/a.js'], { config, client }, { file() {}, end() {} })
      expect(client.calls).toHaveLength(0)
      expect(summary.files).toBe(0)
    } finally {
      process.chdir(home)
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test('must be text', () => {
    expect(() => parseConfig('files:\n  - pattern: "*.js"\n    except: 3\n    rules: []\n')).toThrow(/except must be text or a list of texts/)
    expect(() => parseConfig('files:\n  - pattern: "*.js"\n    rules:\n      - "a rule": { except: { a: 1 } }\n')).toThrow(/except must be text/)
  })
})

describe('max_lines', () => {
  const CONFIG = `
parts: { max_lines: 300 }
files:
  - pattern: "app/**/*.rb"
    rules: ["no magic numbers"]
  - pattern: "app/controllers/api/**_controller.rb"
    max_lines: 600
    rules:
      - "thin controller"
      - "no secrets"
      - "no direct SQL":
          max_lines: 150
`

  test('rule over entry over top level; rules are grouped into calls by their cutting', () => {
    expect(ranges(CONFIG, 'app/models/user.rb')).toEqual([
      { rules: ['no magic numbers'], lines: '1–300' },
      { rules: ['no magic numbers'], lines: '301–600' },
    ])
    expect(ranges(CONFIG, 'app/controllers/api/orders_controller.rb')).toEqual([
      { rules: ['no magic numbers'], lines: '1–300' },
      { rules: ['no magic numbers'], lines: '301–600' },
      { rules: ['thin controller', 'no secrets'], lines: 'whole' },
      { rules: ['no direct SQL'], lines: '1–100' },
      { rules: ['no direct SQL'], lines: '101–200' },
      { rules: ['no direct SQL'], lines: '201–300' },
      { rules: ['no direct SQL'], lines: '301–400' },
      { rules: ['no direct SQL'], lines: '401–500' },
      { rules: ['no direct SQL'], lines: '501–600' },
    ])
  })

  test('the entry is the one the rule was written in, not any entry matching the file', () => {
    const plan = planFile('app/controllers/api/orders_controller.rb', LONG, parseConfig(CONFIG))!
    expect(plan.parts).toBeUndefined()
    expect(planFile('app/models/user.rb', LONG, parseConfig(CONFIG))!.parts).toBe(2)
  })

  test('LINTOBOT_PART_LINES overrides only the top-level default', () => {
    const calls = ranges(CONFIG, 'app/controllers/api/orders_controller.rb', { LINTOBOT_PART_LINES: '200' })
    expect(calls.filter(call => call.rules[0] === 'no magic numbers').map(call => call.lines)).toEqual(['1–200', '201–400', '401–600'])
    expect(calls.filter(call => call.rules[0] === 'thin controller').map(call => call.lines)).toEqual(['whole'])
    expect(calls.filter(call => call.rules[0] === 'no direct SQL')).toHaveLength(6)
  })

  test('rules with the same context and size share calls, a different context or size does not', () => {
    const config = 'files:\n  - pattern: "*.js"\n    rules:\n      - "a": { max_lines: 200 }\n      - "b": { max_lines: 200 }\n      - "c": { max_lines: 200, context: { note: Text } }\n      - "d"\n'
    expect(ranges(config, 'a.js').map(call => call.rules.join('+'))).toEqual(['a+b', 'a+b', 'a+b', 'c', 'c', 'c', 'd', 'd'])
  })

  test('each check reports the parts and areas of its own cutting; the header says parts only when they agree', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lintobot-cut-'))
    const home = process.cwd()
    process.chdir(dir)
    try {
      fs.writeFileSync('a.js', LONG)
      const config = (fine: string) => parseConfig(`files:\n  - pattern: "*.js"\n    rules:\n      - "no magic numbers"\n      - "no direct SQL":${fine}\n          error: 0.9\n`)
      const run = async (fine: string) => {
        const results: FileResult[] = []
        const client = new FakeClient((_key, _question, state) => (state.code.includes('f3()') ? 0.95 : 0.1))
        await lint(['a.js'], { config: config(fine), client }, { file: result => void results.push(result), end() {} })
        let out = ''
        createReporter('pretty', text => void (out += text), {}).file(results[0])
        return { result: results[0], out }
      }

      const mixed = await run('\n          max_lines: 100')
      expect(mixed.result.parts).toBeUndefined()
      expect(mixed.result.records[0]).toMatchObject({ rule: 'no magic numbers', parts: 2, areas: [{ start: 301, end: 600 }] })
      expect(mixed.result.records[1]).toMatchObject({ rule: 'no direct SQL', parts: 6, min: 0.1, max: 0.95, areas: [{ start: 301, end: 400 }] })
      expect(mixed.out).toStartWith('a.js  (600 lines)\n')
      expect(mixed.out).toContain('lines 301–600\n')
      expect(mixed.out).toContain('lines 301–400\n')

      const same = await run('')
      expect(same.result.parts).toBe(2)
      expect(same.out).toStartWith('a.js  (600 lines, 2 parts)\n')
    } finally {
      process.chdir(home)
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test('--dry-run shows the line range of every call of every cutting', () => {
    let out = ''
    reportPlan([planFile('app/controllers/api/orders_controller.rb', LONG, parseConfig(CONFIG))!], 'pretty', text => void (out += text))
    expect(out).toContain('    lines 301–600 · ')
    expect(out).toContain('    whole file · ')
    expect(out).toContain('    lines 501–600 · ')
    expect(out).toContain('9 calls')
  })

  test('config errors', () => {
    const entry = (line: string) => `files:\n  - pattern: "*.js"\n${line}    rules: ["a rule"]\n`
    const rule = (options: string) => `files:\n  - pattern: "*.js"\n    rules:\n      - "a rule": ${options}\n`
    expect(() => parseConfig(entry('    parts: { max_lines: 200 }\n'))).toThrow(/parts belongs to the top level; on a files entry write max_lines: N/)
    expect(() => parseConfig(rule('{ whole: true, max_lines: 150 }'))).toThrow(/whole: true asks about the file as a whole, max_lines about its parts/)
    for (const bad of ['19', '150.5', '"150"', '0']) {
      expect(() => parseConfig(entry(`    max_lines: ${bad}\n`))).toThrow(/max_lines must be a whole number, 20 or more/)
      expect(() => parseConfig(rule(`{ max_lines: ${bad} }`))).toThrow(/max_lines must be a whole number, 20 or more/)
    }
    expect(parseConfig(entry('    max_lines: 20\n')).entries[0].maxLines).toBe(20)
    expect(parseConfig(rule('{ max_lines: 20 }')).entries[0].rules[0].maxLines).toBe(20)
  })
})
