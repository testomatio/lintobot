import type { Applied } from '../config/load.ts'

export interface Verdict {
  severity: 'error' | 'warning' | 'ok'
  /** The formula that turned true. */
  formula?: string
}

/**
 * `error` and `warning` are each a threshold on confidence or what a formula gave. A rule the model
 * answers takes the default threshold for the one it does not set; a rule settled from facts has none.
 */
export function verdict(applied: Applied, confidence: number | undefined, defaults: { error: number; warning: number }): Verdict {
  const { rule } = applied
  const reached = (level: 'error' | 'warning') => {
    const value = applied[level] ?? (rule.asksModel ? defaults[level] : false)
    return typeof value === 'number' ? confidence !== undefined && confidence >= value : value === true
  }
  for (const severity of ['error', 'warning'] as const) {
    if (reached(severity)) return { severity, formula: rule.formulas[severity] }
  }
  return { severity: 'ok' }
}
