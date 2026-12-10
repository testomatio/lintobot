import { describe, expect, test } from 'bun:test'
import { parseConfig, type Rule } from '../src/config/load.ts'
import { QuestionKeys, RuleQuestion, withOther } from '../src/rules/question.ts'

const question = (sentence: string, more: Partial<Rule> = {}) => new RuleQuestion({ sentence, info: false, ...more })
const follows = (sentence: string) => `A code rule says: "${sentence}". Does the code in the \`code\` section follow this rule?`

describe('a rule', () => {
  test('is quoted as written, whatever its grammar, and yes always means it is followed', () => {
    const sentences = [
      'no magic numbers',
      'no request processing is happening here',
      'there are no magic numbers except in enums and in SQL',
      'has proper not found handling',
      'does not call Job classes',
      'index/show/create/update return json serialized data',
    ]
    for (const sentence of sentences) {
      expect(question(sentence).instructions).toBe(follows(sentence))
      expect(question(sentence).confidence(0.75)).toBe(0.25)
    }
  })

  test('loses its last full stop and its line breaks', () => {
    expect(question(' No secret values\n  exposed. ').instructions).toBe(follows('No secret values exposed'))
  })

  test('ask is sent as it is; yes means broken under "no …" and fine under any other sentence', () => {
    const forbids = question('no global state polluted', { ask: 'Does the code modify global state?' })
    expect(forbids.instructions).toBe('Does the code modify global state?')
    expect(forbids.confidence(0.75)).toBe(0.75)
    expect(question('one export per file', { ask: 'Does the file export one thing?' }).confidence(0.75)).toBe(0.25)
    expect(question('nothing is global', { ask: 'Is all state local?' }).confidence(0.75)).toBe(0.25)
  })
})

describe('criteria', () => {
  const criteria = { true: 'a literal key', false: 'only names' }

  test('of a rule "no X" describe X, so they change places when the question is whether the rule is followed', () => {
    expect(question('no secrets', { criteria }).toModel()).toEqual({ instructions: follows('no secrets'), criteria: { true: 'only names', false: 'a literal key' } })
  })

  test('stay as written for any other sentence, under ask and for info', () => {
    expect(question('keys come from the environment', { criteria }).criteria).toEqual(criteria)
    expect(question('no secrets', { criteria, ask: 'Is a key hardcoded?' }).criteria).toEqual(criteria)
    expect(question('no secrets', { criteria, info: true }).criteria).toEqual(criteria)
  })
})

test('an info statement is quoted too, and yes means it is true', () => {
  for (const sentence of ['launches job', 'is a @project scoped', 'does not call services', 'no tests exist for it']) {
    expect(question(sentence, { info: true }).instructions).toBe(`Does the code in the \`code\` section do or have this: "${sentence}"?`)
    expect(question(sentence, { info: true }).confidence(0.75)).toBe(0.75)
  }
  const asked = question('no jobs', { info: true, ask: 'Is it free of jobs?' })
  expect(asked.instructions).toBe('Is it free of jobs?')
  expect(asked.confidence(0.75)).toBe(0.75)
})

test('a composition offers its categories, with other last unless the config has its own', () => {
  const config = parseConfig('files:\n  - pattern: "*.rb"\n    rules:\n      - composition:\n          code:\n          sql: Raw SQL\n')
  expect(new RuleQuestion(config.entries[0]!.rules[0]!).toModel()).toEqual({
    instructions: 'In the `code` section, which of these is most of the code?',
    options: { code: '', sql: 'Raw SQL', other: 'None of the other options' },
  })
  expect(withOther({ other: 'Unknown', code: '' })).toEqual({ other: 'Unknown', code: '' })
})

test('question keys are unique identifiers', () => {
  const keys = new QuestionKeys()
  const given = ['no magic numbers', 'No magic-numbers!', '3 exports at most', '…'].map(name => keys.next(name))
  expect(given).toEqual(['no_magic_numbers', 'no_magic_numbers_2', 'r_3_exports_at_most', 'rule'])
})
