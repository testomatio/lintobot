import { expect, test } from 'bun:test'
import { computeFacts } from '../src/facts/facts.ts'

const JS = `// Orders
import fs from 'node:fs'
import { a, b } from './util.js'
const db = require('../db/client')

/* block
   comment */
export function total(items) {
  if (items.length === 0 || !items[0]) {
    for (const item of items) {
      while (item.next) item = item.next
    }
  }
  return 1
}

export default class Orders {}
export { a as first, b }
module.exports.legacy = 1
`

test('path facts', () => {
  expect(computeFacts('src/orders/total.js', JS)).toMatchObject({ path: 'src/orders/total.js', ext: 'js', dir: 'src/orders', name: 'total.js' })
})

test('line facts', () => {
  const facts = computeFacts('src/orders/total.js', JS)
  expect(facts.lines).toBe(19)
  expect(facts.blank_lines).toBe(2)
  expect(facts.comment_lines).toBe(3)
  expect(facts.code_lines).toBe(14)
  expect(facts.longest_line).toBe('      while (item.next) item = item.next'.length)
  expect(facts.max_depth).toBe(3)
})

test('imports, exports and complexity', () => {
  const facts = computeFacts('src/orders/total.js', JS)
  expect(facts.imports).toEqual(['node:fs', './util.js', '../db/client'])
  expect(facts.exports.sort()).toEqual(['Orders', 'b', 'default', 'first', 'legacy', 'total'].sort())
  expect(facts.complexity).toBe(5) // if, ||, for, while
})

test('other languages', () => {
  expect(computeFacts('a.py', 'import os\nfrom app.db import session\n\ndef f():\n\treturn 1\n')).toMatchObject({
    imports: ['app.db', 'os'].reverse().sort(),
    max_depth: 1,
    lines: 5,
  })
  expect(computeFacts('a.rb', "require 'json'\nrequire_relative '../db'\n").imports).toEqual(['json', '../db'])
  expect(computeFacts('a.go', 'import (\n\t"fmt"\n\tlog "github.com/x/log"\n)\n').imports).toEqual(['fmt', 'github.com/x/log'])
})

test('an unknown extension still counts lines', () => {
  expect(computeFacts('notes.xyz', 'a\n\nb\n')).toMatchObject({ lines: 3, code_lines: 2, blank_lines: 1, comment_lines: 0 })
  expect(computeFacts('empty.js', '')).toMatchObject({ lines: 0, code_lines: 0, complexity: 1, max_depth: 0 })
})
