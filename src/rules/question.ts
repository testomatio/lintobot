import type { Rule } from '../config/load.ts'
import type { Question } from '../model/client.ts'

const CODE = 'the code in the `code` section'

/** The category every composition has, so the model is never forced into a wrong one. */
export const OTHER = 'other'
/** What `other` means to the model when the config does not say. */
export const OTHER_DESCRIPTION = 'None of the other options'

/**
 * The question the model gets about one rule, and how to read its answer.
 *
 * The sentence is quoted as written, never rephrased, so any sentence gives a correct question:
 *
 *   rule         A code rule says: "<sentence>". Does the code in the `code` section follow this rule?
 *   info         Does the code in the `code` section do or have this: "<sentence>"?
 *   composition  In the `code` section, which of these is most of the code?
 *
 * `ask` replaces the question.
 */
export class RuleQuestion {
  constructor(private readonly rule: Pick<Rule, 'sentence' | 'ask' | 'info' | 'criteria' | 'composition'>) {}

  get instructions(): string {
    const { ask, info, composition } = this.rule
    if (ask) return ask
    if (composition) return 'In the `code` section, which of these is most of the code?'
    if (info) return `Does ${CODE} do or have this: "${this.sentence}"?`
    return `A code rule says: "${this.sentence}". Does ${CODE} follow this rule?`
  }

  /**
   * `criteria` of a rule "no X" describe X: `yes` is X being there. The generated question asks whether
   * the rule is followed, where X being there is a no, so the two change places.
   */
  get criteria(): Question['criteria'] {
    const { criteria, ask, info } = this.rule
    if (!criteria || ask || info || !this.forbids) return criteria
    return { true: criteria.false, false: criteria.true }
  }

  /** What is sent to the model. */
  toModel(): Question {
    const { instructions, criteria } = this
    const options = this.rule.composition?.categories
    return { instructions, ...(criteria && { criteria }), ...(options && { options }) }
  }

  /** The confidence to report, from P(yes): that a rule is broken, or that an info statement is true. */
  confidence(yes: number): number {
    return this.yesIsReported ? yes : 1 - yes
  }

  /** Yes to a generated rule question means the rule is followed. Yes to the `ask` of a rule "no X" means X was found. */
  private get yesIsReported(): boolean {
    return this.rule.info || (this.rule.ask !== undefined && this.forbids)
  }

  /** The rule is written as "no X". */
  private get forbids(): boolean {
    return /^no\s/i.test(this.sentence)
  }

  private get sentence(): string {
    return this.rule.sentence.trim().replace(/\s+/g, ' ').replace(/[.!]+$/, '')
  }
}

/** The categories of a composition with `other` among them. */
export const withOther = (categories: Record<string, string>): Record<string, string> => ({
  ...categories,
  ...(!(OTHER in categories) && { [OTHER]: OTHER_DESCRIPTION }),
})

/** Names the questions of one file: an identifier made of the rule's id or sentence, never given twice. */
export class QuestionKeys {
  private readonly taken = new Set<string>()

  next(name: string): string {
    const words = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || 'rule'
    const base = /^\d/.test(words) ? `r_${words}` : words
    let key = base
    for (let n = 2; this.taken.has(key); n++) key = `${base}_${n}`
    this.taken.add(key)
    return key
  }
}
