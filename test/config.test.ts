import { describe, expect, test } from 'bun:test'
import { ConfigError, parseConfig, resolveRules } from '../src/config/load.ts'
import { computeFacts } from '../src/facts/facts.ts'

const lines = (n: number) => 'x = 1\n'.repeat(n)
const facts = (path: string, n = 10) => computeFacts(path, lines(n))
const sentences = (applied: { rule: { sentence: string } }[]) => applied.map(item => item.rule.sentence)

const CONFIG = `
$dsl: lintobot/dsl
model: openrouter/typesafe/jev-1.14
defaults:
  error: 0.8
  warning: 0.5
ignore: ["dist/**"]
files:
  - pattern: "src/**/*.js"
    rules:
      - "no magic numbers"
      - "no secret values exposed":
          error: 0.6
          id: secrets
      - "one export per file":
          $if!: file.lines > 150
      - "long and broken":
          error!: confidence > 0.8 and file.lines > 300
      - "file is too long":
          error!: file.lines > 800
          warning!: file.lines > 400
  - pattern: "app/**/*.rb"
    $if!: file.lines > 5
    rules:
      - "no magic numbers":
          error: 0.3
      - composition:
          code:
          sql: Raw SQL
          error!: share.sql > 0.1
`

describe('config', () => {
  test('reads model, defaults and ignore', () => {
    const config = parseConfig(CONFIG)
    expect(config.model).toBe('openrouter/typesafe/jev-1.14')
    expect(config.defaults).toEqual({ error: 0.8, warning: 0.5, info: 0.9, context: 'outline' })
    expect(config.ignore).toEqual(['dist/**'])
    expect(config.parts).toEqual({ maxLines: 300, maxBytes: 30_000 })
  })

  test('env overrides the file', () => {
    const config = parseConfig(CONFIG, { LINTOBOT_MODEL: 'gateway/typesafe-ai/jev', LINTOBOT_ERROR: '0.95', LINTOBOT_CONCURRENCY: '2' })
    expect(config.model).toBe('gateway/typesafe-ai/jev')
    expect(config.defaults.error).toBe(0.95)
    expect(config.defaults.warning).toBe(0.5)
    expect(config.concurrency).toBe(2)
  })

  test('model may be a map', () => {
    const config = parseConfig('model: { id: aimlapi/typesafe/jev-1.14, concurrency: 3 }\nfiles: []')
    expect(config).toMatchObject({ model: 'aimlapi/typesafe/jev-1.14', concurrency: 3 })
  })

  test('rules apply by pattern, and $if! drops a rule by file facts', () => {
    const config = parseConfig(CONFIG)
    expect(sentences(resolveRules(config, facts('src/a.js', 10)))).toEqual([
      'no magic numbers', 'no secret values exposed', 'long and broken', 'file is too long',
    ])
    expect(sentences(resolveRules(config, facts('src/a.js', 200)))).toContain('one export per file')
    expect(resolveRules(config, facts('lib/a.js'))).toEqual([])
  })

  test('$if! on a files entry drops all its rules', () => {
    const config = parseConfig(CONFIG)
    expect(resolveRules(config, facts('app/models/user.rb', 3))).toEqual([])
    expect(sentences(resolveRules(config, facts('app/models/user.rb', 30)))).toEqual(['no magic numbers', 'code|sql'])
  })

  test('a threshold stays a number, a formula gives true or false from confidence and facts', () => {
    const config = parseConfig(CONFIG)
    const file = facts('src/a.js', 500)
    const first = resolveRules(config, file)
    const rule = (name: string, applied = first) => applied.find(item => item.rule.sentence === name)!
    expect(rule('no secret values exposed')).toMatchObject({ error: 0.6, warning: undefined })
    expect(rule('no secret values exposed').rule.id).toBe('secrets')
    expect(rule('no magic numbers')).toMatchObject({ error: undefined, warning: undefined })

    const sure = resolveRules(config, file, new Map([[rule('long and broken').rule, 0.85]]))
    expect(rule('long and broken', sure).error).toBe(true)
    const unsure = resolveRules(config, file, new Map([[rule('long and broken').rule, 0.5]]))
    expect(rule('long and broken', unsure).error).toBe(false)
    expect(rule('file is too long', first)).toMatchObject({ error: false, warning: true })
  })

  test('knows which rules need the model', () => {
    const [entry] = parseConfig(CONFIG).entries
    expect(entry.rules.map(rule => rule.asksModel)).toEqual([true, true, true, true, false])
  })

  test('a composition is a rule named by its categories, with `other` added and formulas over share', () => {
    const config = parseConfig(CONFIG)
    const rule = config.entries[1].rules[1]
    expect(rule).toMatchObject({ sentence: 'code|sql', asksModel: true, formulas: { error: 'share.sql > 0.1' } })
    expect(rule.composition).toEqual({ categories: { code: '', sql: 'Raw SQL', other: 'None of the other options' }, maxLines: 15 })
    expect(config.warnings).toEqual([])

    const file = facts('app/models/user.rb', 30)
    const mix = (applied: ReturnType<typeof resolveRules>) => applied.find(item => item.rule === rule)!
    expect(mix(resolveRules(config, file)).error).toBe(false)
    expect(mix(resolveRules(config, file, undefined, new Map([[rule, { code: 0.8, sql: 0.2, other: 0 }]]))).error).toBe(true)
    expect(mix(resolveRules(config, file, undefined, new Map([[rule, { code: 0.95, sql: 0.05, other: 0 }]]))).error).toBe(false)
  })

  test('a composition says what is wrong with it', () => {
    const mix = (body: string, list = 'rules') => `files:\n  - pattern: "*.rb"\n    ${list}:\n      - composition:\n${body.split('\n').map(line => `          ${line}`).join('\n')}\n`
    expect(() => parseConfig(mix('code:\nsql:\nerror!: share.sqll > 0.1'))).toThrow(/no key "sqll"/)
    expect(() => parseConfig(mix('code:\nsql:\nerror: 0.5'))).toThrow(/has no thresholds; write a formula/)
    expect(() => parseConfig(mix('raw-sql:\ncode:'))).toThrow(/"raw-sql" is not a category name/)
    expect(() => parseConfig(mix('error!: file.lines > 3'))).toThrow(/needs at least one category/)
    expect(() => parseConfig(mix('code:\nsql:\nmax_lines: 2'))).toThrow(/max_lines must be a whole number, 5 or more/)
    expect(() => parseConfig(mix('code:\nsql:\n$if!: share.sql > 0.1'))).toThrow(/cannot read share/)
    expect(() => parseConfig(mix('code:\nsql:', 'info'))).toThrow(/belongs under rules/)
    const own = parseConfig(mix('code:\nother: Plumbing\nerror!: share.other > 0.3')).entries[0].rules[0]
    expect(own.composition!.categories).toEqual({ code: '', other: 'Plumbing' })
    expect(() => parseConfig(mix('code:\nsql: { }'))).toThrow(/description of "sql" must be text/)
  })

  test('an unknown name is reported with its line', () => {
    const text = 'files:\n  - pattern: "*.js"\n    rules:\n      - "a rule":\n          error!: confidense > 0.8 and file.lnes > 3\n'
    expect(() => parseConfig(text)).toThrow(ConfigError)
    expect(() => parseConfig(text)).toThrow(/lintobot\.yml:5 .*unknown name "confidense"; did you mean "confidence"/)
    expect(() => parseConfig(text)).toThrow(/no key "lnes" in "file"/)
  })

  test('refuses bad options', () => {
    const rule = (options: string) => `files:\n  - pattern: "*.js"\n    rules:\n      - "a rule":\n          ${options}\n`
    expect(() => parseConfig(rule('eror: 0.5'))).toThrow(/lintobot.yml:5 .*unknown key "eror"/)
    expect(() => parseConfig(rule('error: 5'))).toThrow(/from 0 to 1/)
    expect(() => parseConfig(rule('$if!: confidence > 0.5'))).toThrow(/cannot read confidence/)
    expect(() => parseConfig('file: 1')).toThrow(/a name lintobot provides/)
    expect(() => parseConfig('files: [')).toThrow(ConfigError)
  })

  test('env is read by formulas, set or not', () => {
    const text = 'files:\n  - pattern: "*.js"\n    rules:\n      - "strict in CI":\n          $if!: env.CI != null\n'
    expect(resolveRules(parseConfig(text, {}), facts('a.js'))).toHaveLength(0)
    expect(resolveRules(parseConfig(text, { CI: '1' }), facts('a.js'))).toHaveLength(1)
  })

  test('$functions are shared conditions', () => {
    const text = '$functions:\n  big(n)!: file.lines > n\nfiles:\n  - pattern: "*.js"\n    rules:\n      - "split it":\n          $if!: big(100)\n'
    expect(resolveRules(parseConfig(text), facts('a.js', 50))).toHaveLength(0)
    expect(resolveRules(parseConfig(text), facts('a.js', 150))).toHaveLength(1)
  })

  test('a later entry replaces the same sentence', () => {
    const text = 'files:\n  - pattern: "**/*.js"\n    rules: ["no magic numbers"]\n  - pattern: "src/**"\n    rules:\n      - "no magic numbers": { error: 0.2 }\n'
    const applied = resolveRules(parseConfig(text), facts('src/a.js'))
    expect(applied).toHaveLength(1)
    expect(applied[0].error).toBe(0.2)
  })

  test('text from the file under review is never computed', () => {
    const config = parseConfig('')
    const file = computeFacts('src/{{ 1 + 1 }}.js', 'export const a = require("{{ boom")\n')
    expect(resolveRules(config, file).length).toBeGreaterThan(0)
  })
})

describe('zero-config', () => {
  test('LINTOBOT_RULES gives the rules for any file', () => {
    const config = parseConfig('', { LINTOBOT_RULES: 'no magic numbers; functions are short\nno secrets' })
    expect(config.entries[0].patterns).toBeNull()
    expect(sentences(resolveRules(config, facts('any/where.py')))).toEqual(['no magic numbers', 'functions are short', 'no secrets'])
  })

  test('LINTOBOT_RULES replaces the rules of a config file', () => {
    const config = parseConfig(CONFIG, { LINTOBOT_RULES: 'no secrets' })
    expect(sentences(resolveRules(config, facts('lib/a.js')))).toEqual(['no secrets'])
    expect(config.defaults.error).toBe(0.8)
  })

  test('the recommended preset has seven rules, some gated by facts', () => {
    const config = parseConfig('')
    expect(config.entries[0].rules).toHaveLength(7)
    expect(config.defaults).toEqual({ error: 0.9, warning: 0.7, info: 0.9, context: 'outline' })
    const small = sentences(resolveRules(config, facts('a.js', 10)))
    expect(small).toEqual(['file is focused on a single thing', 'no global state polluted', 'no magic numbers', 'no secret values exposed'])
    const big = computeFacts('a.js', '// note\nif (a) b()\n'.repeat(100))
    expect(resolveRules(config, big)).toHaveLength(7)
  })
})

test('the schema reports every problem at once, each with its line and the rule sentence', () => {
  const text = [
    'defaults:',
    '  warnin: 0.7',
    'files:',
    '  - pattern: "src/**/*.ts"',
    '    excep: x',
    '    rules:',
    '      - "no secrets"',
    '      - "no magic numbers":',
    '          whole: maybe',
    '          max_line: 3',
    '      - "is scoped":',
    '  - rules: ["x"]',
  ].join('\n')
  let message = ''
  try {
    parseConfig(text)
  } catch (error) {
    message = (error as Error).message
  }
  expect(message).toContain('lintobot.yml:2  defaults.warnin  unknown key "warnin"')
  expect(message).toContain('lintobot.yml:5  files[1].excep  unknown key "excep"')
  expect(message).toContain('lintobot.yml:9  "no magic numbers".whole  "maybe" is not one of: true, false')
  expect(message).toContain('lintobot.yml:10  "no magic numbers".max_line  unknown key "max_line"')
  expect(message).toContain('lintobot.yml:12  files[2]  missing required field "pattern"')
  expect(message).not.toContain('is scoped')
})

test('a top-level key of the user is not a schema problem', () => {
  expect(() => parseConfig('limits:\n  long: 400\nfiles:\n  - pattern: "a"\n    rules:\n      - "short":\n          error!: file.lines > limits.long\n')).not.toThrow()
})
