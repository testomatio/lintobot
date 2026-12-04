export interface Asked {
  instructions: string
  /** True when the confidence reported is P(yes): a rule "no X" asked as "contains X?" (yes means broken), or an info statement (yes means true). */
  detects: boolean
}

const SCOPE = 'In the `code` section, '

/**
 * A sentence starting with "no " is asked positively, as a detection. Any other sentence is asked
 * as an assertion that must hold. `ask` replaces the wording, never the direction.
 * A `statement` (an info item) is asked about the code directly: yes means it is true, and that is what is reported.
 */
export function toQuestion(sentence: string, ask?: string, statement = false): Asked {
  const text = sentence.trim().replace(/[.!]+$/, '')
  if (statement) return { instructions: ask ?? aboutCode(text), detects: true }
  const detects = /^no\s/i.test(text)
  if (ask) return { instructions: ask, detects }
  const instructions = detects
    ? `${SCOPE}does the code contain ${text.replace(/^no\s+/i, '')}?`
    : `${SCOPE}is it true that ${text}?`
  return { instructions, detects }
}

/**
 * "launches job" → "does the code launches job?". Measured on 66 Rails models against a text search:
 * "is it true that launches job?" put no file with a job at 0.9 or above, this wording 11 of 15.
 */
function aboutCode(statement: string): string {
  const [, verb, rest] = /^(is|are|has|have)\s+(.*)$/i.exec(statement) ?? []
  if (!verb) return `${SCOPE}does the code ${statement}?`
  return /^(is|are)$/i.test(verb) ? `${SCOPE}is the code ${rest}?` : `${SCOPE}does the code have ${rest}?`
}

/** The category every composition has, so the model is never forced into a wrong one. */
export const OTHER = 'other'
/** What `other` means to the model when the config does not say. */
export const OTHER_DESCRIPTION = 'None of the other options'

/** What a composition asks about one small piece of a file. */
export function compositionQuestion(categories: Record<string, string>, ask?: string): { instructions: string; options: Record<string, string> } {
  return {
    instructions: ask ?? `${SCOPE}which of these is most of the code?`,
    options: { ...categories, ...(!(OTHER in categories) && { [OTHER]: OTHER_DESCRIPTION }) },
  }
}

/** The confidence to report, from P(yes): that a rule is broken, or that an info statement is true. */
export const violation = (asked: Asked, yes: number) => (asked.detects ? yes : 1 - yes)

/** Question keys must be identifiers: the id or the sentence with underscores, made unique in `taken`. */
export function questionKey(name: string, taken: Set<string>): string {
  let base = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || 'rule'
  if (/^\d/.test(base)) base = `r_${base}`
  let key = base
  for (let n = 2; taken.has(key); n++) key = `${base}_${n}`
  taken.add(key)
  return key
}
