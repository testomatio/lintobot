import pc from 'picocolors'
import type { CheckRecord, CompositionRecord, InfoRecord, Reporter, Summary } from '../engine/types.ts'
import { OTHER, OTHER_DESCRIPTION } from '../rules/question.ts'

/** Where the confidence ends, counted from the start of the sentence. */
const COLUMN = 56

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
export const tokens = (n: number) => (n < 1000 ? String(n) : `${Math.round(n / 1000)}k`)
export const span = (lines: { start: number; end: number }) => (lines.start === lines.end ? `${lines.start}` : `${lines.start}–${lines.end}`)
export const percent = (confidence?: number) => (confidence === undefined ? '' : `${Math.round(confidence * 100)}%`)

const COMPARISON = /share\.(\w+)\s*(>=|<=|>|<)\s*(\d*\.?\d+)/g
const holds = (left: number, sign: string, right: number) => (sign === '>' ? left > right : sign === '>=' ? left >= right : sign === '<' ? left < right : left <= right)

/**
 * The comparisons of a formula that are true for these shares, as text: `sql 14% > 10%`.
 * Empty for a formula that says it another way; the formula itself is shown then.
 */
export function reasons(formula: string | undefined, share: Record<string, number>): { text: string; category: string; over: boolean }[] {
  const found = [...(formula ?? '').matchAll(COMPARISON)].filter(([, name, sign, limit]) => name! in share && holds(share[name!]!, sign!, Number(limit)))
  return found.map(([, name, sign, limit]) => {
    // 10.4% over a limit of 10% must not read "10% > 10%".
    const digits = Math.round(share[name!]! * 100) === Math.round(Number(limit) * 100) ? 1 : 0
    const value = `${(share[name!]! * 100).toFixed(digits)}%`
    return { text: `${name} ${value} ${sign} ${percent(Number(limit))}`, category: name!, over: sign!.startsWith('>') }
  })
}

export function prettyReporter(write: (text: string) => void, options: { quiet?: boolean; color?: boolean } = {}): Reporter {
  const color = pc.createColors(options.color ?? false)

  /** The value ends in the same column on every line, whatever its length. */
  const row = (icon: string, label: string, value: string, paint = (text: string) => text) =>
    `  ${icon} ${paint(label)}${value && value.padStart(Math.max(value.length + 2, COLUMN - label.length))}`

  const place = (record: CheckRecord) =>
    record.areas?.length ? `   ${record.areas.length === 1 && record.areas[0]!.start === record.areas[0]!.end ? 'line' : 'lines'} ${record.areas.map(span).join(', ')}` : ''

  const noteLabel = (record: InfoRecord) => (record.id ? `${record.statement} (${record.id})` : record.statement)

  /** What is true of the file, as one dim sentence under its name. */
  function noteLine(records: InfoRecord[]): string[] {
    const text = records.map(noteLabel).join(', ')
    return text ? [color.dim(text[0]!.toUpperCase() + text.slice(1))] : []
  }

  /** The hint of a failed rule, on its own dim line under it. */
  const hint = (record: CheckRecord | CompositionRecord) => (record.hint ? `\n     ${color.dim(`Hint: ${record.hint}`)}` : '')

  function line(record: CheckRecord): string {
    const label = record.id ? `${record.rule} (${record.id})` : record.rule
    const where = place(record)
    switch (record.severity) {
      case 'error':
        return row('❌', label, percent(record.confidence), color.red) + where + hint(record)
      case 'warning':
        return row('⚠️ ', label, percent(record.confidence), color.yellow) + where + hint(record)
      case 'skipped':
        return `${row('⏭️ ', label, '')}  ${color.dim(`skipped: ${record.reason}`)}`
      default:
        return row('✅', label, record.min === undefined ? '' : range(record.min, record.max ?? record.min))
    }
  }

  /**
   * A composition on one line: what the largest category means, in the words of the config, with its percent,
   * then the names of the other categories, and for a failed one the comparison that is true and where that category is.
   */
  function mix(record: CompositionRecord): string {
    const id = record.id ? ` (${record.id})` : ''
    if (record.severity === 'skipped' || !record.share) return `${row('⏭️ ', `${record.rule}${id}`, '')}  ${color.dim(`skipped: ${record.reason}`)}`
    const { share } = record
    const names = Object.keys(share)
    const top = names.reduce((best, name) => (share[name]! > share[best]! ? name : best))
    const meaning = record.categories?.[top]
    const title = meaning && !(top === OTHER && meaning === OTHER_DESCRIPTION) ? meaning : top
    const others = names.filter(name => name !== top && name !== OTHER).join('|')
    const line = (icon: string, paint = (text: string) => text) => `  ${icon} ${paint(`${title} (${percent(share[top])})`)}${others && `  ${color.dim(others)}`}${id}`
    if (record.severity === 'ok') return line('✅')

    const why = reasons(record.formula, share)
    const said = why.length ? why.map(reason => reason.text).join(', ') : (record.formula ?? '')
    const places = why
      .filter(reason => reason.over && record.areas?.[reason.category]?.length)
      .map(reason => `   lines ${record.areas![reason.category]!.map(span).join(', ')}`)
    const head = record.severity === 'error' ? line('❌', color.red) : line('⚠️ ', color.yellow)
    return `${head}  ${said}${places.length === 1 ? places[0] : ''}${hint(record)}`
  }

  return {
    file({ file, lines, parts, added, records }) {
      const checks = records.filter(record => record.type === 'check')
      const info = records.filter(record => record.type === 'info')
      const notes = noteLine(info.filter(record => record.shown && !record.skipped && !options.quiet))
      const skipped = info
        .filter(record => record.skipped)
        .map(record => `${row('⏭️ ', noteLabel(record), '')}  ${color.dim(`skipped: ${record.reason}`)}`)
      const clean = checks.every(record => record.severity === 'ok')
      const collapsed = checks.length ? [`  ✅ ${plural(checks.length, 'rule')}`] : []
      const mixes = records.filter(record => record.type === 'composition')
      const rows = [
        ...notes,
        ...(clean && parts === 1 ? (options.quiet ? [] : collapsed) : checks.filter(record => !options.quiet || record.severity !== 'ok').map(line)),
        ...mixes.filter(record => !options.quiet || record.severity !== 'ok').map(mix),
        ...skipped,
      ]
      if (!rows.length) return
      const size = added !== undefined ? color.dim(`  (${plural(added, 'added line')})`) : parts === undefined ? color.dim(`  (${lines} lines)`) : parts > 1 ? color.dim(`  (${lines} lines, ${parts} parts)`) : ''
      write(`${color.bold(file)}${size}\n${rows.join('\n')}\n\n`)
    },
    end(summary: Summary) {
      const parts = [
        plural(summary.files, 'file'),
        plural(summary.errors, 'error'),
        plural(summary.warnings, 'warning'),
        ...(summary.notes ? [plural(summary.notes, 'note')] : []),
        ...(summary.skipped ? [`${summary.skipped} skipped`] : []),
        plural(summary.calls, 'call'),
        `${tokens(summary.tokens)} tokens`,
        ...(summary.cost === undefined ? [] : [`$${summary.cost.toFixed(4)}`]),
        `${(summary.ms / 1000).toFixed(1)}s`,
      ]
      write(`${parts.join(' · ')}\n`)
    },
  }
}

export function range(min: number, max: number): string {
  const low = Math.round(min * 100)
  return low === Math.round(max * 100) ? `${low}%` : `${low}–${percent(max)}`
}
