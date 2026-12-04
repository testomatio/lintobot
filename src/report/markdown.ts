import type { CheckRecord, CompositionRecord, FileResult, InfoRecord, Reporter, ResultRecord, Summary } from '../engine/types.ts'
import { OTHER, OTHER_DESCRIPTION } from '../rules/question.ts'
import { percent, plural, range, reasons, span, tokens } from './pretty.ts'

type Mark = 'error' | 'warning' | 'skipped' | 'ok'
const ICON: Record<Mark, string> = { error: '❌', warning: '⚠️', skipped: '⏭️', ok: '✅' }
const ORDER: Mark[] = ['error', 'warning', 'skipped', 'ok']

const html = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
/** Rule sentences are plain text: no formatting, no HTML, and no @mention that would notify someone on a pull request. */
const plain = (text: string) => html(text).replace(/([\\`*_[\]#|~])/g, '\\$1').replace(/@(?=\w)/g, '@\u200b')

const markOf = (record: ResultRecord): Mark => (record.type === 'info' ? (record.skipped ? 'skipped' : 'ok') : record.severity)
const lines = (areas?: { start: number; end: number }[]) =>
  areas?.length ? ` · ${areas.length === 1 && areas[0]!.start === areas[0]!.end ? 'line' : 'lines'} ${areas.map(span).join(', ')}` : ''
const named = (text: string, id?: string) => (id ? `${plain(text)} (${plain(id)})` : plain(text))

function check(record: CheckRecord): string {
  const label = named(record.rule, record.id)
  if (record.severity === 'skipped') return `- ⏭️ ${label} — skipped: ${plain(record.reason ?? '')}`
  if (record.severity === 'ok') return `- ✅ ${label}${record.min === undefined ? '' : ` — ${range(record.min, record.max ?? record.min)}`}`
  // A rule settled from the file's facts has no confidence: its formula says why.
  const why = record.confidence === undefined ? (record.formula ? ` — \`${record.formula}\`` : '') : ` — ${percent(record.confidence)}`
  return `- ${ICON[record.severity]} **${label}**${why}${lines(record.areas)}`
}

function composition(record: CompositionRecord): string {
  if (record.severity === 'skipped' || !record.share) return `- ⏭️ ${named(record.rule, record.id)} — skipped: ${plain(record.reason ?? '')}`
  const { share } = record
  const names = Object.keys(share)
  const top = names.reduce((best, name) => (share[name]! > share[best]! ? name : best))
  const meaning = record.categories?.[top]
  const title = meaning && !(top === OTHER && meaning === OTHER_DESCRIPTION) ? meaning : top
  const shares = names.filter(name => name !== top).map(name => `${plain(name)} ${percent(share[name])}`).join(', ')
  const text = `${named(title, record.id)} (${percent(share[top])})${shares && ` · ${shares}`}`
  if (record.severity === 'ok') return `- ✅ ${text}`

  const why = reasons(record.formula, share)
  const said = why.length ? why.map(reason => reason.text).join(', ') : `\`${record.formula ?? ''}\``
  const places = why.filter(reason => reason.over && record.areas?.[reason.category]?.length).map(reason => lines(record.areas![reason.category]))
  return `- ${ICON[record.severity]} **${text}** — ${said}${places.length === 1 ? places[0] : ''}`
}

/**
 * A report for a pull request comment or a job summary: the totals, then one collapsed block per file.
 * The file's line carries the mark of its worst result; opening it lists every check. Files with problems come first.
 */
export function markdownReporter(write: (text: string) => void, options: { quiet?: boolean } = {}): Reporter {
  const files: { mark: Mark; text: string }[] = []

  function block({ file, lines: total, parts, added, records }: FileResult) {
    const marks = records.map(markOf)
    const mark = ORDER.find(candidate => marks.includes(candidate)) ?? 'ok'
    if (options.quiet && mark === 'ok') return

    const count = (wanted: Mark, word: string) => {
      const n = records.filter(record => record.type !== 'info' && record.severity === wanted).length
      return n ? [plural(n, word)] : []
    }
    const skipped = marks.filter(item => item === 'skipped').length
    const rules = records.filter(record => record.type !== 'info').length
    const found = [...count('error', 'error'), ...count('warning', 'warning'), ...(skipped ? [`${skipped} skipped`] : [])]
    const size = added !== undefined ? plural(added, 'added line') : parts === undefined || parts > 1 ? `${total} lines` : ''
    const tail = [found.length ? found.join(', ') : plural(rules, 'rule'), ...(size ? [size] : [])].join(' · ')

    const info = records.filter((record): record is InfoRecord => record.type === 'info')
    const notes = options.quiet ? '' : info.filter(record => record.shown && !record.skipped).map(record => named(record.statement, record.id)).join(', ')
    const rows = [
      ...records.filter(record => record.type === 'check').map(record => ({ record, text: check(record) })),
      ...records.filter(record => record.type === 'composition').map(record => ({ record, text: composition(record) })),
      ...info.filter(record => record.skipped).map(record => ({ record, text: `- ⏭️ ${named(record.statement, record.id)} — skipped: ${plain(record.reason ?? '')}` })),
    ].filter(({ record }) => !options.quiet || markOf(record) !== 'ok')

    const body = [...(notes ? [`*${notes[0]!.toUpperCase()}${notes.slice(1)}*`] : []), ...(rows.length ? [rows.map(row => row.text).join('\n')] : [])]
    const summary = `<summary>${ICON[mark]} <code>${html(file)}</code> — ${tail}</summary>`
    files.push({ mark, text: `<details>\n${summary}\n\n${body.join('\n\n')}\n\n</details>\n` })
  }

  return {
    file: block,
    end(summary: Summary) {
      const worst: Mark = summary.errors ? 'error' : summary.warnings ? 'warning' : summary.skipped ? 'skipped' : 'ok'
      const totals = [
        plural(summary.files, 'file'),
        plural(summary.errors, 'error'),
        plural(summary.warnings, 'warning'),
        ...(summary.notes ? [plural(summary.notes, 'note')] : []),
        ...(summary.skipped ? [`${summary.skipped} skipped`] : []),
      ]
      const spent = [plural(summary.calls, 'call'), `${tokens(summary.tokens)} tokens`, ...(summary.cost === undefined ? [] : [`$${summary.cost.toFixed(4)}`]), `${(summary.ms / 1000).toFixed(1)}s`]
      write(`### ${ICON[worst]} lintobot: ${totals.join(' · ')}\n\n`)
      for (const mark of ORDER) for (const file of files.filter(item => item.mark === mark)) write(`${file.text}\n`)
      write(`<sub>${spent.join(' · ')}</sub>\n`)
    },
  }
}
