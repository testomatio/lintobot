import type { Reporter } from '../engine/types.ts'
import { jsonlReporter, jsonReporter } from './json.ts'
import { markdownReporter } from './markdown.ts'
import { prettyReporter } from './pretty.ts'

export const FORMATS = ['pretty', 'json', 'jsonl', 'markdown'] as const
export type Format = (typeof FORMATS)[number]

export function createReporter(format: Format, write: (text: string) => void, options: { quiet?: boolean; color?: boolean }): Reporter {
  if (format === 'json') return jsonReporter(write, options)
  if (format === 'jsonl') return jsonlReporter(write, options)
  if (format === 'markdown') return markdownReporter(write, options)
  return prettyReporter(write, options)
}
