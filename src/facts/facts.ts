import path from 'node:path'
import sloc from 'sloc'

export interface Facts {
  path: string
  ext: string
  dir: string
  name: string
  lines: number
  code_lines: number
  comment_lines: number
  blank_lines: number
  longest_line: number
  max_depth: number
  imports: string[]
  exports: string[]
  complexity: number
}

const SLOC_ALIAS: Record<string, string> = { cjs: 'js', mts: 'ts', cts: 'ts' }

const IMPORTS = [
  /^\s*import\s+(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm, // JS/TS, Dart
  /^\s*export\s+[^'"\n]*?\sfrom\s+['"]([^'"]+)['"]/gm,
  /\b(?:require|import)\(\s*['"]([^'"]+)['"]\s*\)/g,
  /^\s*(?:require|require_relative|load)\s+['"]([^'"]+)['"]/gm, // Ruby
  /^\s*from\s+([\w.]+)\s+import\b/gm, // Python
  /^import\s+([\w.]+)(?:\s+as\s+\w+)?\s*$/gm,
  /^\s*(?:import|use)\s+(?:static\s+)?([\w.\\:]+(?:\.\*)?)\s*;/gm, // Java, Kotlin, PHP, Rust
  /^\s*#include\s+[<"]([^>"]+)[>"]/gm,
]

/** Go: `import "fmt"` and the lines of an `import ( )` block. */
const GO_IMPORT = /^\s*(?:import\s+)?(?:[\w.]+\s+)?"([\w./-]+)"\s*$/gm

const EXPORTS = [
  /^\s*export\s+(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\*?|class|const|let|var|interface|type|enum)\s+([\w$]+)/gm,
  /^\s*(?:module\.)?exports\.([\w$]+)\s*=/gm,
]

const BRANCHES = /\b(?:if|elif|elsif|unless|for|foreach|while|until|case|when|catch|except|rescue)\b|&&|\|\||\?\?/g

export function computeFacts(file: string, text: string): Facts {
  const ext = path.extname(file).slice(1).toLowerCase()
  const lines = text === '' ? [] : text.replace(/\r?\n$/, '').split(/\r?\n/)
  return {
    path: file,
    ext,
    dir: path.dirname(file),
    name: path.basename(file),
    lines: lines.length,
    ...countLines(text, ext, lines),
    longest_line: lines.reduce((max, line) => Math.max(max, line.length), 0),
    max_depth: maxDepth(lines),
    imports: unique((ext === 'go' ? [GO_IMPORT] : IMPORTS).flatMap(pattern => captures(text, pattern))),
    exports: exportsOf(text),
    complexity: 1 + (text.match(BRANCHES)?.length ?? 0),
  }
}

/** The same shape with empty values: what a formula may read, for validating a config without a file. */
export const PLACEHOLDER_FACTS: Facts = { ...computeFacts('', ''), imports: [''], exports: [''] }

function countLines(text: string, ext: string, lines: string[]) {
  const language = SLOC_ALIAS[ext] ?? ext
  if (sloc.extensions.includes(language)) {
    try {
      const stats = sloc(text, language)
      return { code_lines: stats.source, comment_lines: stats.comment, blank_lines: Math.min(stats.empty, lines.length) }
    } catch {}
  }
  const blank = lines.filter(line => line.trim() === '').length
  return { code_lines: lines.length - blank, comment_lines: 0, blank_lines: blank }
}

/** Indentation levels of the deepest line. One tab is a level; for spaces, the smallest indent in the file is. */
function maxDepth(lines: string[]): number {
  const indents = lines.filter(line => line.trim() !== '').map(line => line.match(/^[ \t]*/)![0])
  const spaces = indents.filter(indent => indent.length > 0 && !indent.includes('\t')).map(indent => indent.length)
  const unit = spaces.length ? Math.max(2, Math.min(...spaces)) : 4
  return indents.reduce((max, indent) => {
    const tabs = indent.split('\t').length - 1
    return Math.max(max, tabs + Math.floor((indent.length - tabs) / unit))
  }, 0)
}

function exportsOf(text: string): string[] {
  const names = EXPORTS.flatMap(pattern => captures(text, pattern))
  for (const list of captures(text, /^\s*export\s*\{([^}]*)\}/gm)) {
    names.push(...list.split(',').map(item => item.trim().split(/\s+as\s+/).pop()!).filter(Boolean))
  }
  if (/^\s*export\s+default\b/m.test(text) || /^\s*module\.exports\s*=/m.test(text)) names.push('default')
  return unique(names)
}

function captures(text: string, pattern: RegExp): string[] {
  return [...text.matchAll(pattern)].map(match => match[1])
}

function unique(list: string[]): string[] {
  return [...new Set(list)]
}
