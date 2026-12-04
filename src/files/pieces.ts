/** Bytes a text takes inside the JSON state. */
export const cost = (text: string) => Buffer.byteLength(JSON.stringify(text)) - 2

const splitLines = (text: string) => text.split(/(?<=\n)/)

const lineCount = (text: string) => text.split('\n').length - (text.endsWith('\n') ? 1 : 0)

/**
 * Cuts a file into contiguous pieces of at most `maxBytes` bytes and `maxLines` lines that together are the file.
 * Cuts fall on top-level boundaries (a blank line followed by a line at indentation 0);
 * a block that is too big by itself is cut at line ends, a line that is too big anywhere.
 */
export function cutPieces(text: string, maxBytes: number, maxLines = Infinity): string[] {
  const fits = (size: number, lines: number) => size <= maxBytes && lines <= maxLines
  if (fits(cost(text), lineCount(text))) return [text]

  const blocks: string[] = []
  let block = ''
  const lines = splitLines(text)
  lines.forEach((line, i) => {
    if (block && /^\S/.test(line) && lines[i - 1].trim() === '') {
      blocks.push(block)
      block = ''
    }
    block += line
  })
  blocks.push(block)

  const units = blocks.flatMap(b => (fits(cost(b), lineCount(b)) ? [b] : splitLines(b).flatMap(line => halve(line, maxBytes))))

  const pieces: string[] = []
  let piece = ''
  let size = 0
  let count = 0
  for (const unit of units) {
    const unitSize = cost(unit)
    const unitLines = lineCount(unit)
    if (piece && !fits(size + unitSize, count + unitLines)) {
      pieces.push(piece)
      piece = ''
      size = 0
      count = 0
    }
    piece += unit
    size += unitSize
    count += unitLines
  }
  pieces.push(piece)
  return pieces
}

export interface Lines {
  start: number
  end: number
}

/** The lines each piece covers, counted from 1. A piece that ends inside a line shares that line with the next. */
export function lineRanges(pieces: string[]): Lines[] {
  let line = 1
  return pieces.map(piece => {
    const breaks = piece.split('\n').length - 1
    const start = line
    line += breaks
    return { start, end: piece.endsWith('\n') ? Math.max(start, line - 1) : line }
  })
}

function halve(text: string, budget: number): string[] {
  if (cost(text) <= budget || text.length < 2) return [text]
  const middle = text.length >> 1
  return [...halve(text.slice(0, middle), budget), ...halve(text.slice(middle), budget)]
}

/** The start of a file that fits the budget, ending at a line end when it can. */
export function head(text: string, budget: number): string {
  if (cost(text) <= budget) return text
  let result = ''
  let size = 0
  for (const line of splitLines(text)) {
    size += cost(line)
    if (size > budget) break
    result += line
  }
  return result || halve(text, budget)[0]
}

const IMPORT = /^(import|from|require|require_relative|use|using|include|#include|package)\b|^(const|let|var)\s.*=\s*require\(/
const DECLARATION =
  /^(export|async|function|class|def|module|interface|type|enum|func|fn|pub|struct|impl|trait|public|private|protected|abstract|static|final|const|let|var|namespace|object)\b/
const OUTLINE_LIMIT = 60

/** Top-level declarations of a file, read from lines at indentation 0. Imports collapse to one entry. */
export function outline(text: string): string[] {
  const entries: string[] = []
  for (const line of text.split('\n')) {
    if (IMPORT.test(line)) {
      if (entries.at(-1) !== 'imports') entries.push('imports')
    } else if (DECLARATION.test(line)) {
      entries.push(line.replace(/\s*[{(:=]?\s*$/, '').slice(0, 80))
    }
    if (entries.length > OUTLINE_LIMIT) {
      entries[OUTLINE_LIMIT] = '...'
      break
    }
  }
  return entries
}
