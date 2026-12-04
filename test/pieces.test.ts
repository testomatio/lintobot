import { describe, expect, test } from 'bun:test'
import { cost, cutPieces, head, outline } from '../src/files/pieces.ts'

const block = (name: string, lines: number) => `function ${name}() {\n${'  work()\n'.repeat(lines)}}\n\n`

describe('pieces', () => {
  test('a file within the budget is one piece', () => {
    const text = block('a', 3) + block('b', 3)
    expect(cutPieces(text, 10_000)).toEqual([text])
  })

  test('a longer file is cut at top-level boundaries and neighbours are merged', () => {
    const blocks = ['a', 'b', 'c', 'd', 'e'].map(name => block(name, 10))
    const text = blocks.join('')
    const budget = cost(blocks[0]) * 2 + 10
    const pieces = cutPieces(text, budget)
    expect(pieces).toEqual([blocks[0] + blocks[1], blocks[2] + blocks[3], blocks[4]])
    for (const piece of pieces) expect(piece.startsWith('function ')).toBe(true)
  })

  test('pieces are contiguous, cover the file and fit the budget', () => {
    const text = block('small', 2) + block('huge', 400) + `const long = "${'x'.repeat(5000)}"\n` + block('tail', 5)
    const pieces = cutPieces(text, 1000)
    expect(pieces.join('')).toBe(text)
    for (const piece of pieces) expect(cost(piece)).toBeLessThanOrEqual(1000)
  })

  test('an indented blank-line break is not a boundary', () => {
    const text = `class A {\n${'  a() {}\n\n'.repeat(3)}}\n\nclass B {}\n`
    const pieces = cutPieces(text, cost(text) - 5)
    expect(pieces).toHaveLength(2)
    expect(pieces[1]).toBe('class B {}\n')
  })

  test('cost counts bytes as they are in JSON', () => {
    expect(cost('a"b\n')).toBe(6)
    expect(cost('é')).toBe(2)
  })

  test('head keeps whole lines from the start', () => {
    expect(head('one\ntwo\nthree\n', 10)).toBe('one\ntwo\n')
    expect(head('short', 100)).toBe('short')
  })

  test('outline lists top-level declarations and collapses imports', () => {
    const text = [
      "import fs from 'node:fs'",
      "const path = require('path')",
      '',
      'export class OrdersController {',
      '  index() {}',
      '}',
      '',
      'function helper(a, b) {',
      '}',
      'def index',
      '// a comment',
    ].join('\n')
    expect(outline(text)).toEqual(['imports', 'export class OrdersController', 'function helper(a, b)', 'def index'])
  })
})
