import type { Lines } from '../files/pieces.ts'

export type Severity = 'error' | 'warning' | 'ok' | 'skipped'

/** One rule's result for one file. `confidence` is always how sure the rule is broken. */
export interface CheckRecord {
  type: 'check'
  file: string
  rule: string
  id?: string
  severity: Severity
  confidence?: number
  /** For a file sent in several parts: the lowest and highest confidence among them. */
  min?: number
  max?: number
  /** The lines of the parts at or above the warning threshold, neighbouring parts merged. Empty when the check passed. */
  areas?: Lines[]
  parts?: number
  /** The exact question asked, for a rule the model answers. */
  question?: string
  /** The formula that gave the severity, when one did; for a rule settled from facts, its formula. */
  formula?: string
  model?: string
  /** Why a skipped rule has no verdict. */
  reason?: string
  /** The rule's `hint` from the config, on an error or a warning. */
  hint?: string
}

/**
 * One info item's result for one file. `confidence` is how sure the model is that the statement is true.
 * It is never a problem; `skipped` says there is no answer to go by.
 */
export interface InfoRecord {
  type: 'info'
  file: string
  statement: string
  id?: string
  confidence?: number
  /** Whether the report shows it: the confidence reached `show`, or the `show!` formula gave true. */
  shown: boolean
  min?: number
  max?: number
  /** The lines of the parts at or above the threshold, neighbouring parts merged. Empty when not shown. */
  areas?: Lines[]
  parts?: number
  question?: string
  formula?: string
  model?: string
  skipped?: true
  reason?: string
}

/**
 * What a file is made of: the share of each category, 0 to 1, adding up to 1. It is a problem only
 * when the composition has an `error!` or `warning!` formula and that formula gave true.
 */
export interface CompositionRecord {
  type: 'composition'
  file: string
  /** The category names joined by `|`. */
  rule: string
  id?: string
  severity: Severity
  share?: Record<string, number>
  /** What each category means, as written in the config; empty when only its name was given. */
  categories?: Record<string, string>
  /** Per category, the lines of the pieces that are mostly it, neighbouring pieces merged. */
  areas?: Record<string, Lines[]>
  /** How many pieces of the file were asked about. */
  pieces?: number
  question?: string
  /** The formula that gave the severity. */
  formula?: string
  model?: string
  reason?: string
  /** The composition's `hint` from the config, on an error or a warning. */
  hint?: string
}

export type ResultRecord = CheckRecord | InfoRecord | CompositionRecord

export interface FileResult {
  file: string
  lines: number
  /** How many pieces the file was sent in; undefined when its checks were asked on different cuttings. */
  parts?: number
  /** In a run on a change to an existing file: how many added lines were checked, instead of the file. */
  added?: number
  records: ResultRecord[]
}

export interface Summary {
  type: 'summary'
  files: number
  errors: number
  warnings: number
  skipped: number
  /** Info items shown. */
  notes: number
  calls: number
  cached: number
  tokens: number
  cost?: number
  ms: number
}

export interface Reporter {
  file(result: FileResult): void
  end(summary: Summary): void
}
