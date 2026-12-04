import { expect, test } from 'bun:test'
import { questionKey, toQuestion, violation } from '../src/rules/question.ts'

test('"no X" is asked as a detection: yes means broken', () => {
  const asked = toQuestion('no magic numbers')
  expect(asked).toEqual({ instructions: 'In the `code` section, does the code contain magic numbers?', detects: true })
  expect(violation(asked, 0.94)).toBe(0.94)
  expect(toQuestion('No secret values exposed.').instructions).toBe('In the `code` section, does the code contain secret values exposed?')
})

test('any other sentence is asserted: yes means it holds', () => {
  const asked = toQuestion('comments explain intent')
  expect(asked).toEqual({ instructions: 'In the `code` section, is it true that comments explain intent?', detects: false })
  expect(violation(asked, 0.75)).toBe(0.25)
  expect(toQuestion('nothing is global').detects).toBe(false)
})

test('ask replaces the wording, not the direction', () => {
  expect(toQuestion('no global state polluted', 'Does the code modify global state?')).toEqual({
    instructions: 'Does the code modify global state?',
    detects: true,
  })
  expect(toQuestion('one export per file', 'Does the file export one thing?').detects).toBe(false)
})

test('question keys are unique identifiers', () => {
  const taken = new Set<string>()
  expect(questionKey('no magic numbers', taken)).toBe('no_magic_numbers')
  expect(questionKey('No magic-numbers!', taken)).toBe('no_magic_numbers_2')
  expect(questionKey('3 exports at most', taken)).toBe('r_3_exports_at_most')
  expect(questionKey('…', taken)).toBe('rule')
  for (const key of taken) expect(key).toMatch(/^[a-z_][a-z0-9_]*$/)
})

test('an info statement is asked about the code, with is and has turned into a question', () => {
  const ask = (statement: string) => toQuestion(statement, undefined, true).instructions
  expect(ask('launches job')).toBe('In the `code` section, does the code launches job?')
  expect(ask('is a @project scoped')).toBe('In the `code` section, is the code a @project scoped?')
  expect(ask('has I/O interactions')).toBe('In the `code` section, does the code have I/O interactions?')
  expect(toQuestion('launches job', 'Does it enqueue a job?', true)).toEqual({ instructions: 'Does it enqueue a job?', detects: true })
})
