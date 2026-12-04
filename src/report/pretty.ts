import pc from 'picocolors'
import type { CheckRecord, InfoRecord, Reporter, Summary } from '../engine/types.ts'

/** Where the confidence ends, counted from the start of the sentence. */
const COLUMN = 56

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const tokens = (n: number) => (n < 1000 ? String(n) : `${Math.round(n / 1000)}k`)
const span = (lines: { start: number; end: number }) => (lines.start === lines.end ? `${lines.start}` : `${lines.start}–${lines.end}`)
const percent = (confidence?: number) => (confidence === undefined ? '' : `${Math.round(confidence * 100)}%`)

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

  function line(record: CheckRecord): string {
    const label = record.id ? `${record.rule} (${record.id})` : record.rule
    const where = place(record)
    switch (record.severity) {
      case 'error':
        return row('❌', label, percent(record.confidence), color.red) + where
      case 'warning':
        return row('⚠️ ', label, percent(record.confidence), color.yellow) + where
      case 'skipped':
        return `${row('⏭️ ', label, '')}  ${color.dim(`skipped: ${record.reason}`)}`
      default:
        return row('✅', label, record.min === undefined ? '' : range(record.min, record.max ?? record.min))
    }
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
      const rows = [
        ...notes,
        ...(clean && parts === 1 ? (options.quiet ? [] : collapsed) : checks.filter(record => !options.quiet || record.severity !== 'ok').map(line)),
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

function range(min: number, max: number): string {
  const low = Math.round(min * 100)
  return low === Math.round(max * 100) ? `${low}%` : `${low}–${percent(max)}`
}
