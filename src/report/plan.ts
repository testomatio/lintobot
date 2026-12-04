import { callBytes, type FilePlan } from '../engine/plan.ts'
import { compositionQuestion, toQuestion } from '../rules/question.ts'
import type { Format } from './index.ts'

const BYTES_PER_TOKEN = 4
/** The sections of the state lintobot writes itself; every other one is a context entry. */
const OWN_SECTIONS = ['path', 'language', 'outline', 'code']
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** `--dry-run`: what would be sent, file by file. Nothing is read from the cache and nothing is sent. */
export function reportPlan(plans: FilePlan[], format: Format, write: (text: string) => void) {
  const records = plans.map(plan => ({
    type: 'plan' as const,
    file: plan.file,
    calls: plan.calls.length,
    bytes: plan.calls.reduce((sum, call) => sum + callBytes(call), 0),
    rules: plan.applied.map(({ rule }) => {
      const unasked = plan.unasked.find(item => item.applied.rule === rule)
      const name = rule.info ? { info: rule.sentence } : { rule: rule.sentence }
      if (unasked) return { ...name, skipped: unasked.reason }
      if (rule.composition) {
        const { instructions, options } = compositionQuestion(rule.composition.categories, rule.ask)
        return { composition: rule.sentence, question: instructions, options: Object.keys(options) }
      }
      return rule.asksModel
        ? { ...name, question: toQuestion(rule.sentence, rule.ask, rule.info).instructions }
        : { ...name, formula: rule.formulas.error ?? rule.formulas.warning ?? rule.formulas.show }
    }),
    sent: plan.calls.map(call => ({
      ...(call.lines && { lines: call.lines }),
      ...(call.added && { added: call.added }),
      bytes: callBytes(call),
      context: Object.fromEntries(
        Object.entries(call.state).filter(([name]) => !OWN_SECTIONS.includes(name)).map(([name, text]) => [name, Buffer.byteLength(text as string)]),
      ),
      rules: call.planned.map(planned => planned.applied.rule.sentence),
    })),
  }))
  const bytes = records.reduce((sum, record) => sum + record.bytes, 0)
  const summary = {
    type: 'plan-summary' as const,
    files: records.length,
    calls: records.reduce((sum, record) => sum + record.calls, 0),
    bytes,
    tokens: Math.ceil(bytes / BYTES_PER_TOKEN),
  }

  if (format === 'json') return write(`${JSON.stringify({ plan: records, summary }, null, 2)}\n`)
  if (format === 'jsonl') return [...records, summary].forEach(record => write(`${JSON.stringify(record)}\n`))

  for (const record of records) {
    write(`${record.file}\n  ${plural(record.calls, 'call')} · ${record.bytes} bytes\n`)
    for (const call of record.sent) {
      const context = Object.entries(call.context).map(([name, size]) => `${name} ${size} bytes`).join(', ')
      const span = (lines: { start: number; end: number }) => (lines.start === lines.end ? `${lines.start}` : `${lines.start}–${lines.end}`)
      const where = call.added ? `added lines ${call.added.map(span).join(', ')}` : call.lines ? `lines ${span(call.lines)}` : 'whole file'
      write(`    ${where} · ${call.bytes} bytes · ${plural(call.rules.length, 'question')}${context && ` · context: ${context}`}\n`)
    }
    for (const rule of record.rules) {
      const detail = 'skipped' in rule ? `skipped: ${rule.skipped}` : 'question' in rule ? rule.question : `formula: ${rule.formula}`
      const name = 'composition' in rule ? `composition: ${rule.composition}` : 'info' in rule ? `info: ${rule.info}` : rule.rule
      write(`  ${name}\n    ${detail}${'options' in rule && rule.options ? `  [${rule.options.join(', ')}]` : ''}\n`)
    }
    write('\n')
  }
  write(`${plural(summary.files, 'file')} · ${plural(summary.calls, 'call')} · ${summary.bytes} bytes · about ${summary.tokens} tokens · nothing was sent\n`)
}
