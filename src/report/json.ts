import type { Reporter, ResultRecord } from '../engine/types.ts'

type Write = (text: string) => void
const isProblem = (record: ResultRecord) => (record.type === 'info' ? record.skipped === true : record.severity !== 'ok')
const shown = (records: ResultRecord[], quiet?: boolean) => (quiet ? records.filter(isProblem) : records)

/** One record per line as files finish, then the summary. */
export function jsonlReporter(write: Write, options: { quiet?: boolean } = {}): Reporter {
  return {
    file: result => shown(result.records, options.quiet).forEach(record => write(`${JSON.stringify(record)}\n`)),
    end: summary => write(`${JSON.stringify(summary)}\n`),
  }
}

/** The same records in one document. */
export function jsonReporter(write: Write, options: { quiet?: boolean } = {}): Reporter {
  const results: ResultRecord[] = []
  return {
    file: result => void results.push(...shown(result.records, options.quiet)),
    end: summary => write(`${JSON.stringify({ results, summary }, null, 2)}\n`),
  }
}
